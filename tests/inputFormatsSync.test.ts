import {
  allElements,
  button,
  dialog,
  element,
  fire,
  HookFrame,
  textContent,
} from './componentHarness';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CODE_LABELS } from '../src/api';
import { ManualModelsPage } from '../src/components/ManualModelsPage';
import { OneLinkModelsPage } from '../src/components/OneLinkModelsPage';
import type { FormatPatchItem, InputMediaFormats } from '../src/inputFormatTypes';
import {
  json,
  makeChatModel,
  makeModel,
  pendingResponse,
  specsWorkspace,
  templatesResponse,
  timestamp,
} from './modelFixtures';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const id = 'org/model';
const oldFormats = { image: ['image/jpeg', 'image/png', 'image/webp'], video: [], audio: [] };
const suggested = { image: ['image/png'], video: [], audio: [] };
const videoFormats = {
  image: ['image/gif'],
  video: ['video/mp4', 'video/quicktime'],
  audio: ['audio/flac'],
};
const chat = makeChatModel(
  id,
  { inputModalities: ['text', 'image'], allowedInputImageTypes: oldFormats.image },
  7,
);
const image = makeModel({ rawModelId: id });
const video = {
  driver: 'kling-videos',
  vendor: 'kling',
  enabled: true,
  operation: 'video.generate',
  paramSpec: {
    parameters: { maxImages: 1, maxVideos: 1, maxAudios: 1, allowedInputMedia: videoFormats },
  },
};
const voice = {
  enabled: true,
  verifiedUserCount: 0,
  declarationVersion: 10,
  updatedAt: timestamp,
};
const multi = makeModel({
  ...chat,
  imageRouteMeta: image.imageRouteMeta,
  imageRoute: {
    ...image.imageRoute,
    paramSpec: {
      supportedOperations: ['edit'],
      maxReferenceImages: 2,
      allowedInputImageTypes: ['image/webp'],
    },
  },
  videoRoute: video,
  videoRouteMeta: {
    driver: video.driver,
    vendor: video.vendor,
    declarationVersion: 9,
    updatedAt: timestamp,
    enabled: true,
  },
  audioRoutes: [
    { ...voice, operation: 'audio.tts', route: { vendor: 'minimax', driver: 'minimax-tts' } },
    {
      ...voice,
      operation: 'audio.clone',
      route: {
        vendor: 'minimax',
        driver: 'minimax-clone',
        paramSpec: { allowedSampleTypes: ['audio/mpeg', 'audio/wav', 'audio/mp4'] },
      },
    },
  ],
});

const receipt = { total: 1, inserted: 0, updated: 1, unchanged: 0, revisions: [] };
const formatPath = '/api/v1/admin/models/input-formats/';
const fetchPath = '/api/v1/admin/models/fetch-input-formats';
const patchItem: FormatPatchItem = {
  rawModelId: id,
  operation: 'chat',
  vendor: 'fixture-provider',
  driver: 'fixture-chat-driver',
  inputFormats: suggested,
  source: 'volcengine-ark-docs',
  sourceVersion: '2026-12-16',
};

function control(tree: ReactNode, label: string) {
  return element(tree, (node) => node.props['aria-label'] === label);
}
function columns(tree: ReactNode) {
  return allElements(tree)
    .filter((node) => node.type === 'th' && node.props.scope === 'col')
    .map((node) => textContent(node));
}
function submit(tree: ReactNode) {
  fire(
    element(tree, (node) => node.type === 'form'),
    'onSubmit',
    { preventDefault() {} },
  );
}

function previewEntry(
  item: FormatPatchItem,
  status: string,
  declarationVersion: number | null,
  currentFormats: InputMediaFormats | null = oldFormats,
) {
  return {
    rawModelId: item.rawModelId,
    operation: item.operation,
    status,
    declarationVersion,
    currentFormats,
    nextFormats: item.inputFormats,
  };
}

function selectAll() {
  const textOnly = makeChatModel('no-vision');
  const noReferences = makeModel({
    rawModelId: 'plain-image',
    imageRoute: {
      paramSpec: {
        allowGenerateReferences: false,
        supportedOperations: ['generate'],
        allowedInputImageTypes: [],
      },
    },
    videoRoute: { paramSpec: { parameters: { maxImages: 0, maxVideos: 0, maxAudios: 0 } } },
  });
  const ui = specsWorkspace([multi, textOnly, noReferences]);
  fire(control(ui.view(), '全选当前列表模型'), 'onChange', { target: { checked: true } });
  return {
    ...ui,
    open: () => fire(button(ui.view(), '拉取输入格式'), 'onClick'),
    modal: () => dialog(ui.view(), 'batch-fetch-input-formats-title'),
  };
}

