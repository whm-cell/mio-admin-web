import { HookFrame, button, dialog, element, fire, textContent } from './componentHarness';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DynamicModelsPage } from '../src/components/DynamicModelsPage';
import { ModelTableWorkspace } from '../src/components/ModelTableWorkspace';
import { ManualModelsPage } from '../src/components/ManualModelsPage';
import { OneLinkCandidatesPanel } from '../src/components/OneLinkCandidatesPanel';
import { OneLinkModelsPage } from '../src/components/OneLinkModelsPage';
import type {
  AdminDynamicSceneView,
  AdminModelItem,
  DiscoveryCandidateItem,
  OneLinkModelSpecItem,
  ProbeStatus,
  RouteTemplateItem,
  TemplatesListResponse,
} from '../src/types';

const timestamp = '2026-12-07T12:00:00.000Z';

function makeModel(overrides: Partial<AdminModelItem> & { rawModelId: string }): AdminModelItem {
  return {
    displayLabel: null,
    vendorLabel: 'volcengine',
    category: 'image',
    description: null,
    originSource: 'onelink-import',
    inBenchmarkCatalog: true,
    inLatestProbe: true,
    benchmarkMetadata: null,
    benchmarkLastSeenAt: timestamp,
    userDiscoveredCount: 0,
    userVerifiedChatCount: 0,
    userVerifiedImageCount: 0,
    userVerifiedVideoCount: 0,
    policy: {
      userVisible: true,
      displayLabel: null,
      callNotes: null,
      updatedBy: null,
      updatedAt: null,
    },
    chatRoute: null,
    imageRoute: {
      rawModelId: overrides.rawModelId,
      operation: 'image.generate',
      driver: 'volcengine-ark-images',
      vendor: 'volcengine',
      classification: 'image',
      submitPath: '/volc/api/v3/images/generations',
      enabled: true,
    },
    videoRoute: null,
    audioRoutes: [],
    chatRouteMeta: null,
    imageRouteMeta: {
      enabled: true,
      runtimeAvailable: true,
      declarationVersion: 1,
      driver: 'volcengine-ark-images',
      vendor: 'volcengine',
      updatedAt: timestamp,
    },
    videoRouteMeta: null,
    sceneBindings: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

const onelinkModel = makeModel({
  rawModelId: 'doubao-seedream-5-0-260128',
  displayLabel: 'Seedream 5.0',
  originSource: 'onelink-import',
  inBenchmarkCatalog: true,
  inLatestProbe: false,
});

const hiddenManualModel = makeModel({
  rawModelId: 'internal-upscale-pro',
  displayLabel: '内部超清专用',
  originSource: 'admin-manual',
  inBenchmarkCatalog: false,
  inLatestProbe: true,
  policy: {
    userVisible: false,
    displayLabel: '内部超清专用',
    callNotes: '仅内部超清垂直业务使用',
    updatedBy: 'admin',
    updatedAt: timestamp,
  },
  sceneBindings: [
    {
      sceneKey: 'image.smart_upscale',
      label: '智能超清',
      role: 'primary',
      priority: 0,
      enabled: true,
    },
  ],
});

const smartUpscaleScene: AdminDynamicSceneView = {
  sceneKey: 'image.smart_upscale',
  label: '智能超清',
  domain: 'image',
  requiredOperation: 'image.generate',
  consumerStatus: 'pending_consumer',
  description: '用于图像智能超清的专用主模型与有序降级链配置。',
  enabled: false,
  revision: 0,
  primaryModelId: null,
  fallbackModelIds: [],
  modelStates: [],
  updatedBy: null,
  updatedAt: null,
};

const sampleTemplate: RouteTemplateItem = {
  id: 'tpl-1',
  templateKey: 'seedream-5',
  label: '火山 Seedream 模板',
  description: '生图同步模板',
  operation: 'image.generate',
  vendor: 'volcengine',
  driver: 'volcengine-ark-images',
  routeTemplate: {
    operation: 'image.generate',
    vendor: 'volcengine',
    driver: 'volcengine-ark-images',
    classification: 'image',
    submitPath: '/volc/api/v3/images/generations',
    enabled: true,
  },
  uiHints: {},
  sortOrder: 10,
  updatedBy: 'admin',
  createdAt: timestamp,
  updatedAt: timestamp,
};

const templatesResponse: TemplatesListResponse = {
  drivers: { chat: [], image: ['volcengine-ark-images'], video: [], audio: [] },
  categories: ['chat', 'image', 'video', 'voice', 'music'],
  items: [sampleTemplate],
};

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

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function pendingResponse<T = Response>() {
  let finish!: (result: T) => void;
  const promise = new Promise<T>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
}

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
  const picker = () => dialog(view(), 'scene-image-model-title');
  const option = (id: string) =>
    element(picker(), (node) => node.type === 'button' && textContent(node).includes(id));
  const choose = async (id: string) => {
    await vi.waitFor(() => expect(option(id).props.disabled).toBe(false));
    fire(option(id), 'onClick');
    expect(renderToStaticMarkup(view())).not.toContain('<dialog');
  };
  view();
  await vi.waitFor(() => expect(textContent(card())).toContain(scene.label));
  return { view, card, control, picker, option, choose, fetchMock, onOpenRevisions };
}

function makeChatModel(
  rawModelId: string,
  metadata: Record<string, unknown> = {},
  declarationVersion = 1,
) {
  const routeIdentity = {
    vendor: 'fixture-provider',
    driver: 'fixture-chat-driver',
    enabled: false,
  };
  return makeModel({
    rawModelId,
    category: 'chat',
    imageRoute: null,
    imageRouteMeta: null,
    chatRouteMeta: { ...routeIdentity, declarationVersion, updatedAt: timestamp },
    chatRoute: {
      ...routeIdentity,
      rawModelId,
      operation: 'chat',
      submitPath: '/fixture/chat',
      sourceKind: 'protocol-reference',
      source: 'existing source',
      sourceVersion: 'existing revision',
      capabilityMetadata: {
        contextWindow: 128_000,
        maxOutputTokens: 20_000,
        inputModalities: ['text'],
        cacheRetention: 'short',
        reasoning: { supported: true },
        ...metadata,
      },
    },
  });
}

function specsWorkspace(items: AdminModelItem[], page = { loading: false }) {
  const frame = new HookFrame();
  const onRefreshAll = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const onNotice = vi.fn();
  const view = () =>
    frame.render(() =>
      ModelTableWorkspace({
        scopeItems: items,
        otherScopeItems: [],
        otherScopeLabel: '其他模型',
        allModels: items,
        fullCatalogError: null,
        platformDefaults: [],
        templates: [],
        drivers: templatesResponse.drivers,
        categories: templatesResponse.categories,
        loading: page.loading,
        editingModelId: null,
        onEditingModelIdChange: vi.fn(),
        onRefreshAll,
        onRefreshTemplates: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
        onNotice,
        onError: vi.fn(),
        batchJsonOpen: false,
        onBatchJsonOpenChange: vi.fn(),
      }),
    );
  return { view, onNotice, onRefreshAll };
}

describe('Model Management redesigned pages', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('previews old and suggested specs, skips questionable rows and atomically publishes the confirmed edits', async () => {
    const clean = makeChatModel('spec-clean', {}, 9);
    const dirty = makeChatModel(
      'spec-dirty',
      { inputModalities: ['text', 'image'], maxRequestImages: 4 },
      17,
    );
    const limited = makeChatModel('spec-limits');
    const failed = makeChatModel('spec-failed');
    const absent = makeChatModel('spec-absent');
    const records = [clean, dirty, limited, failed, absent];
    const items = [
      {
        rawModelId: clean.rawModelId,
        status: 'ok',
        contextWindow: 256_000,
        maxOutputTokens: 32_000,
        supportsVision: true,
        contextRange: null,
        maxOutputRange: null,
        activeChannelCount: 1,
        warnings: [],
      },
      {
        rawModelId: dirty.rawModelId,
        status: 'ok',
        contextWindow: null,
        maxOutputTokens: null,
        supportsVision: false,
        contextRange: null,
        maxOutputRange: null,
        activeChannelCount: 2,
        warnings: ['CONTEXT_UNIT_SUSPECT', 'MAX_OUTPUT_EXCEEDS_CONTEXT'],
      },
      {
        rawModelId: limited.rawModelId,
        status: 'ok',
        contextWindow: 100_000,
        maxOutputTokens: null,
        supportsVision: null,
        contextRange: [100_000, 200_000],
        maxOutputRange: null,
        activeChannelCount: 2,
        warnings: ['MAX_OUTPUT_MISSING', 'CHANNEL_LIMITS_DIVERGED'],
      },
      { rawModelId: failed.rawModelId, status: 'failed', errorCode: 'UPSTREAM_RATE_LIMITED' },
      { rawModelId: absent.rawModelId, status: 'not_found' },
    ] satisfies OneLinkModelSpecItem[];
    const lookup = pendingResponse();
    const publish = pendingResponse();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(lookup.promise)
      .mockReturnValueOnce(publish.promise);
    vi.stubGlobal('fetch', fetchMock);

    const ui = specsWorkspace([...records, onelinkModel]);
    expect(renderToStaticMarkup(ui.view())).not.toContain('拉取 OneLink 规格');
    const checkbox = (tree: ReturnType<typeof ui.view>, label: string) =>
      element(tree, (node) => node.type === 'input' && node.props['aria-label'] === label);
    for (const target of [...records, onelinkModel]) {
      fire(checkbox(ui.view(), '选择 ' + target.rawModelId), 'onChange', {
        target: { checked: true },
      });
    }
    expect(renderToStaticMarkup(ui.view())).toContain('批量设置上下文 (5)');
    fire(button(ui.view(), '拉取 OneLink 规格'), 'onClick');
    const preview = () => dialog(ui.view(), 'batch-fetch-specs-title');
    expect(renderToStaticMarkup(preview())).toContain('正在拉取所选模型的规格');
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/admin/onelink/model-specs',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ rawModelIds: records.map(({ rawModelId }) => rawModelId) }),
      }),
    );

    lookup.finish(json({ fetchedAt: timestamp, items }));
    await vi.waitFor(() => expect(renderToStaticMarkup(preview())).toContain('线路额度不同'));
    const html = renderToStaticMarkup(preview());
    expect(html).toContain('table-fixed');
    expect(html).toContain('原值 128,000');
    expect(html).toContain('线路 100,000–200,000');
    expect(html).toContain('未提供最大输出上限');
    expect(html).toContain('单位疑似有误');
    expect(html).toContain('最大输出超过上下文窗口');
    expect(html).toContain('访问过于频繁');
    expect(html).toContain('未找到该型号');
    expect(html).toContain('关闭视觉会移除现有图片预算');
    expect(html).not.toMatch(/UPSTREAM_RATE_LIMITED|MAX_OUTPUT_MISSING|CONTEXT_UNIT_SUSPECT/);
    expect(checkbox(preview(), '发布 spec-clean').props.checked).toBe(true);
    expect(checkbox(preview(), '发布 spec-limits').props.checked).toBe(true);
    expect(checkbox(preview(), '发布 spec-dirty').props.checked).toBe(false);
    expect(checkbox(preview(), '发布 spec-failed').props.checked).toBe(false);
    expect(checkbox(preview(), '发布 spec-absent').props.checked).toBe(false);

    fire(checkbox(preview(), '发布 spec-limits'), 'onChange', { target: { checked: false } });
    fire(checkbox(preview(), '发布 spec-dirty'), 'onChange', { target: { checked: true } });
    const input = (label: string) => checkbox(preview(), label);
    fire(input('spec-dirty 上下文窗口'), 'onChange', { target: { value: '48000' } });
    fire(input('spec-dirty 最大输出'), 'onChange', { target: { value: '64000' } });
    expect(button(preview(), '确认发布（2 条）').props.disabled).toBe(true);
    expect(renderToStaticMarkup(preview())).toContain('最大输出 Token 不能超过上下文窗口');
    fire(input('spec-dirty 最大输出'), 'onChange', { target: { value: '12000' } });
    const vision = element(
      preview(),
      (node) => node.type === 'select' && node.props['aria-label'] === 'spec-dirty 视觉输入',
    );
    fire(vision, 'onChange', { target: { value: '' } });
    expect(renderToStaticMarkup(preview())).not.toContain('关闭视觉会移除现有图片预算');
    fire(vision, 'onChange', { target: { value: 'text' } });
    expect(button(preview(), '确认发布（2 条）').props.disabled).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const form = element(preview(), (node) => node.type === 'form');
    fire(form, 'onSubmit', { preventDefault() {} });
    fire(form, 'onSubmit', { preventDefault() {} });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/admin/routes');
    const requestBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as {
      routes: Record<string, unknown>[];
      expectedDeclarationVersions: number[];
    };
    expect(requestBody.expectedDeclarationVersions).toEqual([9, 17]);
    expect(requestBody.routes).toEqual([
      {
        ...clean.chatRoute,
        capabilityMetadata: {
          contextWindow: 256_000,
          maxOutputTokens: 32_000,
          inputModalities: ['text', 'image'],
          cacheRetention: 'short',
          reasoning: { supported: true },
        },
      },
      {
        ...dirty.chatRoute,
        capabilityMetadata: {
          contextWindow: 48_000,
          maxOutputTokens: 12_000,
          inputModalities: ['text'],
          cacheRetention: 'short',
          reasoning: { supported: true },
        },
      },
    ]);
    publish.finish(json({ total: 2, updated: 2, unchanged: 0, inserted: 0, revisions: [] }));
    await vi.waitFor(() =>
      expect(ui.onNotice).toHaveBeenCalledWith('已发布 OneLink 规格，更新 2 条，未变化 0 条。'),
    );
    expect(ui.onRefreshAll).toHaveBeenCalledOnce();
    expect(renderToStaticMarkup(ui.view())).not.toContain('批量拉取 OneLink 规格');
  });

  it('blocks a stale preview after a route conflict and republishes only after a fresh confirmation', async () => {
    const original = makeChatModel('spec-target', {}, 3);
    const newer = makeChatModel(original.rawModelId, { contextWindow: 192_000 }, 8);
    newer.chatRoute!.driver = 'new-chat-driver';
    newer.chatRouteMeta!.driver = 'new-chat-driver';
    const records = [original];
    const page = { loading: false };
    const refresh = pendingResponse<AdminModelItem>();
    const spec = {
      rawModelId: original.rawModelId,
      status: 'ok',
      contextWindow: 256_000,
      maxOutputTokens: 32_000,
      supportsVision: null,
      contextRange: null,
      maxOutputRange: null,
      activeChannelCount: 1,
      warnings: [],
    } satisfies OneLinkModelSpecItem;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ fetchedAt: timestamp, items: [spec] }))
      .mockResolvedValueOnce(json({ error: { code: 'ROUTE_REVISION_CONFLICT' } }, 409))
      .mockResolvedValueOnce(json({ fetchedAt: timestamp, items: [spec] }))
      .mockResolvedValueOnce(json({ total: 1, updated: 1, unchanged: 0, inserted: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    const ui = specsWorkspace(records, page);
    ui.onRefreshAll.mockImplementationOnce(async () => {
      page.loading = true;
      records[0] = await refresh.promise;
      page.loading = false;
    });

    const preview = () => dialog(ui.view(), 'batch-fetch-specs-title');
    const submit = () =>
      fire(
        element(preview(), (node) => node.type === 'form'),
        'onSubmit',
        { preventDefault() {} },
      );
    const requestBody = (index: number) =>
      JSON.parse(String(fetchMock.mock.calls[index]?.[1]?.body));
    fire(
      element(ui.view(), (node) => node.props['aria-label'] === '选择 spec-target'),
      'onChange',
      {
        target: { checked: true },
      },
    );
    fire(button(ui.view(), '拉取 OneLink 规格'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(preview())).toContain('原值 128,000'));
    submit();

    await vi.waitFor(() =>
      expect(renderToStaticMarkup(preview())).toContain('预览期间模型路由已变更，本批未发布'),
    );
    expect(requestBody(1)).toMatchObject({ expectedDeclarationVersions: [3] });
    expect(button(preview(), '确认发布（1 条）').props.disabled).toBe(true);
    submit();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(ui.onNotice).not.toHaveBeenCalled();

    fire(button(preview(), '关闭并刷新模型'), 'onClick');
    expect(ui.onRefreshAll).toHaveBeenCalledOnce();
    const trigger = () => button(ui.view(), '拉取 OneLink 规格');
    expect(trigger().props.disabled).toBe(true);
    fire(trigger(), 'onClick');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    refresh.finish(newer);
    await vi.waitFor(() => expect(trigger().props.disabled).toBe(false));

    fire(trigger(), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(preview())).toContain('原值 192,000'));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    submit();
    await vi.waitFor(() => expect(ui.onNotice).toHaveBeenCalledOnce());
    expect(requestBody(3)).toMatchObject({
      expectedDeclarationVersions: [8],
      routes: [{ rawModelId: original.rawModelId, driver: 'new-chat-driver' }],
    });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/admin/onelink/model-specs',
      '/api/v1/admin/routes',
      '/api/v1/admin/onelink/model-specs',
      '/api/v1/admin/routes',
    ]);
  });

  it('cancels a pending preview and shows a request failure without reusing late data or publishing', async () => {
    const target = makeChatModel('spec-target');
    const stale = pendingResponse();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce(
        json({ error: { code: 'ADMIN_INPUT_INVALID', message: 'rawModelIds invalid' } }, 400),
      );
    vi.stubGlobal('fetch', fetchMock);
    const ui = specsWorkspace([target]);
    fire(
      element(ui.view(), (node) => node.props['aria-label'] === '选择 spec-target'),
      'onChange',
      { target: { checked: true } },
    );
    fire(button(ui.view(), '拉取 OneLink 规格'), 'onClick');
    const preview = () => dialog(ui.view(), 'batch-fetch-specs-title');
    fire(button(preview(), '取消'), 'onClick');
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(renderToStaticMarkup(ui.view())).not.toContain('批量拉取 OneLink 规格');
    fire(button(ui.view(), '拉取 OneLink 规格'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(preview())).toContain('规格拉取失败'));
    const late = json({ fetchedAt: timestamp, items: [] });
    stale.finish(late);
    await vi.waitFor(() => expect(late.bodyUsed).toBe(true));
    const html = renderToStaticMarkup(preview());
    expect(html).toContain('规格拉取失败');
    expect(html).not.toMatch(/ADMIN_INPUT_INVALID|rawModelIds|确认发布/);
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      '/api/v1/admin/onelink/model-specs',
      '/api/v1/admin/onelink/model-specs',
    ]);
    expect(ui.onRefreshAll).not.toHaveBeenCalled();
  });

  it('requires reducing the selection when the batch exceeds twenty chat routes', () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const ui = specsWorkspace(
      Array.from({ length: 21 }, (_, index) => makeChatModel('spec-' + index)),
    );
    const selectAll = element(ui.view(), (node) => node.props['aria-label'] === '全选当前列表模型');
    fire(selectAll, 'onChange', { target: { checked: true } });
    const trigger = button(ui.view(), '拉取 OneLink 规格');
    expect(trigger.props.disabled).toBe(true);
    expect(renderToStaticMarkup(ui.view())).toContain('单次最多拉取 20 个对话模型，请减少勾选。');
    fire(trigger, 'onClick');
    expect(fetchMock).not.toHaveBeenCalled();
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
    const items = [onelinkModel, hiddenManualModel, pending, disabled, unrouted];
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
    expect(list).not.toMatch(/old-model|disabled-route|no-route/);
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
      modelStates: [
        {
          rawModelId: 'missing',
          displayLabel: null,
          originSource: null,
          userVisible: false,
          inLatestProbe: false,
          status: 'unavailable',
          reason: 'MODEL_NOT_FOUND',
        },
      ],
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
