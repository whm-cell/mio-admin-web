import { HookFrame, button, dialog, element, fire, textContent } from './componentHarness';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DynamicModelsPage } from '../src/components/DynamicModelsPage';
import { ManualModelsPage } from '../src/components/ManualModelsPage';
import { OneLinkCandidatesPanel } from '../src/components/OneLinkCandidatesPanel';
import { OneLinkModelsPage } from '../src/components/OneLinkModelsPage';
import type {
  AdminDynamicSceneView,
  AdminModelItem,
  DiscoveryCandidateItem,
  ProbeStatus,
} from '../src/types';
import {
  timestamp,
  makeModel,
  onelinkModel,
  hiddenManualModel,
  smartUpscaleScene,
  unavailableBinding,
  videoOnlyModel,
  hiddenVideoModel,
  videoModels,
  visionScene,
  visionModels,
  unavailableVisionScene,
  voiceScene,
  sampleTemplate,
  templatesResponse,
  json,
  pendingResponse,
} from './modelFixtures';

afterEach(() => vi.unstubAllGlobals());

const probeStatus: ProbeStatus = {
  hasSavedKey: true,
  maskedHint: 'sk-***888',
  keyVersion: 1,
  lastProbedAt: timestamp,
  lastProbeStatus: 'connected',
  lastProbeCount: 2,
  lastProbeError: null,
  updatedBy: 'admin',
  updatedAt: timestamp,
};

const candidates: DiscoveryCandidateItem[] = [
  {
    rawModelId: 'new-candidate-model',
    suggestedCategory: 'image',
    suggestedVendor: 'volcengine',
    supplierMetadata: { description: '新发现候选' },
    importState: 'new',
    lastSeenAt: timestamp,
  },
  {
    rawModelId: 'ignored-old-model',
    suggestedCategory: 'chat',
    suggestedVendor: 'openai',
    supplierMetadata: { description: '已忽略候选' },
    importState: 'ignored',
    lastSeenAt: timestamp,
  },
];

async function scenePage(scene: AdminDynamicSceneView, initialModels: AdminModelItem[]) {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(json({ items: [scene] }))
    .mockResolvedValueOnce(json({ items: initialModels, platformDefaults: [] }));
  vi.stubGlobal('fetch', fetchMock);
  const frame = new HookFrame();
  const onOpenRevisions = vi.fn();
  const view = () => frame.render(() => DynamicModelsPage({ onOpenRevisions }));
  const card = () => element(view(), (node) => node.type === 'article');
  const control = (label: string) => element(card(), (node) => node.props['aria-label'] === label);
  const picker = () => dialog(view(), `scene-${scene.domain}-model-title`);
  const option = (id: string) =>
    element(picker(), (node) => node.type === 'button' && textContent(node).includes(id));
  const choose = async (id: string) => {
    await vi.waitFor(() => expect(option(id).props.disabled).toBe(false));
    fire(option(id), 'onClick');
    expect(renderToStaticMarkup(view())).not.toContain('<dialog');
  };
  async function saveAfterMismatch(primaryModelId: string, fallbackModelIds: string[]) {
    const selection = { enabled: true, primaryModelId, fallbackModelIds };
    const item = { ...scene, ...selection, revision: scene.revision + 1 };
    fetchMock
      .mockResolvedValueOnce(json({ error: { code: 'SCENE_MODEL_CAPABILITY_MISMATCH' } }, 409))
      .mockResolvedValueOnce(json({ item }));
    fire(button(card(), '保存场景配置'), 'onClick');
    await vi.waitFor(() => expect(textContent(card())).toContain('模型路由不支持该场景所需能力'));
    fire(button(card(), '保存场景配置'), 'onClick');
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toBe(`/api/v1/admin/dynamic-models/${scene.sceneKey}`);
    expect(init?.method).toBe('PUT');
    expect(JSON.parse(String(init?.body))).toEqual({
      expectedRevision: scene.revision,
      ...selection,
    });
    await vi.waitFor(() => expect(textContent(card())).toContain('已保存'));
    expect(textContent(card())).not.toContain('保存场景配置');
  }
  view();
  await vi.waitFor(() => expect(textContent(card())).toContain(scene.label));
  return {
    view,
    card,
    control,
    picker,
    option,
    choose,
    saveAfterMismatch,
    fetchMock,
    onOpenRevisions,
  };
}

