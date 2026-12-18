import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HookFrame, allElements, button, element, fire, textContent } from './componentHarness';
import { resolveInitialNav } from '../src/App';
import { ApiClientError } from '../src/api';
import { VoiceLibraryPage } from '../src/components/VoiceLibraryPage';
import { voiceLibraryApi as api } from '../src/voiceLibrary';
import type { Voice } from '../src/voiceLibrary';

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
    const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(voice));
    vi.stubGlobal('fetch', request);
    const input = { name: voice.name, upstreamId: voice.upstreamId };
    const items = [input, null, input];
    const patch = { language: null, tags: [], published: true };
    const preview = { mp3Base64: 'SUQz' };
    const ids = [voice.id, 'second'];
    const signal = new AbortController().signal;
    await api.list();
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
});

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
async function setup(items = [voice]) {
  const frame = new HookFrame();
  const onSessionExpired = vi.fn();
  const render = () => frame.render(() => createElement(VoiceLibraryPage, { onSessionExpired }));
  const list = vi.spyOn(api, 'list').mockResolvedValue({ items });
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
    expect(ui.field('搜索名称或上游 ID').props.value).toBe('');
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
    ui.change('语言', '');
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
      published: true,
    }));
    const ui = await setup([
      ...matches,
      voice,
      { ...voice, id: 'excluded', name: '诗歌', upstreamId: 'other', published: true },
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
