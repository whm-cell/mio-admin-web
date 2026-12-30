import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HookFrame, allElements, button, element, fire, textContent } from './componentHarness';
import { resolveInitialNav } from '../src/App';
import { adminApi, ApiClientError } from '../src/api';
import { VoiceLibraryPage } from '../src/components/VoiceLibraryPage';
import { VoiceSyncDialog } from '../src/components/VoiceSyncDialog';
import { voiceLibraryApi as api } from '../src/voiceLibrary';
import type { Voice, VoiceSyncJob } from '../src/voiceLibrary';

const voice: Voice = {
  id: 'v/1 ?',
  upstreamId: 'News-A',
  name: '新闻女声',
  language: '中文',
  accent: null,
  gender: null,
  age: null,
  style: null,
  description: null,
  tags: ['新闻,播报'],
  published: false,
  hasPreview: false,
  hasSample: false,
  updatedAt: '2026-12-18T02:00:00Z',
};

const filterOptions = {
  languages: ['中文', '英语'],
  accents: ['普通话', '美式'],
  genders: ['女', '男'],
  ages: ['青年', '中年'],
  styles: ['播报', '对话'],
  tags: ['新闻', '客服'],
};

const syncJob: VoiceSyncJob = {
  id: 'sync/1',
  scope: 'catalog',
  status: 'running',
  actorName: '管理员',
  progress: { phase: 'catalog', processed: 2, total: 5 },
  summary: {
    catalogFetched: 2,
    created: 1,
    enriched: 1,
    previewsBackfilled: 0,
    samplesBackfilled: 0,
    skipped: 0,
    failed: 0,
    errors: [],
  },
  errorCode: null,
  errorMessage: null,
  startedAt: '2026-12-18T02:00:00Z',
  finishedAt: null,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('official voice HTTP API', () => {
  it.each([true, false])(
    'counts the published flag and UTF-8 bytes toward the request limit (%s)',
    async (published) => {
      const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ items: [] }));
      vi.stubGlobal('fetch', request);
      const text = '音';
      const base = new TextEncoder().encode(JSON.stringify({ items: [text], published })).length;
      const exact = text + 'x'.repeat(1024 * 1024 - base);
      await api.importJson([exact], published);
      await expect(api.importJson([exact + 'x'], published)).rejects.toThrow('1 MiB');
      expect(request).toHaveBeenCalledTimes(1);
    },
  );

  it('uses the admin session, unchanged import rows, encoded IDs and authenticated audio', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ items: [voice], filterOptions }))
      .mockImplementation(async () => Response.json(voice));
    vi.stubGlobal('fetch', request);
    const input = { name: voice.name, upstreamId: voice.upstreamId };
    const items = [input, null, input];
    const patch = { language: null, tags: [], published: true };
    const preview = { mp3Base64: 'SUQz' };
    const ids = [voice.id, 'second'];
    const signal = new AbortController().signal;
    await expect(api.list()).resolves.toEqual({ items: [voice], filterOptions });
    await expect(api.create(input)).resolves.toEqual(voice);
    await api.importJson(items, true);
    await api.batch(ids, false);
    await api.update(voice.id, patch);
    await api.uploadPreview(voice.id, preview);
    request.mockResolvedValueOnce(
      new Response('ID3', { headers: { 'Content-Type': 'audio/mpeg' } }),
    );
    const blob = await api.getPreview(voice.id, signal);
    expect(blob.type).toEqual('audio/mpeg');
    expect(await blob.text()).toBe('ID3');
    await api.audit(voice.id);
    const path = '/api/v1/admin/voice-library';
    const entry = path + '/v%2F1%20%3F';
    expect(
      request.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET', init?.body]),
    ).toEqual([
      [path, 'GET', undefined],
      [path, 'POST', JSON.stringify(input)],
      [path + '/import', 'POST', JSON.stringify({ items, published: true })],
      [path + '/batch', 'POST', JSON.stringify({ ids, published: false })],
      [entry, 'PATCH', JSON.stringify(patch)],
      [entry + '/preview', 'POST', JSON.stringify(preview)],
      [entry + '/preview', 'GET', undefined],
      [entry + '/audit', 'GET', undefined],
    ]);
    for (const [, init] of request.mock.calls) {
      expect(init?.credentials).toBe('include');
      if (init?.body)
        expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    }
    expect(request.mock.calls[6][1]).toMatchObject({ signal, cache: 'no-store' });
  });

  it('decodes JSON errors on the audio endpoint and preserves actionable failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ error: { code: 'ADMIN_UNAUTHORIZED' } }, { status: 401 }),
        )
        .mockResolvedValueOnce(
          Response.json({ error: { code: 'VOICE_ALREADY_EXISTS' } }, { status: 409 }),
        ),
    );
    await expect(api.getPreview(voice.id, new AbortController().signal)).rejects.toMatchObject({
      status: 401,
      message: '管理员登录已过期，请重新登录',
    });
    await expect(
      api.create({ name: voice.name, upstreamId: voice.upstreamId }),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('已存在'),
    });
  });

  it('surfaces probe and sync endpoint authorization and upstream failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          Response.json({ error: { code: 'ADMIN_UNAUTHORIZED' } }, { status: 401 }),
        )
        .mockResolvedValueOnce(
          Response.json({ error: { code: 'ADMIN_UNAUTHORIZED' } }, { status: 401 }),
        )
        .mockResolvedValueOnce(
          Response.json({ error: { code: 'ADMIN_UNAUTHORIZED' } }, { status: 401 }),
        )
        .mockResolvedValueOnce(
          Response.json({ error: { code: 'SYNC_UNAVAILABLE' } }, { status: 503 }),
        )
        .mockResolvedValueOnce(
          Response.json({ error: { code: 'SYNC_UNAVAILABLE' } }, { status: 503 }),
        ),
    );
    await expect(adminApi.getProbeStatus()).rejects.toMatchObject({ status: 401 });
    await expect(api.getLatestSync()).rejects.toMatchObject({ status: 401 });
    await expect(api.getSyncJob(syncJob.id)).rejects.toMatchObject({ status: 401 });
    await expect(api.getLatestSync()).rejects.toMatchObject({ status: 503 });
    await expect(api.getSyncJob(syncJob.id)).rejects.toMatchObject({ status: 503 });
  });

  it('uses the sync endpoints with the exact job envelope and encoded job IDs', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ job: syncJob }))
      .mockResolvedValueOnce(Response.json({ job: { ...syncJob, scope: 'previews' } }))
      .mockResolvedValueOnce(Response.json({ job: null }))
      .mockResolvedValueOnce(Response.json({ job: syncJob }));
    vi.stubGlobal('fetch', request);
    const catalogInput = {
      scope: 'catalog' as const,
      apiKey: 'temporary-key',
    };
    const paidInput = {
      scope: 'previews' as const,
      modelId: 'tts-1',
      maxVoices: 20,
      previewText: '请开始播报',
      voiceIds: [voice.id],
      apiKey: 'temporary-key',
      confirmPaidTts: true as const,
    };
    await expect(api.startSync(catalogInput)).resolves.toEqual({ job: syncJob });
    await expect(api.startSync(paidInput)).resolves.toEqual({
      job: { ...syncJob, scope: 'previews' },
    });
    await expect(api.getLatestSync()).resolves.toEqual({ job: null });
    const signal = new AbortController().signal;
    await expect(api.getSyncJob(syncJob.id, signal)).resolves.toEqual({ job: syncJob });
    expect(
      request.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET', init?.body]),
    ).toEqual([
      ['/api/v1/admin/voice-library/sync', 'POST', JSON.stringify(catalogInput)],
      ['/api/v1/admin/voice-library/sync', 'POST', JSON.stringify(paidInput)],
      ['/api/v1/admin/voice-library/sync/latest', 'GET', undefined],
      ['/api/v1/admin/voice-library/sync/sync%2F1', 'GET', undefined],
    ]);
    expect(request.mock.calls[2][1]).toMatchObject({ cache: 'no-store' });
    expect(request.mock.calls[3][1]).toMatchObject({ cache: 'no-store', signal });
  });
});

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
async function setup(items = [voice], latestSyncError?: Error, listPending = false) {
  const frame = new HookFrame();
  const onSessionExpired = vi.fn();
  const render = () => frame.render(() => createElement(VoiceLibraryPage, { onSessionExpired }));
  const list = vi.spyOn(api, 'list');
  if (listPending) list.mockImplementation(() => new Promise(() => {}));
  else list.mockResolvedValue({ items, filterOptions });
  const latestSync = vi.spyOn(api, 'getLatestSync');
  if (latestSyncError) latestSync.mockRejectedValue(latestSyncError);
  else latestSync.mockResolvedValue({ job: null });
  const field = (label: string) => element(render(), (node) => node.props['aria-label'] === label);
  const change = (label: string, value: string | File | boolean) =>
    fire(field(label), 'onChange', {
      target:
        value instanceof File
          ? { files: [value] }
          : typeof value === 'boolean'
            ? { checked: value }
            : { value },
    });
  const click = (label: string) => fire(button(render(), label), 'onClick');
  const submit = () =>
    fire(
      element(render(), (node) => node.type === 'form'),
      'onSubmit',
      { preventDefault() {} },
    );
  expect(textContent(render())).toContain('正在加载音色库');
  await flush();
  return {
    list,
    render,
    onSessionExpired,
    change,
    click,
    field,
    submit,
    text: () => textContent(render()),
  };
}