describe('scene selection', () => {
  it.each([
    ['video.smart_upscale_1080p', '视频智能超清 1080P'],
    ['video.smart_upscale_4k', '视频智能超清 4K'],
  ])('selects hidden and public video routes and saves the %s chain', async (sceneKey, label) => {
    const scene: AdminDynamicSceneView = {
      ...smartUpscaleScene,
      sceneKey,
      label,
      domain: 'video',
      requiredOperation: 'video.generate',
      consumerStatus: 'active',
      description: '按优先级选择视频模型',
      revision: 3,
    };
    const ui = await scenePage(scene, []);
    ui.fetchMock.mockImplementation(async () => json({ items: videoModels }));
    fire(ui.control(`${label} 选择视频模型`), 'onClick');
    await vi.waitFor(() =>
      expect(ui.option(hiddenVideoModel.rawModelId).props.disabled).toBe(false),
    );
    const list = textContent(ui.picker());
    expect(list).toContain('手动 · 隐藏 · fixture-edit');
    expect(list).toContain(videoOnlyModel.rawModelId);
    expect(list).not.toMatch(/图片模型|Seedream|offline|pending|volcengine-ark-images/);
    fire(ui.control('搜索视频模型'), 'onChange', { target: { value: 'FIXTURE-EDIT' } });
    expect(textContent(ui.picker())).not.toContain(videoOnlyModel.rawModelId);
    await ui.choose(hiddenVideoModel.rawModelId);
    expect(textContent(ui.control(`${label} 更换模型`))).toContain('fixture-edit');
    fire(ui.control(`启用 ${label}`), 'onChange', { target: { checked: true } });
    fire(button(ui.card(), '+ 添加降级模型'), 'onClick');
    await vi.waitFor(() => expect(ui.option(videoOnlyModel.rawModelId).props.disabled).toBe(false));
    expect(textContent(ui.picker())).not.toMatch(/internal-motion|Seedream|offline|pending/);
    await ui.choose(videoOnlyModel.rawModelId);
    expect(textContent(ui.card())).not.toContain('未配置图片路由');

    await ui.saveAfterMismatch(hiddenVideoModel.rawModelId, [videoOnlyModel.rawModelId]);
  });

  it('filters chat.vision_understand and saves a hidden primary with a public fallback', async () => {
    const ui = await scenePage(visionScene, []);
    ui.fetchMock.mockImplementation(async () => json({ items: visionModels }));
    fire(ui.control('视觉理解 选择视觉理解模型'), 'onClick');
    await vi.waitFor(() => expect(ui.option('hidden-vision').props.disabled).toBe(false));
    expect(textContent(ui.picker())).toContain('选择视觉理解模型');
    expect(textContent(ui.option('hidden-vision'))).toContain('隐藏');
    expect(textContent(ui.picker())).not.toMatch(
      /text-only|low-output|png-only|disabled-chat|Seedream|video-only/,
    );
    fire(ui.control('搜索视觉理解模型'), 'onChange', { target: { value: 'text-only' } });
    expect(textContent(ui.picker())).toContain('没有匹配的视觉理解模型');
    fire(ui.control('搜索视觉理解模型'), 'onChange', { target: { value: 'hidden' } });
    await ui.choose('hidden-vision');
    fire(ui.control('启用 视觉理解'), 'onChange', { target: { checked: true } });
    fire(button(ui.card(), '+ 添加降级模型'), 'onClick');
    await vi.waitFor(() => expect(ui.option('public-vision').props.disabled).toBe(false));
    expect(textContent(ui.option('public-vision'))).toContain('公开');
    expect(textContent(ui.picker())).not.toContain('hidden-vision');
    await ui.choose('public-vision');
    expect(ui.fetchMock).toHaveBeenCalledTimes(4);
    await ui.saveAfterMismatch('hidden-vision', ['public-vision']);
  });

  it('explains unavailable vision bindings on the primary and fallback labels', async () => {
    const ui = await scenePage(unavailableVisionScene, visionModels);
    expect(textContent(ui.control('视觉理解 更换模型'))).toContain('未启用图片输入能力');
    expect(textContent(ui.card())).toMatch(/最大输出不足.*不支持 JPEG.*路由已停用/);
    expect(textContent(ui.card())).toContain('场景模型不可用，请检查模型路由');
  });

  it('keeps unsupported scene domains read-only', async () => {
    const ui = await scenePage(voiceScene, [onelinkModel]);
    expect(ui.control('启用 配音').props.disabled).toBe(true);
    expect(textContent(ui.card())).toContain('暂不支持配置此类场景');
    expect(textContent(ui.card())).not.toContain('选择图片模型');
  });

  it('refreshes every picker from enabled image routes, searches locally and saves the ordered chain', async () => {
    const pending = makeModel({
      rawModelId: 'async-draw',
      displayLabel: '异步绘制',
      vendorLabel: 'Example Studio',
      category: null,
      imageRouteMeta: {
        ...onelinkModel.imageRouteMeta!,
        driver: 'fixture-async',
        runtimeAvailable: false,
      },
    });
    const disabled = makeModel({
      rawModelId: 'disabled-route',
      imageRouteMeta: { ...onelinkModel.imageRouteMeta!, enabled: false },
    });
    const unrouted = makeModel({ rawModelId: 'no-route', imageRouteMeta: null, imageRoute: null });
    const items = [onelinkModel, hiddenManualModel, pending, disabled, unrouted, videoOnlyModel];
    const ui = await scenePage(smartUpscaleScene, [makeModel({ rawModelId: 'old-model' })]);
    ui.fetchMock.mockImplementation(async () => json({ items }));
    expect(textContent(ui.card())).toContain('未绑定主模型');
    expect(textContent(ui.card())).toContain('0/5');
    expect(textContent(ui.card())).not.toMatch(/添加降级模型|保存场景配置/);

    fire(ui.control('智能超清 选择图片模型'), 'onClick');
    await vi.waitFor(() => expect(ui.option(pending.rawModelId).props.disabled).toBe(false));
    expect(ui.fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/admin/dynamic-models',
      '/api/v1/admin/models',
      '/api/v1/admin/models',
    ]);
    const list = textContent(ui.picker());
    expect(list).toContain('内部超清专用 (internal-upscale-pro)');
    expect(list).toContain('手动 · 隐藏 · volcengine-ark-images');
    expect(list).toContain('OneLink · 公开 · fixture-async');
    expect(list).not.toMatch(/old-model|disabled-route|no-route|video-only/);
    expect(ui.option(onelinkModel.rawModelId).props.disabled).toBe(false);

    const search = (value: string) => {
      fire(ui.control('搜索图片模型'), 'onChange', { target: { value } });
      return textContent(ui.picker());
    };
    expect(search('不存在的模型')).toContain('没有匹配的图片模型');
    for (const keyword of ['异步绘制', 'ASYNC-DRAW', ' studio ', 'FIXTURE-ASYNC']) {
      const filtered = search(keyword);
      expect(filtered).toContain('异步绘制 (async-draw)');
      expect(filtered).not.toMatch(/内部超清专用|Seedream/);
    }
    search('内部超清');
    await ui.choose(hiddenManualModel.rawModelId);
    expect(ui.fetchMock).toHaveBeenCalledTimes(3);
    expect(textContent(ui.control('智能超清 更换模型'))).toContain('内部超清专用');
    fire(ui.control('启用 智能超清'), 'onChange', { target: { checked: true } });

    fire(button(ui.card(), '+ 添加降级模型'), 'onClick');
    await vi.waitFor(() => expect(ui.option(onelinkModel.rawModelId).props.disabled).toBe(false));
    expect(textContent(ui.picker())).not.toMatch(/internal-upscale-pro|disabled-route|no-route/);
    await ui.choose(onelinkModel.rawModelId);
    fire(button(ui.card(), '+ 添加降级模型'), 'onClick');
    await vi.waitFor(() => expect(ui.option(pending.rawModelId).props.disabled).toBe(false));
    expect(textContent(ui.picker())).not.toMatch(/内部超清专用|Seedream/);
    await ui.choose(pending.rawModelId);
    expect(ui.fetchMock.mock.calls.slice(3).map(([url]) => url)).toEqual([
      '/api/v1/admin/models',
      '/api/v1/admin/models',
    ]);
    expect(textContent(ui.card())).toContain('2/5');
    expect(textContent(ui.card())).toContain('上游已消失');
    fire(ui.control('上移降级模型 async-draw'), 'onClick');
    expect(ui.control('上移降级模型 async-draw').props.disabled).toBe(true);

    const expected = {
      expectedRevision: 0,
      enabled: true,
      primaryModelId: hiddenManualModel.rawModelId,
      fallbackModelIds: [pending.rawModelId, onelinkModel.rawModelId],
    };
    const save = pendingResponse();
    ui.fetchMock.mockReturnValueOnce(save.promise);
    fire(button(ui.card(), '保存场景配置'), 'onClick');
    expect(button(ui.card(), '保存中…').props.disabled).toBe(true);
    expect(ui.control('智能超清 更换模型').props.disabled).toBe(true);
    const [url, init] = ui.fetchMock.mock.calls.at(-1)!;
    expect(url).toBe('/api/v1/admin/dynamic-models/image.smart_upscale');
    expect(init?.method).toBe('PUT');
    expect(JSON.parse(String(init?.body))).toEqual(expected);
    save.finish(
      json({
        item: {
          ...smartUpscaleScene,
          revision: 1,
          enabled: true,
          primaryModelId: expected.primaryModelId,
          fallbackModelIds: expected.fallbackModelIds,
        },
      }),
    );
    await vi.waitFor(() => expect(textContent(ui.card())).toContain('已保存'));
    expect(textContent(ui.card())).not.toContain('保存场景配置');
  });

  it('keeps the last successful list and the unsaved inpaint draft through a failed refresh and retry', async () => {
    const scene: AdminDynamicSceneView = {
      ...smartUpscaleScene,
      sceneKey: 'image.inpaint',
      label: '局部涂抹重绘',
      consumerStatus: 'active',
    };
    const ui = await scenePage(scene, []);
    const items = [hiddenManualModel, onelinkModel];
    ui.fetchMock.mockResolvedValueOnce(json({ items }));
    fire(ui.control('局部涂抹重绘 选择图片模型'), 'onClick');
    await ui.choose(hiddenManualModel.rawModelId);
    fire(ui.control('启用 局部涂抹重绘'), 'onChange', { target: { checked: true } });
    const refresh = pendingResponse();
    ui.fetchMock.mockReturnValueOnce(refresh.promise);
    fire(button(ui.card(), '+ 添加降级模型'), 'onClick');
    expect(ui.option(onelinkModel.rawModelId).props.disabled).toBe(true);
    expect(textContent(ui.picker())).toContain('正在加载图片模型');
    refresh.finish(
      json({ error: { code: 'CATALOG_BUSY', message: '模型目录同步中，请稍后重试' } }, 503),
    );
    await vi.waitFor(() =>
      expect(textContent(ui.picker())).toContain('模型目录同步中，请稍后重试'),
    );
    expect(ui.option(onelinkModel.rawModelId).props.disabled).toBe(false);
    expect(textContent(ui.control('局部涂抹重绘 更换模型'))).toContain('内部超清专用');
    expect(ui.control('启用 局部涂抹重绘').props.checked).toBe(true);
    expect(textContent(ui.card())).toContain('保存场景配置');

    const fresh = makeModel({ rawModelId: 'fresh-maskless-model' });
    ui.fetchMock.mockResolvedValueOnce(json({ items: [hiddenManualModel, fresh] }));
    fire(button(ui.picker(), '重试'), 'onClick');
    await ui.choose(fresh.rawModelId);
    expect(ui.fetchMock).toHaveBeenCalledTimes(5);
    expect(textContent(ui.card())).toContain('fresh-maskless-model');
    expect(textContent(ui.card())).not.toContain('模型目录同步中');
    expect(ui.control('启用 局部涂抹重绘').props.checked).toBe(true);
  });

  it('ignores a late result after Escape and reopening the outpaint picker', async () => {
    const ui = await scenePage(
      {
        ...smartUpscaleScene,
        sceneKey: 'image.outpaint',
        label: '智能扩图',
      },
      [],
    );
    const first = pendingResponse();
    ui.fetchMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(json({ items: [onelinkModel] }));
    fire(ui.control('智能扩图 选择图片模型'), 'onClick');
    const cancel = ui.picker().props.onCancel;
    if (typeof cancel !== 'function') throw new Error('Missing dialog cancel handler');
    cancel({ preventDefault() {} });
    expect(renderToStaticMarkup(ui.view())).not.toContain('<dialog');
    fire(ui.control('智能扩图 选择图片模型'), 'onClick');
    await vi.waitFor(() => expect(ui.option(onelinkModel.rawModelId).props.disabled).toBe(false));
    const late = json({ items: [hiddenManualModel] });
    first.finish(late);
    await vi.waitFor(() => expect(late.bodyUsed).toBe(true));
    expect(textContent(ui.picker())).not.toContain(hiddenManualModel.rawModelId);
    await ui.choose(onelinkModel.rawModelId);
    expect(textContent(ui.control('智能扩图 更换模型'))).toContain('Seedream 5.0');
  });
});