const targets = ['chat', 'image.generate', 'video.generate', 'audio.clone'].map((operation) => ({
  rawModelId: id,
  operation,
}));
const source = { source: 'fixture-provider', sourceVersion: 'sha256-docs' };
const successful = {
  status: 'ok',
  ...source,
  sourceUrl: 'https://example.org/docs',
  ignoredUpstreamFormats: [],
  warnings: [],
};
const fetched = {
  items: [
    {
      ...targets[0],
      ...successful,
      suggestedFormats: suggested,
      ignoredUpstreamFormats: ['image/gif'],
      warnings: ['UPSTREAM_FORMATS_FILTERED'],
    },
    { ...targets[1], status: 'upstream_unreachable', reason: 'TIMEOUT' },
    { ...targets[2], ...successful, source: 'kling', suggestedFormats: videoFormats },
    { ...targets[3], status: 'unsupported_vendor', reason: 'DOCUMENT_NOT_SUPPORTED' },
  ],
};
const chatPatch = { ...patchItem, ...source };
const videoPatch: FormatPatchItem = {
  ...source,
  source: 'kling',
  rawModelId: id,
  operation: 'video.generate',
  vendor: video.vendor,
  driver: video.driver,
  inputFormats: videoFormats,
};
const preview = {
  items: [
    previewEntry(chatPatch, 'ready_to_update', 14),
    previewEntry(videoPatch, 'ready_to_update', 18, videoFormats),
  ],
};