describe('voice directory and publications', () => {
  it('filters by name, case-sensitive ID and status across pages without extra requests', async () => {
    expect(resolveInitialNav('?nav=models-voices')).toBe('models-voices');
    const others = Array.from({ length: 25 }, (_, i) => ({
      ...voice,
      id: String(i),
      name: '英语',
      upstreamId: `other-${i}`,
      tags: [],
      published: true,
    }));
    const ui = await setup([...others, voice]);
    expect(ui.text()).not.toContain(voice.name);
    ui.click('下一页');
    expect(ui.text()).toContain(voice.name);
    ui.change('搜索名称或上游 ID', ' news-a ');
    expect(ui.text()).toContain('未找到符合条件');
    ui.change('搜索名称或上游 ID', ' News-A ');
    expect(ui.text()).toContain('共 1 条');
    ui.change('搜索名称或上游 ID', '新闻');
    expect(ui.text()).toContain(voice.name);
    ui.change('上架状态', 'published');
    expect(ui.text()).toContain('共 0 条');
    ui.click('清空筛选');
    expect(ui.text()).toContain('共 26 条');
    expect(ui.list).toHaveBeenCalledOnce();
  });

  it('combines dynamic category filters, sample state, and clear-filter action', async () => {
    const ui = await setup([
      {
        ...voice,
        id: 'mandarin-female',
        language: '中文',
        accent: '普通话',
        gender: '女',
        age: '青年',
        style: '播报',
        tags: ['新闻'],
        hasPreview: true,
        hasSample: true,
        description: '晨间新闻播报',
      },
      {
        ...voice,
        id: 'english-male',
        name: '客服男声',
        language: '英语',
        accent: '美式',
        gender: '男',
        age: '中年',
        style: '对话',
        tags: ['客服'],
        hasPreview: false,
        hasSample: false,
        description: '客服对话',
      },
    ]);
    ui.change('语言', '中文');
    ui.change('性别', '女');
    ui.change('年龄', '青年');
    ui.change('试听状态', 'with');
    expect(ui.text()).toContain('共 1 条');
    ui.click('更多筛选');
    ui.change('口音', '普通话');
    ui.change('风格', '播报');
    ui.change('标签', '新闻');
    ui.change('短样本状态', 'with');
    expect(ui.text()).toContain('新闻女声');
    ui.click('清空筛选');
    expect(ui.text()).toContain('共 2 条');
    expect(ui.field('语言').props.value).toBe('');
  });

  it('keeps active filters while a list refresh replaces the library data', async () => {
    const first = { ...voice, language: '中文' };
    const next = { ...voice, id: 'next', name: '刷新后音色', language: '中文' };
    const ui = await setup([first]);
    ui.change('语言', '中文');
    ui.list.mockResolvedValueOnce({ items: [next], filterOptions });
    ui.click('刷新');
    ui.render();
    await flush();
    ui.render();
    await flush();
    ui.render();
    expect(ui.field('语言').props.value).toBe('中文');
    expect(ui.text()).toContain('刷新后音色');
  });

  it('surfaces latest sync lookup failures without hiding the library', async () => {
    const ui = await setup([voice], new Error('sync status unavailable'));
    expect(ui.text()).toContain('sync status unavailable');
    expect(ui.text()).toContain(voice.name);
  });

  it('keeps list loading visible while latest sync lookup fails', async () => {
    const ui = await setup([voice], new Error('sync status unavailable'), true);
    expect(ui.text()).toContain('正在加载音色库');
  });

  it('searches descriptions and tags case-insensitively while keeping upstream IDs case-sensitive', async () => {
    const searchable = {
      ...voice,
      id: 'searchable',
      name: '可检索音色',
      upstreamId: 'Up-42',
      description: 'Morning Brief',
      tags: ['Support Desk'],
    };
    const ui = await setup([searchable]);
    ui.change('搜索名称或上游 ID', 'brief');
    expect(ui.text()).toContain('可检索音色');
    ui.change('搜索名称或上游 ID', 'SUPPORT');
    expect(ui.text()).toContain('可检索音色');
    ui.change('搜索名称或上游 ID', 'up-42');
    expect(ui.text()).toContain('未找到符合条件');
    ui.change('搜索名称或上游 ID', 'Up-42');
    expect(ui.text()).toContain('可检索音色');
  });

  it('creates unpublished voices, guards against duplicate submits and retains rejected inputs', async () => {
    const create = vi
      .spyOn(api, 'create')
      .mockRejectedValueOnce(new Error('上游 ID 重复'))
      .mockResolvedValue(voice);
    const ui = await setup([{ ...voice, id: 'other', name: '其他', upstreamId: 'old' }]);
    ui.change('搜索名称或上游 ID', '其他');
    ui.click('新增音色');
    ui.change('音色名称', ' 新闻女声 ');
    ui.change('上游 ID', '甲'.repeat(86));
    expect(button(ui.render(), '保存为未上架').props.disabled).toBe(true);
    ui.change('上游 ID', 'News-A');
    ui.change('标签', ' 新闻\n播报 ');
    ui.submit();
    ui.submit();
    await flush();
    expect(create).toHaveBeenCalledExactlyOnceWith({
      name: voice.name,
      upstreamId: voice.upstreamId,
      tags: ['新闻', '播报'],
    });
    expect(ui.text()).toContain('上游 ID 重复');
    expect(ui.field('上游 ID').props.value).toBe('News-A');
    ui.submit();
    await flush();
    expect(ui.field('搜索名称或上游 ID').props.value).toBe('其他');
    expect(button(ui.render(), '上架').props.disabled).toBeFalsy();
    expect(ui.text()).toContain('当前未上架');
  });

  it('keeps upstream IDs immutable and sends only changed metadata on published voices', async () => {
    const update = vi.spyOn(api, 'update').mockResolvedValue({ ...voice, published: true });
    const ui = await setup([{ ...voice, published: true }]);
    ui.click('编辑');
    expect(ui.field('上游 ID').props.readOnly).toBe(true);
    expect(button(ui.render(), '保存修改').props.disabled).toBe(true);
    expect(ui.text()).not.toContain('核验依据');
    const languageFields = allElements(ui.render()).filter(
      (node) => node.props['aria-label'] === '语言',
    );
    expect(languageFields).toHaveLength(2);
    fire(languageFields[1], 'onChange', { target: { value: '' } });
    ui.change('音色名称', '新名');
    ui.change('标签', '');
    ui.submit();
    await flush();
    expect(update).toHaveBeenCalledExactlyOnceWith(voice.id, {
      name: '新名',
      language: null,
      tags: [],
    });
  });

  it('publishes and unpublishes on the row without a prompt, audio or a model binding', async () => {
    const update = vi
      .spyOn(api, 'update')
      .mockResolvedValueOnce({ ...voice, published: true })
      .mockResolvedValueOnce(voice);
    const ui = await setup();
    expect(button(ui.render(), '暂无试听').props.disabled).toBe(true);
    ui.click('上架');
    expect(update).toHaveBeenCalledExactlyOnceWith(voice.id, { published: true });
    expect(allElements(ui.render()).some((n) => n.type === 'dialog')).toBe(false);
    expect(button(ui.render(), '刷新').props.disabled).toBe(true);
    await flush();
    expect(ui.text()).toContain('「新闻女声」已上架');
    ui.click('下架');
    await flush();
    expect(update).toHaveBeenLastCalledWith(voice.id, { published: false });
    expect(ui.text()).toContain('「新闻女声」已下架');
    expect(ui.list).toHaveBeenCalledOnce();
  });

  it('sends just the checked IDs across pages in one batch and clears selection on success', async () => {
    const others = Array.from({ length: 25 }, (_, i) => ({
      ...voice,
      id: String(i),
      name: '英语',
      upstreamId: `other-${i}`,
      tags: [],
    }));
    const ui = await setup([...others, voice]);
    const batch = vi.spyOn(api, 'batch').mockResolvedValue({ updated: 2 });
    expect(button(ui.render(), '批量上架').props.disabled).toBe(true);
    ui.change('选择 英语（other-0）', true);
    ui.change('选择 英语（other-2）', true);
    ui.change('选择 英语（other-2）', false);
    ui.click('下一页');
    ui.change('选择 新闻女声（News-A）', true);
    expect(ui.text()).toContain('已选 2 条');
    ui.click('批量上架');
    ui.click('批量上架');
    await flush();
    expect(batch).toHaveBeenCalledExactlyOnceWith(['0', voice.id], true);
    expect(ui.text()).toContain('已上架 2 条音色');
    expect(ui.text()).toContain('已选 0 条');
    expect(ui.field('选择 新闻女声（News-A）').props.checked).toBe(false);
    expect(button(ui.render(), '批量下架').props.disabled).toBe(true);
    ui.change('上架状态', 'published');
    expect(ui.text()).toContain('共 2 条');
    expect(ui.text()).toContain('other-0');
    expect(ui.text()).toContain(voice.upstreamId);
    expect(ui.text()).not.toContain('other-2');
  });

  it('applies the action to all matching voices across pages, excluding other statuses and names', async () => {
    const matches = Array.from({ length: 592 }, (_, i) => ({
      ...voice,
      id: `00000000-0000-4000-a000-${String(i).padStart(12, '0')}`,
      upstreamId: `news-${i}`,
      tags: [],
      published: true,
    }));
    const ui = await setup([
      ...matches,
      voice,
      { ...voice, id: 'excluded', name: '诗歌', upstreamId: 'other', tags: [], published: true },
    ]);
    const batch = vi.spyOn(api, 'batch').mockResolvedValue({ updated: 592 });
    ui.change('搜索名称或上游 ID', '新闻');
    ui.change('上架状态', 'published');
    expect(ui.text()).toContain('第 1 / 24 页');
    ui.change('全选筛选结果', true);
    ui.click('下一页');
    expect(ui.field('选择 新闻女声（news-25）').props.checked).toBe(true);
    expect(ui.text()).toContain('已选 592 条');
    ui.click('批量下架');
    await flush();
    expect(batch).toHaveBeenCalledExactlyOnceWith(
      matches.map((v) => v.id),
      false,
    );
    expect(ui.text()).toContain('已下架 592 条音色');
    expect(ui.text()).toContain('未找到符合条件');
    ui.change('搜索名称或上游 ID', '');
    expect(ui.text()).toContain('共 1 条');
    expect(ui.text()).toContain('诗歌');
  });

  it('uses the server change count with a mixed selection including a no-op', async () => {
    const ui = await setup([
      voice,
      { ...voice, id: 'second', name: '已上架男声', upstreamId: 'second', published: true },
    ]);
    const batch = vi.spyOn(api, 'batch').mockResolvedValue({ updated: 1 });
    ui.change('全选筛选结果', true);
    ui.click('批量上架');
    await flush();
    expect(batch).toHaveBeenCalledExactlyOnceWith([voice.id, 'second'], true);
    expect(ui.text()).toContain('已上架 1 条音色');
    ui.change('上架状态', 'published');
    expect(ui.text()).toContain('共 2 条');
  });

  it('drops stale selections on filter changes and supports deselecting the full result', async () => {
    const ui = await setup([
      voice,
      { ...voice, id: 'two', upstreamId: 'other', name: '英语', published: true },
    ]);
    ui.change('全选筛选结果', true);
    ui.change('上架状态', 'published');
    expect(ui.text()).toContain('已选 0 条');
    ui.change('全选筛选结果', true);
    ui.change('搜索名称或上游 ID', '英');
    expect(ui.text()).toContain('已选 0 条');
    ui.change('全选筛选结果', true);
    ui.click('清空选择');
    expect(ui.field('全选筛选结果').props.checked).toBe(false);
    ui.change('全选筛选结果', true);
    ui.change('全选筛选结果', false);
    expect(button(ui.render(), '批量下架').props.disabled).toBe(true);
  });

  it('retains selected voices and original state after errors and ends an expired session', async () => {
    const ui = await setup();
    const batch = vi
      .spyOn(api, 'batch')
      .mockRejectedValueOnce(new Error('请求失败'))
      .mockRejectedValueOnce(new ApiClientError(401, 'ADMIN_UNAUTHORIZED', '登录已过期'));
    ui.change('全选筛选结果', true);
    ui.click('批量上架');
    await flush();
    expect(ui.text()).toContain('请求失败');
    expect(ui.text()).toContain('已选 1 条');
    expect(ui.field('全选筛选结果').props.checked).toBe(true);
    expect(button(ui.render(), '上架')).toBeDefined();
    ui.click('批量上架');
    await flush();
    expect(batch).toHaveBeenCalledTimes(2);
    expect(ui.onSessionExpired).toHaveBeenCalledOnce();
  });

  it('displays changed audit fields as escaped text while omitting private and unrecognised data', async () => {
    const audit = vi.spyOn(api, 'audit').mockResolvedValue({
      items: [
        {
          action: 'voice.update',
          actorName: '经办甲',
          createdAt: voice.updatedAt,
          before: { name: '旧名称', description: '未修改的描述' },
          after: {
            name: '<script>',
            description: '未修改的描述',
            account: '个人信息',
            key: '待隐藏的对象键',
          },
        },
        {
          action: 'voice.preview',
          actorName: '经办乙',
          createdAt: voice.updatedAt,
          before: { previewVersion: 'v1', hasPreview: true, hasSample: false },
          after: {
            previewVersion: 'v2',
            hasPreview: true,
            hasSample: true,
          },
        },
      ],
    });
    const ui = await setup();
    ui.click('变更记录');
    ui.render();
    await flush();
    expect(audit).toHaveBeenCalledExactlyOnceWith(voice.id);
    expect(ui.text()).not.toContain('未关联');
    expect(ui.text()).toContain('经办甲');
    expect(ui.text()).toContain('旧名称');
    expect(ui.text()).toContain('试听版本v1v2');
    expect(ui.text()).toContain('有短样本否是');
    expect(ui.text()).not.toContain('待隐藏的对象键');
    expect(ui.text()).not.toContain('个人信息');
    expect(ui.text()).not.toContain('未修改的描述');
    expect(renderToStaticMarkup(ui.render())).toContain('&lt;script&gt;');
  });

  it('shows a change from one punctuation-bearing tag to two tags without merging their display', async () => {
    vi.spyOn(api, 'audit').mockResolvedValue({
      items: [
        {
          action: 'voice.update',
          actorName: '经办甲',
          createdAt: voice.updatedAt,
          before: { tags: ['新闻、播报'] },
          after: { tags: ['新闻', '播报'] },
        },
      ],
    });
    const ui = await setup();
    ui.click('变更记录');
    ui.render();
    await flush();
    const tags = allElements(ui.render())
      .filter((node) => node.type === 'li')
      .map((node) => textContent(node.props.children));
    expect(tags).toEqual(['新闻、播报', '新闻', '播报']);
  });

  it('supports retry after a failed refresh and ends the session on a 401 mutation', async () => {
    const ui = await setup();
    ui.list.mockRejectedValueOnce(new Error('目录离线'));
    ui.click('刷新');
    ui.render();
    await flush();
    expect(ui.text()).toContain('目录离线');
    ui.click('刷新');
    ui.render();
    await flush();
    vi.spyOn(api, 'update').mockRejectedValue(
      new ApiClientError(401, 'ADMIN_UNAUTHORIZED', '会话已过期'),
    );
    ui.click('上架');
    await flush();
    expect(ui.onSessionExpired).toHaveBeenCalledOnce();
  });
});

