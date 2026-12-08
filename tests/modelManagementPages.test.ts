import { HookFrame, button, element, fire, textContent } from './componentHarness';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DynamicModelsPage } from '../src/components/DynamicModelsPage';
import { ManualModelsPage } from '../src/components/ManualModelsPage';
import { OneLinkModelsPage } from '../src/components/OneLinkModelsPage';
import type {
  AdminDynamicSceneView,
  AdminModelItem,
  DiscoveryCandidateItem,
  ProbeStatus,
  RouteTemplateItem,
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

describe('Model Management redesigned pages', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('binds a C-end hidden manual model as primary and an OneLink model as fallback in DynamicModelsPage', async () => {
    let savedPayload: unknown = null;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const path = String(input).replace('/api/v1/admin', '');
      const method = init?.method ?? 'GET';
      if (method === 'GET' && path === '/dynamic-models') {
        return json({ items: [smartUpscaleScene] });
      }
      if (method === 'GET' && path === '/models') {
        return json({
          summary: {},
          items: [onelinkModel, hiddenManualModel],
          platformDefaults: [],
        });
      }
      if (method === 'PUT' && path === '/dynamic-models/image.smart_upscale') {
        savedPayload = JSON.parse(String(init?.body));
        return json({
          item: {
            ...smartUpscaleScene,
            enabled: true,
            revision: 1,
            primaryModelId: hiddenManualModel.rawModelId,
            fallbackModelIds: [onelinkModel.rawModelId],
          },
        });
      }
      throw new Error(`Unexpected ${method} ${path}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const frame = new HookFrame();
    const view = () => frame.render(() => DynamicModelsPage({}));
    view();
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain('智能超清'));

    // Save controls stay hidden before any edit
    expect(renderToStaticMarkup(view())).not.toContain('保存场景配置');

    // Hidden manual model is available as primary candidate
    const primarySelect = element(
      view(),
      (node) => node.type === 'select' && node.props['aria-label'] === '智能超清 主模型',
    );
    expect(renderToStaticMarkup(primarySelect)).toContain('internal-upscale-pro');
    expect(renderToStaticMarkup(primarySelect)).toContain('手动/隐藏');

    fire(primarySelect, 'onChange', { target: { value: hiddenManualModel.rawModelId } });
    const enableToggle = element(
      view(),
      (node) => node.type === 'input' && node.props['aria-label'] === '启用 智能超清',
    );
    fire(enableToggle, 'onChange', { target: { checked: true } });

    const fallbackSelect = element(
      view(),
      (node) => node.type === 'select' && node.props['aria-label'] === '智能超清 添加降级模型',
    );
    fire(fallbackSelect, 'onChange', { target: { value: onelinkModel.rawModelId } });
    fire(button(view(), '保存场景配置'), 'onClick');

    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain('已保存'));
    expect(renderToStaticMarkup(view())).not.toContain('保存场景配置');
    expect(savedPayload).toEqual({
      expectedRevision: 0,
      enabled: true,
      primaryModelId: 'internal-upscale-pro',
      fallbackModelIds: ['doubao-seedream-5-0-260128'],
    });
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
        return json({
          drivers: { chat: [], image: ['volcengine-ark-images'], video: [], audio: [] },
          categories: ['chat', 'image', 'video', 'voice', 'music'],
          items: [sampleTemplate],
        });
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
        return json({
          drivers: { chat: [], image: ['volcengine-ark-images'], video: [], audio: [] },
          categories: ['chat', 'image', 'video', 'voice', 'music'],
          items: [sampleTemplate],
        });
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
});