describe('selected media routes', () => {
  it('keeps five catalog columns and describes each input only on hover', () => {
    const ui = selectAll();
    const tree = ui.view();
    expect(columns(tree)).toHaveLength(5);
    const titles = allElements(tree)
      .filter((node) => node.type === 'p')
      .map((node) => node.props.title);
    for (const summary of [
      '输入图片 JPG/PNG/WebP',
      '输入图片 WebP',
      '输入视频 MP4/MOV',
      '输入音频 FLAC',
      '样本 MP3/WAV/M4A',
    ]) {
      expect(titles).toContainEqual(expect.stringContaining(summary));
      expect(textContent(tree)).not.toContain(summary);
    }
    expect(textContent(tree)).not.toContain('批量路由 JSON');
    expect(button(tree, '拉取输入格式').props.disabled).toBe(false);
  });

  it('previews only successful routes and publishes selected rows with the reviewed versions exactly once', async () => {
    const result = pendingResponse();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(fetched))
      .mockResolvedValueOnce(json(preview))
      .mockReturnValueOnce(result.promise);
    vi.stubGlobal('fetch', fetchMock);
    const ui = selectAll();
    ui.open();
    await vi.waitFor(() => expect(textContent(ui.modal())).toContain('已忽略 GIF'));
    expect(columns(ui.modal())).toEqual(['勾选', '模型与路由', '当前格式', '建议格式', '状态']);
    expect(textContent(ui.modal())).toContain('官方页面不可达');
    expect(textContent(ui.modal())).toContain('暂无可用的官方文档');
    expect(textContent(ui.modal())).toContain('输入图片 PNG');
    expect(control(ui.modal(), '发布 org/model 生图').props).toMatchObject({
      disabled: true,
      checked: false,
    });
    expect(control(ui.modal(), '发布 org/model 声音复刻').props.disabled).toBe(true);
    expect(control(ui.modal(), '发布 org/model 对话').props.checked).toBe(true);
    expect(control(ui.modal(), '发布 org/model 视频').props.checked).toBe(true);
    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, JSON.parse(String(init?.body))]),
    ).toEqual([
      [fetchPath, { targets }],
      [formatPath + 'preview', { schemaVersion: 1, items: [chatPatch, videoPatch] }],
    ]);
    fire(control(ui.modal(), '发布 org/model 对话'), 'onChange', { target: { checked: false } });
    expect(button(ui.modal(), '确认发布（1 条）').props.disabled).toBe(false);
    const modal = ui.modal();
    submit(modal);
    submit(modal);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toBe(formatPath + 'publish');
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toEqual({
      schemaVersion: 1,
      items: [{ ...videoPatch, expectedDeclarationVersion: 18 }],
    });
    expect(button(ui.modal(), '关闭').props.disabled).toBe(true);
    result.finish(json(receipt));
    await vi.waitFor(() => expect(ui.onRefreshAll).toHaveBeenCalledOnce());
    expect(ui.onNotice).toHaveBeenCalledWith(expect.stringContaining('更新 1 条'));
    expect(textContent(ui.view())).not.toContain('拉取输入格式');
  });

  it('stops reusing a stale two-route preview on a 409 and asks for a fresh catalog', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(fetched))
      .mockResolvedValueOnce(json(preview))
      .mockResolvedValueOnce(json({ error: { code: 'ROUTE_REVISION_CONFLICT' } }, 409));
    vi.stubGlobal('fetch', request);
    const ui = selectAll();
    ui.open();
    await vi.waitFor(() =>
      expect(button(ui.modal(), '确认发布（2 条）').props.disabled).toBe(false),
    );
    submit(ui.modal());
    await vi.waitFor(() => expect(textContent(ui.modal())).toContain('请刷新模型列表后重试'));
    expect(JSON.parse(String(request.mock.calls[2][1]?.body))).toEqual({
      schemaVersion: 1,
      items: [
        { ...chatPatch, expectedDeclarationVersion: 14 },
        { ...videoPatch, expectedDeclarationVersion: 18 },
      ],
    });
    expect(button(ui.modal(), '确认发布（2 条）').props.disabled).toBe(true);
    submit(ui.modal());
    expect(request).toHaveBeenCalledTimes(3);
    expect(ui.onNotice).not.toHaveBeenCalled();
  });

  it('aborts on close and does not preview late suggestions', async () => {
    const pending = pendingResponse();
    const request = vi.fn<typeof fetch>().mockReturnValue(pending.promise);
    vi.stubGlobal('fetch', request);
    const ui = selectAll();
    ui.open();
    fire(button(ui.modal(), '关闭'), 'onClick');
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
    pending.finish(json(fetched));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(request).toHaveBeenCalledOnce();
  });

  it('counts routes, including disabled declarations, for the 100-target limit', () => {
    const ui = specsWorkspace(
      Array.from({ length: 26 }, (_, n) => ({ ...multi, rawModelId: 'variant-' + n })),
    );
    fire(control(ui.view(), '全选当前列表模型'), 'onChange', { target: { checked: true } });
    expect(button(ui.view(), '拉取输入格式').props.disabled).toBe(true);
    expect(textContent(ui.view())).toContain('单次最多拉取 100 条路由');
  });
});

const patch = {
  schemaVersion: 1,
  items: [
    patchItem,
    { ...patchItem, rawModelId: 'org/unchanged' },
    { ...patchItem, rawModelId: 'org/missing' },
    { ...patchItem, rawModelId: 'org/mismatch', driver: 'another-driver' },
    {
      ...patchItem,
      rawModelId: 'org/invalid',
      inputFormats: { ...suggested, image: ['image/tiff'] },
    },
  ],
};
const patchPreview = {
  items: [
    previewEntry(patch.items[0], 'ready_to_update', 26),
    previewEntry(patch.items[1], 'unchanged', 1, suggested),
    previewEntry(patch.items[2], 'skipped_not_found', null, null),
    previewEntry(patch.items[3], 'skipped_driver_mismatch', 5),
    previewEntry(patch.items[4], 'invalid_formats', 6),
  ],
};
const exported = { schemaVersion: 1, items: [patchItem] };