describe('scene publishing', () => {
  it('preserves the draft and last catalog when only the page catalog refresh fails', async () => {
    const ui = await scenePage(smartUpscaleScene, [onelinkModel]);
    ui.fetchMock
      .mockResolvedValueOnce(json({ items: [hiddenManualModel] }))
      .mockResolvedValueOnce(json({ items: [smartUpscaleScene] }))
      .mockRejectedValueOnce(new Error('目录读取失败'));
    const platform = () =>
      element(ui.view(), (node) => node.props['aria-labelledby'] === 'platform-defaults-title');
    const before = renderToStaticMarkup(platform());
    fire(ui.control('智能超清 选择图片模型'), 'onClick');
    await ui.choose(hiddenManualModel.rawModelId);
    expect(renderToStaticMarkup(platform())).toBe(before);

    fire(button(ui.view(), '刷新'), 'onClick');
    await vi.waitFor(() => expect(textContent(platform())).toContain('目录读取失败'));
    expect(textContent(ui.control('智能超清 更换模型'))).toContain('内部超清专用');
    expect(textContent(ui.card())).toContain('保存场景配置');
  });

  it('limits the chain to five, deduplicates a promoted fallback and clears the chain with the primary', async () => {
    const fallbacks = Array.from({ length: 5 }, (_, index) =>
      makeModel({ rawModelId: 'backup-' + index }),
    );
    const items = [hiddenManualModel, ...fallbacks];
    const ui = await scenePage(
      {
        ...smartUpscaleScene,
        enabled: true,
        primaryModelId: hiddenManualModel.rawModelId,
        fallbackModelIds: fallbacks.map((item) => item.rawModelId),
      },
      items,
    );
    expect(textContent(ui.card())).toContain('5/5');
    expect(textContent(ui.card())).not.toContain('添加降级模型');
    fire(button(ui.card(), '变更记录'), 'onClick');
    expect(ui.onOpenRevisions).toHaveBeenCalledWith('image.smart_upscale');
    ui.fetchMock.mockResolvedValueOnce(json({ items }));
    fire(ui.control('智能超清 更换模型'), 'onClick');
    await ui.choose('backup-1');
    expect(textContent(ui.control('智能超清 更换模型'))).toContain('backup-1');
    expect(textContent(ui.card())).toContain('4/5');
    const chain = () => textContent(element(ui.card(), (node) => node.type === 'ol'));
    expect(chain()).not.toContain('backup-1');
    fire(ui.control('下移降级模型 backup-0'), 'onClick');
    expect(chain()).toMatch(/backup-2.*backup-0/);
    fire(ui.control('移除降级模型 backup-2'), 'onClick');
    expect(chain()).not.toContain('backup-2');
    fire(ui.control('清除 智能超清 主模型及降级链'), 'onClick');
    expect(textContent(ui.card())).toContain('0/5');
    expect(textContent(ui.card())).not.toMatch(/backup-|添加降级模型/);
    expect(button(ui.card(), '保存场景配置').props.disabled).toBe(true);
    fire(button(ui.card(), '放弃修改'), 'onClick');
    expect(textContent(ui.card())).toContain('5/5');
    expect(textContent(ui.card())).not.toContain('保存场景配置');
  });

  it('shows binding failures, keeps the draft on save errors and reloads a conflicting revision', async () => {
    const scene: AdminDynamicSceneView = {
      ...smartUpscaleScene,
      revision: 7,
      primaryModelId: 'missing',
      fallbackModelIds: [onelinkModel.rawModelId, 'disabled'],
      modelStates: [unavailableBinding('missing', 'MODEL_NOT_FOUND')],
    };
    const disabled = makeModel({
      rawModelId: 'disabled',
      imageRouteMeta: { ...onelinkModel.imageRouteMeta!, enabled: false },
    });
    const ui = await scenePage(scene, [onelinkModel, disabled]);
    expect(textContent(ui.card())).toContain('模型已删除');
    expect(textContent(ui.card())).toContain('路由已停用');
    expect(textContent(ui.card())).toContain('上游已消失');
    fire(ui.control('移除降级模型 disabled'), 'onClick');
    ui.fetchMock
      .mockResolvedValueOnce(json({ error: { code: 'ADAPTER_PENDING' } }, 409))
      .mockResolvedValueOnce(json({ error: { code: 'SETTINGS_CONFLICT' } }, 409))
      .mockResolvedValueOnce(json({ items: [{ ...smartUpscaleScene, revision: 8 }] }))
      .mockResolvedValueOnce(json({ items: [], platformDefaults: [] }));
    fire(button(ui.card(), '保存场景配置'), 'onClick');
    await vi.waitFor(() => expect(textContent(ui.card())).toContain('路由未就绪'));
    expect(textContent(ui.card())).toContain('1/5');
    fire(button(ui.card(), '保存场景配置'), 'onClick');
    await vi.waitFor(() => expect(textContent(ui.card())).toContain('刷新最新配置'));
    expect(JSON.parse(String(ui.fetchMock.mock.calls.at(-1)?.[1]?.body))).toMatchObject({
      expectedRevision: 7,
    });
    fire(button(ui.card(), '刷新最新配置'), 'onClick');
    await vi.waitFor(() => expect(textContent(ui.card())).toContain('未绑定主模型'));
    expect(textContent(ui.card())).not.toMatch(/刷新最新配置|保存场景配置/);
  });
});