describe('voice import and preview', () => {
  it('associates mixed receipts by index, including malformed rows, and re-reads after import', async () => {
    const ui = await setup();
    const json = JSON.stringify(
      {
        items: [
          { upstreamId: 'new-one', name: '新音色' },
          { upstreamId: voice.upstreamId, name: '不应覆盖' },
          null,
        ],
      },
      null,
      2,
    );
    const change = vi.spyOn(api, 'update');
    const send = vi.spyOn(api, 'importJson').mockResolvedValue({
      items: [
        { index: 2, status: 'failed', reason: '缺少名称' },
        { index: 0, status: 'created' },
        { index: 1, status: 'duplicate', reason: '已存在' },
      ],
    });
    ui.click('批量导入');
    ui.change('选择音色 JSON 文件', new File([json], 'voices.json'));
    ui.submit();
    await flush();
    expect(send).toHaveBeenCalledExactlyOnceWith(JSON.parse(json).items, false);
    expect(ui.text()).toContain('新增 1 条 · 重复 1 条 · 失败 1 条');
    expect(ui.text()).toContain('2不应覆盖 · News-A重复已存在');
    expect(ui.text()).toContain('1新音色 · new-one新增未上架');
    expect(ui.text()).toContain('3—失败缺少名称');
    await flush();
    expect(ui.list).toHaveBeenCalledTimes(2);
    ui.change('按导入结果筛选', 'failed');
    expect(ui.text()).not.toContain('不应覆盖');
    expect(ui.text()).toContain('缺少名称');
    expect(change).not.toHaveBeenCalled();
  });

  it.each([
    ['[{}]', '示例格式'],
    ['{"items":[{}],"version":2}', '示例格式'],
    ['{', '语法有误'],
    ['{"items":[]}', '1–1000'],
    [JSON.stringify({ items: Array(1001).fill(null) }), '1–1000'],
    ['大'.repeat(350000), '1 MiB'],
  ])(
    'rejects malformed or out-of-limit import variant %# before sending it',
    async (raw, message) => {
      const ui = await setup();
      const send = vi.spyOn(api, 'importJson');
      ui.click('批量导入');
      ui.change('选择音色 JSON 文件', new File([raw], 'voices.json'));
      ui.submit();
      await flush();
      expect(ui.text()).toContain(message);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('rejects malformed UTF-8 inside an immutable upstream ID before any import request', async () => {
    const ui = await setup();
    const send = vi.spyOn(api, 'importJson');
    const malformed = new File(
      ['{"items":[{"upstreamId":"speaker-', new Uint8Array([0xff]), '","name":"播报"}]}'],
      'voices.json',
    );
    ui.click('批量导入');
    ui.change('选择音色 JSON 文件', malformed);
    ui.submit();
    await flush();
    expect(ui.text()).toContain('文件不是有效的 UTF-8 编码');
    expect(send).not.toHaveBeenCalled();
  });

  it('sends a complete 592-row catalog over the old 256 KiB cap in one request', async () => {
    const ui = await setup();
    const json = JSON.stringify({
      items: Array.from({ length: 592 }, (_, i) => ({
        upstreamId: `source-${i}`,
        name: `音色${i}`,
        description: '音'.repeat(180),
      })),
    });
    const file = new File([json], 'full.json');
    expect(file.size).toBeGreaterThan(256 * 1024);
    const send = vi.spyOn(api, 'importJson').mockResolvedValue({
      items: Array.from({ length: 592 }, (_, index) => ({ index, status: 'created' })),
    });
    ui.click('批量导入');
    ui.change('选择音色 JSON 文件', file);
    expect(ui.field('导入上架状态').props.value).toBe('unpublished');
    ui.change('导入上架状态', 'published');
    ui.submit();
    await flush();
    expect(send).toHaveBeenCalledExactlyOnceWith(JSON.parse(json).items, true);
    expect(ui.text()).toContain('音色591 · source-591新增已上架');
    expect(ui.text()).toContain('新增 592 条');
  });

  it('submits only base64 and displays the computed sample state after upload and replacement', async () => {
    const ui = await setup();
    const upload = vi
      .spyOn(api, 'uploadPreview')
      .mockResolvedValueOnce({ ...voice, hasPreview: true })
      .mockResolvedValue({ ...voice, hasPreview: true, hasSample: true });
    vi.stubGlobal(
      'FileReader',
      class {
        result = '';
        onload?: () => void;
        async readAsDataURL(file: File) {
          this.result = 'data:audio/mpeg;base64,' + btoa(await file.text());
          this.onload?.();
        }
      },
    );
    const file = new File(['ID3'], 'voice.mp3');
    ui.click('上传试听');
    ui.change('选择试听 MP3 文件', new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.mp3'));
    expect(ui.text()).toContain('非空且不超过 5 MiB');
    ui.change('选择试听 MP3 文件', new File(['bad'], 'voice.txt'));
    expect(ui.text()).toContain('仅支持 MP3 文件');
    ui.change('选择试听 MP3 文件', file);
    expect(ui.text()).not.toContain('授权');
    expect(button(ui.render(), '确认上传').props.disabled).toBe(false);
    ui.submit();
    await flush();
    expect(upload).toHaveBeenCalledExactlyOnceWith(voice.id, { mp3Base64: 'SUQz' });
    expect(ui.text()).toContain('无短样本');
    ui.click('替换试听');
    ui.change('选择试听 MP3 文件', new File(['ID3new'], 'changed.mp3'));
    ui.submit();
    await flush();
    expect(upload).toHaveBeenLastCalledWith(voice.id, { mp3Base64: btoa('ID3new') });
    expect(ui.text()).toContain('短样本可用');
  });

  it('loads existing audio on demand, cleans up the URL and surfaces authorization errors', async () => {
    const get = vi
      .spyOn(api, 'getPreview')
      .mockResolvedValueOnce(new Blob(['audio']))
      .mockRejectedValueOnce(new ApiClientError(401, 'ADMIN_UNAUTHORIZED', '登录已过期'));
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const ui = await setup([{ ...voice, hasPreview: true }]);
    expect(get).not.toHaveBeenCalled();
    ui.click('试听');
    ui.render();
    await flush();
    const url = element(ui.render(), (node) => node.type === 'audio').props.src;
    expect(url).toMatch(/^blob:/);
    ui.click('关闭');
    ui.render();
    expect(revoke).toHaveBeenCalledExactlyOnceWith(url);
    expect(get.mock.calls[0][1].aborted).toBe(true);
    ui.click('试听');
    ui.render();
    await flush();
    expect(ui.text()).toContain('登录已过期');
    expect(ui.onSessionExpired).toHaveBeenCalledOnce();
  });
});

interface SyncSetupOptions {
  probeError?: unknown;
  listModelsError?: unknown;
  initialJob?: VoiceSyncJob | null;
}

async function setupSync(selectedVoices: Voice[] = [], options: SyncSetupOptions = {}) {
  const frame = new HookFrame();
  const onClose = vi.fn();
  const onSessionExpired = vi.fn();
  const onCompletedRefresh = vi.fn();
  const model = {
    rawModelId: 'tts-1',
    displayLabel: 'MiniMax TTS',
    audioRoutes: [
      {
        operation: 'audio.tts',
        enabled: true,
        route: { driver: 'minimax-tts', vendor: 'minimax' },
      },
    ],
  } as unknown as Awaited<ReturnType<typeof adminApi.listModels>>['items'][number];
  const invalidModel = {
    ...model,
    rawModelId: 'disabled-route',
    audioRoutes: [
      {
        operation: 'audio.tts',
        enabled: false,
        route: { driver: 'minimax-tts', vendor: 'minimax' },
      },
    ],
  } as unknown as Awaited<ReturnType<typeof adminApi.listModels>>['items'][number];
  const getProbeStatus = vi.spyOn(adminApi, 'getProbeStatus');
  if (options.probeError) getProbeStatus.mockRejectedValue(options.probeError);
  else getProbeStatus.mockResolvedValue({ hasSavedKey: true } as never);
  const listModels = vi
    .spyOn(adminApi, 'listModels')
    .mockResolvedValue({ items: [model, invalidModel] } as never);
  if (options.listModelsError) listModels.mockRejectedValue(options.listModelsError);
  const render = () =>
    frame.render(() =>
      createElement(VoiceSyncDialog, {
        onClose,
        onSessionExpired,
        onCompletedRefresh,
        selectedVoices,
        initialJob: options.initialJob,
      }),
    );
  const submit = () =>
    fire(
      element(render(), (node) => node.type === 'form'),
      'onSubmit',
      { preventDefault() {} },
    );
  render();
  await flush();
  return {
    frame,
    render,
    submit,
    getProbeStatus,
    listModels,
    onClose,
    onSessionExpired,
    onCompletedRefresh,
    text: () => textContent(render()),
  };
}

describe('voice sync dialog', () => {
  it('loads enabled MiniMax TTS models and blocks paid submission until confirmation', async () => {
    const selected = { ...voice, id: 'missing-preview', hasPreview: false };
    const ui = await setupSync([selected]);
    expect(ui.listModels).not.toHaveBeenCalled();
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '回填模式'),
      'onChange',
      {
        target: { value: 'previews' },
      },
    );
    await flush();
    ui.render();
    expect(ui.listModels).toHaveBeenCalledExactlyOnceWith({ category: 'voice', status: 'enabled' });
    await flush();
    ui.render();
    expect(
      allElements(ui.render()).some(
        (node) => node.type === 'option' && node.props.value === 'disabled-route',
      ),
    ).toBe(false);
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '同步型号'),
      'onChange',
      {
        target: { value: 'tts-1' },
      },
    );
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '试听文案'),
      'onChange',
      { target: { value: '请开始播报' } },
    );
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '临时 OneLink Key'),
      'onChange',
      { target: { value: 'temporary-key' } },
    );
    expect(button(ui.render(), '开始同步').props.disabled).toBe(true);
    const onlySelected = element(ui.render(), (node) => node.props['aria-label'] === '仅补缺试听');
    fire(onlySelected, 'onChange', { target: { checked: true } });
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '付费确认'),
      'onChange',
      {
        target: { checked: true },
      },
    );
    const start = vi.spyOn(api, 'startSync').mockResolvedValue({
      job: { ...syncJob, status: 'succeeded', progress: { phase: 'done', processed: 1, total: 1 } },
    });
    expect(button(ui.render(), '开始同步').props.disabled).toBe(false);
    ui.submit();
    await flush();
    expect(start).toHaveBeenCalledExactlyOnceWith({
      modelId: 'tts-1',
      scope: 'previews',
      maxVoices: 20,
      previewText: '请开始播报',
      voiceIds: [selected.id],
      apiKey: 'temporary-key',
      confirmPaidTts: true,
    });
  });

  it('submits catalog with only scope and an optional non-empty API key', async () => {
    const ui = await setupSync();
    expect(element(ui.render(), (node) => node.props['aria-label'] === '回填模式')).toBeDefined();
    expect(allElements(ui.render()).some((node) => node.props['aria-label'] === '同步型号')).toBe(
      false,
    );
    expect(allElements(ui.render()).some((node) => node.props['aria-label'] === '单次上限')).toBe(
      false,
    );
    expect(allElements(ui.render()).some((node) => node.props['aria-label'] === '试听文案')).toBe(
      false,
    );
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '临时 OneLink Key'),
      'onChange',
      { target: { value: 'catalog-key' } },
    );
    const start = vi.spyOn(api, 'startSync').mockResolvedValue({
      job: { ...syncJob, status: 'succeeded', progress: { phase: 'done', processed: 1, total: 1 } },
    });
    ui.submit();
    await flush();
    expect(start).toHaveBeenCalledExactlyOnceWith({ scope: 'catalog', apiKey: 'catalog-key' });
  });

  it('submits all with the paid whitelist and rejects an invalid maxVoices value', async () => {
    const ui = await setupSync();
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '回填模式'),
      'onChange',
      {
        target: { value: 'all' },
      },
    );
    await flush();
    ui.render();
    await flush();
    ui.render();
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '同步型号'),
      'onChange',
      {
        target: { value: 'tts-1' },
      },
    );
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '单次上限'),
      'onChange',
      {
        target: { value: '' },
      },
    );
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '付费确认'),
      'onChange',
      {
        target: { checked: true },
      },
    );
    const start = vi.spyOn(api, 'startSync');
    ui.submit();
    await flush();
    expect(start).not.toHaveBeenCalled();
    expect(ui.text()).toContain('单次上限必须是 1–50 的整数');
  });

  it('submits all with the exact paid whitelist when the form is valid', async () => {
    const selected = { ...voice, id: 'all-missing-preview', hasPreview: false };
    const ui = await setupSync([selected]);
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '回填模式'),
      'onChange',
      { target: { value: 'all' } },
    );
    await flush();
    ui.render();
    await flush();
    ui.render();
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '同步型号'),
      'onChange',
      { target: { value: 'tts-1' } },
    );
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '试听文案'),
      'onChange',
      { target: { value: '请开始播报' } },
    );
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '临时 OneLink Key'),
      'onChange',
      { target: { value: 'all-key' } },
    );
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '仅补缺试听'),
      'onChange',
      { target: { checked: true } },
    );
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '付费确认'),
      'onChange',
      { target: { checked: true } },
    );
    const start = vi.spyOn(api, 'startSync').mockResolvedValue({
      job: { ...syncJob, scope: 'all', status: 'running' },
    });
    ui.submit();
    await flush();
    expect(start).toHaveBeenCalledExactlyOnceWith({
      scope: 'all',
      modelId: 'tts-1',
      maxVoices: 20,
      previewText: '请开始播报',
      voiceIds: [selected.id],
      apiKey: 'all-key',
      confirmPaidTts: true,
    });
  });

  it('keeps catalog available when paid model loading fails', async () => {
    const ui = await setupSync([], { listModelsError: new Error('model service unavailable') });
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '回填模式'),
      'onChange',
      {
        target: { value: 'previews' },
      },
    );
    await flush();
    ui.render();
    await flush();
    expect(ui.listModels).toHaveBeenCalledOnce();
    fire(
      element(ui.render(), (node) => node.props['aria-label'] === '回填模式'),
      'onChange',
      {
        target: { value: 'catalog' },
      },
    );
    const start = vi.spyOn(api, 'startSync').mockResolvedValue({
      job: { ...syncJob, status: 'succeeded', progress: { phase: 'done', processed: 1, total: 1 } },
    });
    ui.submit();
    await flush();
    expect(start).toHaveBeenCalledExactlyOnceWith({ scope: 'catalog' });
  });

  it.each([
    [401, '登录已过期', true],
    [503, 'probe unavailable', false],
  ])(
    'handles getProbeStatus %s errors without blocking lifecycle handling',
    async (status, message, expired) => {
      const ui = await setupSync([], {
        probeError: new ApiClientError(status, 'PROBE_ERROR', message),
      });
      if (expired) expect(ui.onSessionExpired).toHaveBeenCalledOnce();
      else expect(ui.text()).toContain(message);
    },
  );

  it('polls to a terminal receipt, refreshes changed rows, and stops after unmount', async () => {
    const ui = await setupSync();
    const runningJob = { ...syncJob, status: 'running' as const };
    const doneJob: VoiceSyncJob = {
      ...syncJob,
      status: 'succeeded',
      progress: { phase: 'done', processed: 5, total: 5 },
      summary: { ...syncJob.summary!, created: 1, enriched: 1, previewsBackfilled: 1 },
    };
    vi.spyOn(api, 'startSync').mockResolvedValue({ job: runningJob });
    const getJob = vi.spyOn(api, 'getSyncJob').mockResolvedValue({ job: doneJob });
    vi.useFakeTimers();
    ui.submit();
    await Promise.resolve();
    ui.render();
    await vi.advanceTimersByTimeAsync(2000);
    await Promise.resolve();
    ui.render();
    expect(getJob).toHaveBeenCalledExactlyOnceWith(runningJob.id, expect.any(AbortSignal));
    expect(ui.onCompletedRefresh).toHaveBeenCalledOnce();
    ui.frame.render(() => null);
    await vi.advanceTimersByTimeAsync(4000);
    expect(getJob).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('unmounts before the running timer fires without issuing a poll request', async () => {
    const ui = await setupSync();
    const runningJob = { ...syncJob, status: 'running' as const };
    vi.spyOn(api, 'startSync').mockResolvedValue({ job: runningJob });
    const getJob = vi.spyOn(api, 'getSyncJob');
    vi.useFakeTimers();
    try {
      ui.submit();
      await Promise.resolve();
      ui.render();
      ui.frame.render(() => null);
      await vi.advanceTimersByTimeAsync(2000);
      expect(getJob).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('aborts an in-flight poll when the dialog unmounts', async () => {
    const ui = await setupSync();
    const runningJob = { ...syncJob, status: 'running' as const };
    vi.spyOn(api, 'startSync').mockResolvedValue({ job: runningJob });
    let signal: AbortSignal | undefined;
    const getJob = vi.spyOn(api, 'getSyncJob').mockImplementation((_id, requestSignal) => {
      signal = requestSignal;
      return new Promise(() => {});
    });
    vi.useFakeTimers();
    try {
      ui.submit();
      await Promise.resolve();
      ui.render();
      await vi.advanceTimersByTimeAsync(2000);
      expect(getJob).toHaveBeenCalledOnce();
      expect(signal?.aborted).toBe(false);
      ui.frame.render(() => null);
      expect(signal?.aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(4000);
      expect(getJob).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops polling and expires the session after a 401 response', async () => {
    const ui = await setupSync();
    const runningJob = { ...syncJob, status: 'running' as const };
    vi.spyOn(api, 'startSync').mockResolvedValue({ job: runningJob });
    const getJob = vi
      .spyOn(api, 'getSyncJob')
      .mockRejectedValue(new ApiClientError(401, 'ADMIN_UNAUTHORIZED', '登录已过期'));
    vi.useFakeTimers();
    try {
      ui.submit();
      await Promise.resolve();
      ui.render();
      await vi.advanceTimersByTimeAsync(2000);
      await Promise.resolve();
      expect(getJob).toHaveBeenCalledOnce();
      expect(ui.onSessionExpired).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(4000);
      expect(getJob).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('surfaces a non-401 poll failure and allows an explicit retry', async () => {
    const ui = await setupSync();
    const runningJob = { ...syncJob, status: 'running' as const };
    vi.spyOn(api, 'startSync').mockResolvedValue({ job: runningJob });
    const getJob = vi
      .spyOn(api, 'getSyncJob')
      .mockRejectedValue(new Error('sync temporarily unavailable'));
    vi.useFakeTimers();
    try {
      ui.submit();
      await Promise.resolve();
      ui.render();
      await vi.advanceTimersByTimeAsync(2000);
      await Promise.resolve();
      expect(ui.text()).toContain('sync temporarily unavailable');
      fire(button(ui.render(), '重试读取状态'), 'onClick');
      ui.render();
      await vi.advanceTimersByTimeAsync(2000);
      await Promise.resolve();
      expect(getJob).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['partial' as const, '部分完成'],
    ['failed' as const, '失败'],
  ])('renders %s receipts with a structured failure table', async (status, label) => {
    const ui = await setupSync();
    const runningJob = { ...syncJob, status: 'running' as const };
    const terminalJob: VoiceSyncJob = {
      ...syncJob,
      status,
      progress: { phase: 'done', processed: 2, total: 2 },
      summary: {
        ...syncJob.summary!,
        failed: 1,
        errors: [
          {
            upstreamId: 'upstream-1',
            stage: 'catalog',
            code: 'UPSTREAM_TIMEOUT',
            message: '上游超时',
          },
        ],
      },
    };
    vi.spyOn(api, 'startSync').mockResolvedValue({ job: runningJob });
    vi.spyOn(api, 'getSyncJob').mockResolvedValue({ job: terminalJob });
    vi.useFakeTimers();
    try {
      ui.submit();
      await Promise.resolve();
      ui.render();
      await vi.advanceTimersByTimeAsync(2000);
      await Promise.resolve();
      expect(ui.text()).toContain(label);
      expect(ui.text()).toContain('upstream-1');
      expect(ui.text()).toContain('目录');
      expect(element(ui.render(), (node) => node.type === 'tbody')).toBeDefined();
    } finally {
      ui.frame.render(() => null);
      vi.useRealTimers();
    }
  });

  it('refreshes the library when startSync directly returns a changed terminal job', async () => {
    const ui = await setupSync();
    const terminalJob: VoiceSyncJob = {
      ...syncJob,
      status: 'succeeded',
      progress: { phase: 'done', processed: 2, total: 2 },
      summary: { ...syncJob.summary!, created: 1 },
    };
    const start = vi.spyOn(api, 'startSync').mockResolvedValue({ job: terminalJob });
    ui.submit();
    await flush();
    expect(start).toHaveBeenCalledExactlyOnceWith({ scope: 'catalog' });
    expect(ui.onCompletedRefresh).toHaveBeenCalledOnce();
  });

  it('adopts an initial running job that arrives after the dialog first renders', async () => {
    const options: SyncSetupOptions = { initialJob: null };
    const ui = await setupSync([], options);
    options.initialJob = { ...syncJob, status: 'running' };
    ui.render();
    ui.render();
    expect(ui.text()).toContain('任务进行中');
    ui.frame.render(() => null);
  });
});