async function openMenu(Page: typeof ManualModelsPage | typeof OneLinkModelsPage) {
  const calls = vi.fn<typeof fetch>().mockImplementation(async (input) => {
    switch (String(input)) {
      case '/api/v1/admin/models':
        return json({ items: [], platformDefaults: [] });
      case '/api/v1/admin/templates':
        return json(templatesResponse);
      case '/api/v1/admin/onelink/probe':
        return json({ hasSavedKey: false });
      case '/api/v1/admin/onelink/candidates':
        return json({ candidates: [] });
      case formatPath + 'export':
        return json(exported);
      case formatPath + 'preview':
        return json(patchPreview);
      case formatPath + 'publish':
        return json(receipt);
      default:
        throw new Error('Unexpected request ' + String(input));
    }
  });
  vi.stubGlobal('fetch', calls);
  const frame = new HookFrame();
  const view = () => frame.render(() => Page({}));
  const modal = () => dialog(view(), 'input-formats-patch-title');
  const editor = () => control(modal(), '输入格式 JSON');
  const paste = (value: string) => fire(editor(), 'onChange', { target: { value } });
  const show = () => fire(button(modal(), '预览差异'), 'onClick');
  await vi.waitFor(() => expect(button(view(), '刷新').props.disabled).toBe(false));
  expect(textContent(view())).not.toContain('导入/导出输入格式 JSON');
  fire(control(view(), '更多操作'), 'onClick');
  const menu = element(view(), (node) => node.props.role === 'menu');
  expect(
    allElements(menu)
      .filter((node) => node.props.role === 'menuitem')
      .map((node) => textContent(node)),
  ).toEqual(['批量导入/导出路由 JSON', '导入/导出输入格式 JSON']);
  fire(button(menu, '导入/导出输入格式 JSON'), 'onClick');
  return {
    view,
    modal,
    editor,
    paste,
    show,
    calls,
    requests: () => calls.mock.calls.filter(([url]) => String(url).startsWith(formatPath)),
  };
}