describe('catalog and candidates', () => {
  it('splits OneLink models from manual models, shows upstream drift & cross-source hint, and supports direct ignore/unignore', async () => {
    const writes: { method: string; path: string; body: unknown }[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const path = String(input).replace('/api/v1/admin', '');
      const method = init?.method ?? 'GET';
      if (method === 'GET' && path === '/models') {
        return json({
          summary: {},
          items: [onelinkModel, hiddenManualModel],
          platformDefaults: [],
        });
      }
      if (method === 'GET' && path === '/templates') {
        return json(templatesResponse);
      }
      if (method === 'GET' && path === '/onelink/probe') return json(probeStatus);
      if (method === 'GET' && path === '/onelink/candidates') return json({ candidates });
      if (method === 'POST' && path === '/onelink/ignored') {
        writes.push({ method, path, body: JSON.parse(String(init?.body)) });
        return json({ ignored: 1 });
      }
      if (method === 'DELETE' && path === '/onelink/ignored') {
        writes.push({ method, path, body: JSON.parse(String(init?.body)) });
        return json({ removed: 1 });
      }
      throw new Error(`Unexpected ${method} ${path}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const onJumpToManual = vi.fn();
    const frame = new HookFrame();
    const view = () => frame.render(() => OneLinkModelsPage({ onJumpToManual }));
    view();
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(onelinkModel.rawModelId));

    const initialHtml = renderToStaticMarkup(view());
    expect(initialHtml).toContain('table-fixed');
    expect(initialHtml).toContain('上游已消失');
    expect(initialHtml).not.toContain(hiddenManualModel.rawModelId);

    // Clicking the model ID directly opens RouteEditorDrawer in visual form mode
    fire(button(view(), onelinkModel.rawModelId), 'onClick');
    const drawerHtml = renderToStaticMarkup(view());
    expect(drawerHtml).toContain('1. 模型属性与 C 端可见性');
    expect(drawerHtml).toContain('2. 协议路由与参数规格');
    fire(button(view(), '关闭'), 'onClick');
    expect(renderToStaticMarkup(view())).not.toContain('2. 协议路由与参数规格');

    // Searching a manual model triggers cross-source hint
    const searchInput = element(
      view(),
      (node) => node.type === 'input' && node.props['aria-label'] === '搜索模型',
    );
    fire(searchInput, 'onChange', { target: { value: 'internal-upscale-pro' } });
    expect(renderToStaticMarkup(view())).toContain('前往「手动新增模型配置」查看');
    fire(button(view(), '前往「手动新增模型配置」查看'), 'onClick');
    expect(onJumpToManual).toHaveBeenCalledWith('internal-upscale-pro');

    // Switch to candidates tab and ignore / unignore directly
    fire(
      element(
        view(),
        (node) =>
          node.type === 'button' && textContent(node.props.children).includes('待导入与已忽略候选'),
      ),
      'onClick',
    );
    expect(renderToStaticMarkup(view())).toContain('new-candidate-model');
    fire(button(view(), '忽略'), 'onClick');
    await vi.waitFor(() => {
      expect(writes).toHaveLength(1);
      expect(renderToStaticMarkup(view())).toContain('已忽略 1 个候选模型');
    });
    expect(writes[0]).toEqual({
      method: 'POST',
      path: '/onelink/ignored',
      body: { rawModelIds: ['new-candidate-model'] },
    });

    fire(
      element(
        view(),
        (node) => node.type === 'button' && textContent(node.props.children).includes('已忽略 (1)'),
      ),
      'onClick',
    );
    fire(button(view(), '恢复候选'), 'onClick');
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toEqual({
      method: 'DELETE',
      path: '/onelink/ignored',
      body: { rawModelIds: ['ignored-old-model'] },
    });
  });

  it.each([
    { imported: 2, skipped: 0, notice: '并套用' },
    { imported: 1, skipped: 1, notice: '本批未套用' },
    { imported: 0, skipped: 2, notice: '本批未套用' },
  ])(
    'publishes candidate routes only if no import was skipped ($skipped skipped)',
    async ({ imported, skipped, notice }) => {
      const selectedCandidates: DiscoveryCandidateItem[] = [
        candidates[0]!,
        { ...candidates[0]!, rawModelId: 'another-new-candidate' },
      ];
      const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
        if (input === '/api/v1/admin/models/import') return json({ imported, skipped, updated: 0 });
        if (input === '/api/v1/admin/routes')
          return json({ inserted: 2, updated: 0, unchanged: 0 });
        throw new Error(`Unexpected request ${String(input)}`);
      });
      vi.stubGlobal('fetch', fetchMock);

      const onActionDone = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
      const onError = vi.fn();
      const frame = new HookFrame();
      const view = () =>
        frame.render(() =>
          OneLinkCandidatesPanel({
            candidates: selectedCandidates,
            cacheError: null,
            categories: ['image'],
            templates: [sampleTemplate],
            busy: false,
            onActionDone,
            onError,
          }),
        );
      fire(button(view(), '全选当前候选'), 'onClick');
      fire(
        element(view(), (node) => node.props['aria-label'] === '导入并套用快捷模板'),
        'onChange',
        { target: { value: sampleTemplate.id } },
      );
      fire(button(view(), '导入所选 (2)'), 'onClick');
      await vi.waitFor(() =>
        expect(onActionDone).toHaveBeenCalledWith(expect.stringContaining(notice)),
      );
      expect(onError).not.toHaveBeenCalled();

      const paths = fetchMock.mock.calls.map(([input]) => input);
      expect(paths).toEqual(
        skipped === 0
          ? ['/api/v1/admin/models/import', '/api/v1/admin/routes']
          : ['/api/v1/admin/models/import'],
      );
      if (skipped === 0) {
        expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)).routes).toEqual(
          selectedCandidates.map(({ rawModelId }) => ({
            ...sampleTemplate.routeTemplate,
            rawModelId,
          })),
        );
      }
    },
  );

  it('shows a failed candidate cache read and clears the warning after a successful refresh', async () => {
    const readCandidates = vi
      .fn<() => Response>()
      .mockReturnValueOnce(
        json({ error: { code: 'PROBE_READ_FAILED', message: '探测缓存暂不可读' } }, 503),
      )
      .mockReturnValue(json({ candidates }));
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      if (input === '/api/v1/admin/models') return json({ items: [], platformDefaults: [] });
      if (input === '/api/v1/admin/templates') return json(templatesResponse);
      if (input === '/api/v1/admin/onelink/probe') return json(probeStatus);
      if (input === '/api/v1/admin/onelink/candidates') return readCandidates();
      throw new Error(`Unexpected request ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const frame = new HookFrame();
    const view = () => frame.render(() => OneLinkModelsPage({}));
    fire(button(view(), '待导入与已忽略候选 (0)'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain('探测缓存暂不可读'));
    expect(renderToStaticMarkup(view())).not.toContain('暂无探测缓存');

    fire(button(view(), '刷新'), 'onClick');
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(view())).toContain(candidates[0]!.rawModelId),
    );
    expect(renderToStaticMarkup(view())).not.toContain('探测缓存暂不可读');
  });
});

describe('manual models and route import', () => {
  it('keeps a successful discovery when a pre-discovery cache read completes late', async () => {
    const staleCache = pendingResponse();
    const refreshedCache = pendingResponse();
    const oldCandidate = { ...candidates[0]!, rawModelId: 'stale-candidate' };
    const freshCandidate = { ...candidates[0]!, rawModelId: 'freshly-discovered' };
    const readCandidates = vi
      .fn<() => Promise<Response>>()
      .mockReturnValueOnce(staleCache.promise)
      .mockReturnValueOnce(refreshedCache.promise);
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      if (input === '/api/v1/admin/models') return json({ items: [], platformDefaults: [] });
      if (input === '/api/v1/admin/templates') return json(templatesResponse);
      if (input === '/api/v1/admin/onelink/probe') return json(probeStatus);
      if (input === '/api/v1/admin/onelink/candidates') return readCandidates();
      if (input === '/api/v1/admin/onelink/discover') {
        return json({
          status: 'connected',
          discoveredCount: 1,
          newCount: 1,
          candidates: [freshCandidate],
        });
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const frame = new HookFrame();
    const view = () => frame.render(() => OneLinkModelsPage({}));
    fire(button(view(), '输入 Key 探测'), 'onClick');
    fire(
      element(view(), (node) => node.props['aria-label'] === 'OneLink API Key'),
      'onChange',
      {
        target: { value: 'fixture-key' },
      },
    );
    fire(
      element(view(), (node) => node.type === 'form'),
      'onSubmit',
      { preventDefault() {} },
    );
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(view())).toContain(freshCandidate.rawModelId),
    );
    expect(readCandidates).toHaveBeenCalledTimes(2);

    const staleResponse = json({ candidates: [oldCandidate] });
    staleCache.finish(staleResponse);
    await vi.waitFor(() => expect(staleResponse.bodyUsed).toBe(true));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(renderToStaticMarkup(view())).toContain(freshCandidate.rawModelId);
    expect(renderToStaticMarkup(view())).not.toContain(oldCandidate.rawModelId);

    refreshedCache.finish(json({ candidates: [freshCandidate] }));
    await vi.waitFor(() => expect(button(view(), '刷新').props.disabled).toBe(false));
  });

  it('displays only manual models with sceneBindings and inLatestProbe gentle badge on ManualModelsPage', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const path = String(input).replace('/api/v1/admin', '');
      if (path === '/models') {
        return json({
          summary: {},
          items: [onelinkModel, hiddenManualModel],
          platformDefaults: [],
        });
      }
      if (path === '/templates') {
        return json(templatesResponse);
      }
      throw new Error(`Unexpected GET ${path}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const frame = new HookFrame();
    const view = () => frame.render(() => ManualModelsPage({}));
    view();
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(view())).toContain(hiddenManualModel.rawModelId),
    );
    const html = renderToStaticMarkup(view());
    expect(html).not.toContain(onelinkModel.rawModelId);
    expect(html).toContain('智能超清 · 主');
    expect(html).toContain('已在 OneLink 出现');
    expect(html).toContain('仅内部超清垂直业务使用');
  });

  it.each([
    { label: 'OneLink', Page: OneLinkModelsPage },
    { label: 'manual', Page: ManualModelsPage },
  ])(
    'withdraws a stale $label export on refresh failure and preserves a manual draft',
    async ({ Page }) => {
      const refresh = pendingResponse();
      const readCatalog = vi
        .fn<() => Promise<Response>>()
        .mockResolvedValueOnce(json({ items: [onelinkModel], platformDefaults: [] }))
        .mockReturnValueOnce(refresh.promise)
        .mockResolvedValueOnce(json({ items: [hiddenManualModel], platformDefaults: [] }));
      const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
        if (input === '/api/v1/admin/models') return readCatalog();
        if (input === '/api/v1/admin/templates') return json(templatesResponse);
        if (input === '/api/v1/admin/onelink/probe') return json(probeStatus);
        if (input === '/api/v1/admin/onelink/candidates') return json({ candidates });
        throw new Error(`Unexpected request ${String(input)}`);
      });
      vi.stubGlobal('fetch', fetchMock);

      const frame = new HookFrame();
      const view = () => frame.render(() => Page({}));
      const batch = () => dialog(view(), 'batch-routes-title');
      const editor = () => element(batch(), (node) => node.type === 'textarea');
      const openBatch = () => {
        fire(
          element(view(), (node) => node.props['aria-label'] === '更多操作'),
          'onClick',
        );
        fire(button(view(), '批量导入/导出路由 JSON'), 'onClick');
      };

      await vi.waitFor(() => expect(button(view(), '刷新').props.disabled).toBe(false));
      openBatch();
      expect(JSON.parse(String(editor().props.value))).toEqual([onelinkModel.imageRoute]);

      fire(button(view(), '刷新'), 'onClick');
      expect(editor().props.value).toBe('');
      expect(button(batch(), '校验并批量发布').props.disabled).toBe(true);
      refresh.finish(
        json({ error: { code: 'CATALOG_READ_FAILED', message: '目录暂不可读' } }, 503),
      );
      await vi.waitFor(() =>
        expect(renderToStaticMarkup(batch())).toContain('完整目录加载失败（目录暂不可读）'),
      );
      expect(editor().props.value).toBe('');

      const draft = JSON.stringify([onelinkModel.imageRoute]);
      fire(editor(), 'onChange', { target: { value: draft } });
      expect(button(batch(), '校验并批量发布').props.disabled).toBe(false);
      fire(button(view(), '刷新'), 'onClick');
      await vi.waitFor(() => expect(button(view(), '刷新').props.disabled).toBe(false));
      expect(editor().props.value).toBe(draft);
      fire(button(batch(), '关闭'), 'onClick');
      openBatch();
      expect(JSON.parse(String(editor().props.value))).toEqual([hiddenManualModel.imageRoute]);
    },
  );
});