describe('offline format patch', () => {
  it.each([
    { name: 'OneLink', Page: OneLinkModelsPage },
    { name: 'manual', Page: ManualModelsPage },
  ])(
    'downloads and copies only the server export on $name without replacing an edited import',
    async ({ Page }) => {
      const ui = await openMenu(Page);
      const anchor = { href: '', download: '', click: vi.fn() };
      const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:formats');
      const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
      vi.stubGlobal('document', { createElement: () => anchor });
      vi.stubGlobal('navigator', { clipboard: { writeText } });
      ui.paste('unfinished draft');
      fire(button(ui.modal(), '导出 JSON'), 'onClick');
      await vi.waitFor(() => expect(anchor.click).toHaveBeenCalledOnce());
      expect(anchor).toMatchObject({ href: 'blob:formats', download: 'model-input-formats.json' });
      const file = createObjectURL.mock.calls[0][0] as Blob;
      expect(file.type).toBe('application/json');
      expect(JSON.parse(await file.text())).toEqual(exported);
      expect(revoke).toHaveBeenCalledWith('blob:formats');
      fire(button(ui.modal(), '复制导出的 JSON'), 'onClick');
      await vi.waitFor(() => expect(textContent(ui.modal())).toContain('已复制导出的 JSON'));
      expect(JSON.parse(writeText.mock.calls[0][0])).toEqual(exported);
      expect(ui.editor().props.value).toBe('unfinished draft');
      expect(ui.requests().map(([url]) => url)).toEqual([formatPath + 'export']);
    },
  );

  it.each([
    { mode: 'paste', Page: OneLinkModelsPage },
    { mode: 'file', Page: ManualModelsPage },
  ])(
    'previews all five outcomes by $mode, preserves source and publishes only ready rows',
    async ({ mode, Page }) => {
      const ui = await openMenu(Page);
      const data = JSON.stringify(patch);
      if (mode === 'file') {
        const file = new File([data], 'formats.json', { type: 'application/json' });
        fire(control(ui.modal(), '选择输入格式 JSON 文件'), 'onChange', {
          target: { files: [file] },
        });
        await vi.waitFor(() => expect(ui.editor().props.value).toBe(data));
      } else ui.paste(data);

      ui.show();
      await vi.waitFor(() => expect(textContent(ui.modal())).toContain('可更新'));
      for (const value of [
        '输入图片 JPG/PNG/WebP',
        '输入图片 PNG',
        '无变化',
        '未找到路由',
        '厂商或驱动不匹配',
        '格式无效',
        '输入图片 TIFF',
      ]) {
        expect(textContent(ui.modal())).toContain(value);
      }
      expect(control(ui.modal(), '发布 org/model 对话').props).toMatchObject({
        checked: true,
        disabled: false,
      });
      for (const { rawModelId } of patch.items.slice(1)) {
        expect(control(ui.modal(), '发布 ' + rawModelId + ' 对话').props).toMatchObject({
          checked: false,
          disabled: true,
        });
      }
      expect(ui.requests()).toHaveLength(1);
      expect(ui.requests()[0][0]).toBe(formatPath + 'preview');
      expect(JSON.parse(String(ui.requests()[0][1]?.body))).toEqual(patch);
      expect(button(ui.modal(), '确认发布（1 条）').props.disabled).toBe(false);
      submit(ui.modal());
      await vi.waitFor(() => expect(textContent(ui.view())).toContain('输入格式已发布'));
      expect(ui.requests()[1][0]).toBe(formatPath + 'publish');
      expect(JSON.parse(String(ui.requests()[1][1]?.body))).toEqual({
        schemaVersion: 1,
        items: [{ ...patchItem, expectedDeclarationVersion: 26 }],
      });
      expect(ui.calls.mock.calls.filter(([url]) => url === '/api/v1/admin/models')).toHaveLength(2);
    },
  );

  it('only parses the envelope, relies on preview for malformed items, and drops an edited preview', async () => {
    const ui = await openMenu(ManualModelsPage);
    ui.paste('{');
    ui.show();
    expect(textContent(ui.modal())).toContain('JSON 语法错误');
    ui.paste('{"schemaVersion":1}');
    ui.show();
    expect(textContent(ui.modal())).toContain('items 数组');
    expect(ui.requests()).toHaveLength(0);
    const malformed = { schemaVersion: 1, items: [{ ...patchItem, inputFormats: 'invalid' }] };
    ui.calls.mockResolvedValueOnce(
      json({ items: [{ ...previewEntry(patchItem, 'invalid_formats', 3), nextFormats: null }] }),
    );
    ui.paste(JSON.stringify(malformed));
    ui.show();
    await vi.waitFor(() => expect(textContent(ui.modal())).toContain('格式无效'));
    expect(JSON.parse(String(ui.requests()[0][1]?.body))).toEqual(malformed);
    expect(button(ui.modal(), '确认发布（0 条）').props.disabled).toBe(true);
    fire(button(ui.modal(), '返回编辑'), 'onClick');
    ui.paste(JSON.stringify(patch));
    ui.show();
    await vi.waitFor(() => expect(textContent(ui.modal())).toContain('可更新'));
    fire(control(ui.modal(), '发布 org/model 对话'), 'onChange', { target: { checked: false } });
    expect(button(ui.modal(), '确认发布（0 条）').props.disabled).toBe(true);
    fire(button(ui.modal(), '返回编辑'), 'onClick');
    expect(ui.editor().props.value).toBe(JSON.stringify(patch));
    ui.paste('changed');
    expect(textContent(ui.modal())).not.toContain('确认发布');
    expect(ui.requests().map(([url]) => url)).toEqual([
      formatPath + 'preview',
      formatPath + 'preview',
    ]);
  });

  it('keeps the original JSON available when the preview request fails', async () => {
    const ui = await openMenu(ManualModelsPage);
    ui.paste(JSON.stringify(patch));
    ui.calls.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    ui.show();
    await vi.waitFor(() => expect(textContent(ui.modal())).toContain('预览失败，请检查网络后重试'));
    expect(ui.editor().props.value).toBe(JSON.stringify(patch));
    expect(button(ui.modal(), '预览差异').props.disabled).toBe(false);
    expect(ui.requests().map(([url]) => url)).toEqual([formatPath + 'preview']);
  });

  const reason = 'allowedInputImageTypes must not be empty';
  it.each([
    [undefined, '输入格式无效，本批未发布。请核对后重新预览。'],
    [` ${reason} `, `${CODE_LABELS.ROUTE_INVALID}：${reason}`],
  ])(
    'keeps the patch editable and shows the ROUTE_INVALID feedback (%s)',
    async (message, expected) => {
      const ui = await openMenu(ManualModelsPage);
      ui.paste(JSON.stringify(patch));
      ui.show();
      await vi.waitFor(() => expect(textContent(ui.modal())).toContain('可更新'));
      ui.calls.mockResolvedValueOnce(json({ error: { code: 'ROUTE_INVALID', message } }, 400));
      submit(ui.modal());
      await vi.waitFor(() => {
        const alert = element(ui.modal(), (node) => node.props.role === 'alert');
        expect(textContent(alert)).toBe(expected);
      });
      fire(button(ui.modal(), '返回编辑'), 'onClick');
      expect(ui.editor().props.value).toBe(JSON.stringify(patch));
      expect(ui.calls.mock.calls.filter(([url]) => url === '/api/v1/admin/models')).toHaveLength(1);
    },
  );
});
