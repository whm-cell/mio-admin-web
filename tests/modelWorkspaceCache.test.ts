import { HookFrame, button, element, fire, textContent } from './componentHarness';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DynamicModelsPage } from '../src/components/DynamicModelsPage';
import { ManualModelsPage } from '../src/components/ManualModelsPage';
import { OneLinkModelsPage } from '../src/components/OneLinkModelsPage';
import { RevisionsPage } from '../src/components/RevisionsPage';
import { TemplatesPage } from '../src/components/TemplatesPage';
import { useModelWorkspaceStore } from '../src/components/modelWorkspaceStore';
import type { ModelWorkspaceStore } from '../src/components/modelWorkspaceStore';
import type {
  AdminDynamicSceneView,
  AdminModelItem,
  AdminPlatformDefaultItem,
  DiscoveryCandidateItem,
  ProbeStatus,
  RouteRevisionRecord,
  RouteTemplateItem,
  TemplatesListResponse,
} from '../src/types';
import {
  hiddenManualModel,
  json,
  onelinkModel,
  pendingResponse,
  sampleTemplate,
  templatesResponse,
  timestamp,
} from './modelFixtures';

type WorkspaceTab = 'onelink' | 'manual' | 'templates' | 'dynamic' | 'revisions' | 'loggedOut';

function WorkspaceShell({
  tab,
  onStore,
}: {
  tab: WorkspaceTab;
  onStore: (store: ModelWorkspaceStore) => void;
}) {
  const workspace = useModelWorkspaceStore();
  onStore(workspace);
  return createElement(
    'div',
    null,
    tab === 'onelink' && createElement(OneLinkModelsPage, { workspace }),
    tab === 'manual' && createElement(ManualModelsPage, { workspace }),
    tab === 'templates' &&
      createElement<{ workspace?: ModelWorkspaceStore }>(TemplatesPage, { workspace }),
    tab === 'dynamic' && createElement(DynamicModelsPage, { workspace }),
    tab === 'revisions' &&
      createElement(RevisionsPage, {
        onRolledBack: () => {
          workspace.invalidateModels();
          workspace.invalidateDynamicScenes();
        },
      }),
  );
}

const defaultProbeStatus: ProbeStatus = {
  hasSavedKey: true,
  maskedHint: 'sk-***',
  keyVersion: 1,
  lastProbedAt: timestamp,
  lastProbeStatus: 'connected',
  lastProbeCount: 1,
  lastProbeError: null,
  updatedBy: 'admin',
  updatedAt: timestamp,
};

const defaultCandidates: DiscoveryCandidateItem[] = [
  {
    rawModelId: 'cand-new-image',
    suggestedCategory: 'image',
    suggestedVendor: 'volcengine',
    supplierMetadata: {},
    importState: 'new',
    lastSeenAt: timestamp,
  },
];

const emptyDefaults: AdminPlatformDefaultItem[] = [
  {
    usage: 'chat',
    rawModelId: null,
    modelRef: null,
    displayLabel: null,
    updatedBy: null,
    updatedAt: null,
  },
  {
    usage: 'image',
    rawModelId: null,
    modelRef: null,
    displayLabel: null,
    updatedBy: null,
    updatedAt: null,
  },
  {
    usage: 'video',
    rawModelId: null,
    modelRef: null,
    displayLabel: null,
    updatedBy: null,
    updatedAt: null,
  },
  {
    usage: 'voice',
    rawModelId: null,
    modelRef: null,
    displayLabel: null,
    updatedBy: null,
    updatedAt: null,
  },
  {
    usage: 'music',
    rawModelId: null,
    modelRef: null,
    displayLabel: null,
    updatedBy: null,
    updatedAt: null,
  },
];

function makeScene(overrides: Partial<AdminDynamicSceneView> = {}): AdminDynamicSceneView {
  return {
    sceneKey: 'image.smart_upscale',
    label: '智能超清',
    domain: 'image',
    requiredOperation: 'image.generate',
    consumerStatus: 'active',
    description: '高清放大',
    enabled: false,
    revision: 1,
    primaryModelId: hiddenManualModel.rawModelId,
    fallbackModelIds: [],
    modelStates: [],
    updatedBy: 'admin',
    updatedAt: timestamp,
    ...overrides,
  };
}

const enabledRevision: RouteRevisionRecord = {
  id: 'revision-1',
  provider_type: 'onelink',
  raw_model_id: onelinkModel.rawModelId,
  operation: 'image.generate',
  declaration_version: 1,
  action: 'create',
  actor_type: 'admin',
  actor_id: null,
  actor_name: 'admin',
  summary: null,
  before_route: null,
  after_route: onelinkModel.imageRoute,
  created_at: timestamp,
};

function createWorkspaceHarness(rollback?: 'changed' | 'unchanged' | 'failed') {
  const models: AdminModelItem[] = [onelinkModel, hiddenManualModel];
  if (rollback === 'changed' || rollback === 'failed') {
    models[0] = {
      ...onelinkModel,
      imageRoute: { ...onelinkModel.imageRoute, enabled: false },
      imageRouteMeta: { ...onelinkModel.imageRouteMeta!, enabled: false, declarationVersion: 2 },
    };
  }
  const getRevisions = vi.fn(async () =>
    json({ routeRevisions: [enabledRevision], auditLogs: [] }),
  );
  let platformDefaults: AdminPlatformDefaultItem[] = emptyDefaults;
  let templates: TemplatesListResponse = templatesResponse;
  const probe: ProbeStatus = defaultProbeStatus;
  const candidates: DiscoveryCandidateItem[] = defaultCandidates;
  let scenes: AdminDynamicSceneView[] = [makeScene()];

  const counts = {
    getModels: 0,
    getTemplates: 0,
    getProbe: 0,
    getCandidates: 0,
    getDynamic: 0,
  };

  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url === '/api/v1/admin/models' && method === 'GET') {
      counts.getModels += 1;
      return json({ items: models, platformDefaults });
    }
    if (url === '/api/v1/admin/templates' && method === 'GET') {
      counts.getTemplates += 1;
      return json(templates);
    }
    if (url === '/api/v1/admin/templates' && method === 'POST') {
      const created: RouteTemplateItem = {
        ...sampleTemplate,
        id: 'tpl-2',
        templateKey: 'tpl-created',
        label: '新建缓存测试模板',
      };
      templates = { ...templates, items: [...templates.items, created] };
      return json({ template: created });
    }
    if (url === '/api/v1/admin/onelink/probe' && method === 'GET') {
      counts.getProbe += 1;
      return json(probe);
    }
    if (url === '/api/v1/admin/onelink/candidates' && method === 'GET') {
      counts.getCandidates += 1;
      return json({
        totalProbeModels: candidates.length,
        newCount: candidates.filter((c) => c.importState === 'new').length,
        existingCount: 0,
        ignoredCount: 0,
        candidates,
      });
    }
    if (url === '/api/v1/admin/dynamic-models' && method === 'GET') {
      counts.getDynamic += 1;
      return json({ items: scenes });
    }
    if (url.startsWith('/api/v1/admin/revisions?') && method === 'GET') return getRevisions();
    if (rollback && url === '/api/v1/admin/routes/rollback' && method === 'POST') {
      if (rollback === 'failed') return json({ error: { code: 'REVISION_NOT_FOUND' } }, 404);
      if (rollback === 'changed') {
        models[0] = {
          ...onelinkModel,
          imageRouteMeta: { ...onelinkModel.imageRouteMeta!, declarationVersion: 3 },
        };
      }
      return json({
        revisionId: enabledRevision.id,
        rawModelId: enabledRevision.raw_model_id,
        operation: enabledRevision.operation,
        declarationVersion: rollback === 'changed' ? 3 : 1,
        unchanged: rollback === 'unchanged',
      });
    }
    if (url === '/api/v1/admin/models/defaults' && method === 'PUT') {
      const body = JSON.parse(String(init?.body)) as {
        usage: AdminPlatformDefaultItem['usage'];
        rawModelId: string | null;
      };
      platformDefaults = platformDefaults.map((entry) =>
        entry.usage === body.usage
          ? { ...entry, rawModelId: body.rawModelId, modelRef: body.rawModelId }
          : entry,
      );
      return json({ platformDefaults });
    }
    if (url.startsWith('/api/v1/admin/dynamic-models/') && method === 'PUT') {
      const body = JSON.parse(String(init?.body)) as {
        enabled: boolean;
        primaryModelId: string | null;
        fallbackModelIds: string[];
      };
      const updated = makeScene({
        ...scenes[0],
        enabled: body.enabled,
        primaryModelId: body.primaryModelId,
        fallbackModelIds: body.fallbackModelIds,
        revision: (scenes[0]?.revision ?? 1) + 1,
      });
      scenes = [updated];
      return json({ item: updated });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  });

  vi.stubGlobal('fetch', fetchMock);

  const frame = new HookFrame();
  let currentTab: WorkspaceTab = 'onelink';
  let latestStore!: ModelWorkspaceStore;

  const renderTab = (nextTab = currentTab) => {
    currentTab = nextTab;
    return frame.render(() =>
      WorkspaceShell({
        tab: currentTab,
        onStore: (store) => {
          latestStore = store;
        },
      }),
    );
  };

  const settle = async () => {
    await Promise.resolve();
    await Promise.resolve();
    return renderTab();
  };

  return {
    counts,
    fetchMock,
    getRevisions,
    renderTab,
    settle,
    get store() {
      return latestStore;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('model workspace cross-tab cache', () => {
  it('reuses models, templates, probe, candidates, and dynamic scenes across tab switches', async () => {
    const ui = createWorkspaceHarness();

    await vi.waitFor(() => {
      const tree = ui.renderTab('onelink');
      expect(ui.store.modelsLoaded).toBe(true);
      expect(textContent(tree)).toContain(onelinkModel.rawModelId);
    });
    expect(ui.counts).toEqual({
      getModels: 1,
      getTemplates: 1,
      getProbe: 1,
      getCandidates: 1,
      getDynamic: 0,
    });

    ui.renderTab('manual');
    const manualTree = await ui.settle();
    expect(textContent(manualTree)).toContain(hiddenManualModel.rawModelId);
    expect(ui.counts).toEqual({
      getModels: 1,
      getTemplates: 1,
      getProbe: 1,
      getCandidates: 1,
      getDynamic: 0,
    });

    ui.renderTab('templates');
    const templatesTree = await ui.settle();
    expect(textContent(templatesTree)).toContain(sampleTemplate.label);
    expect(ui.counts).toEqual({
      getModels: 1,
      getTemplates: 1,
      getProbe: 1,
      getCandidates: 1,
      getDynamic: 0,
    });

    ui.renderTab('dynamic');
    await vi.waitFor(() => {
      const tree = ui.renderTab('dynamic');
      expect(ui.store.dynamicScenesLoaded).toBe(true);
      expect(textContent(tree)).toContain('智能超清');
    });
    expect(ui.counts).toEqual({
      getModels: 1,
      getTemplates: 1,
      getProbe: 1,
      getCandidates: 1,
      getDynamic: 1,
    });

    ui.renderTab('onelink');
    const backTree = await ui.settle();
    expect(textContent(backTree)).toContain(onelinkModel.rawModelId);
    expect(ui.counts).toEqual({
      getModels: 1,
      getTemplates: 1,
      getProbe: 1,
      getCandidates: 1,
      getDynamic: 1,
    });
  });

  it('syncs template creates and platform defaults immediately without redundant fetches', async () => {
    const ui = createWorkspaceHarness();

    await vi.waitFor(() => {
      ui.renderTab('templates');
      expect(ui.store.templatesLoaded).toBe(true);
    });
    fire(button(ui.renderTab('templates'), '新建快捷模板'), 'onClick');
    fire(button(ui.renderTab('templates'), '表单'), 'onClick');
    const modalForm = element(ui.renderTab('templates'), (node) => node.type === 'form');
    fire(modalForm, 'onSubmit', { preventDefault() {} });
    await vi.waitFor(() => {
      const tree = ui.renderTab('templates');
      expect(textContent(tree)).toContain('新建缓存测试模板');
    });
    expect(ui.counts.getTemplates).toBe(2);

    ui.renderTab('manual');
    const manualTree = await ui.settle();
    expect(ui.store.templates.items.map((t) => t.id)).toContain('tpl-2');
    fire(button(manualTree, '新建手动模型'), 'onClick');
    expect(textContent(ui.renderTab('manual'))).toContain('新建缓存测试模板');
    expect(ui.counts.getTemplates).toBe(2);

    await vi.waitFor(() => {
      ui.renderTab('dynamic');
      expect(ui.store.dynamicScenesLoaded && ui.store.modelsLoaded).toBe(true);
    });
    expect(ui.counts.getModels).toBe(1);

    const imageDefaultSelect = element(
      ui.renderTab('dynamic'),
      (node) => node.type === 'select' && node.props['aria-label'] === '图片默认模型',
    );
    fire(imageDefaultSelect, 'onChange', { target: { value: onelinkModel.rawModelId } });
    await vi.waitFor(() => {
      ui.renderTab('dynamic');
      const imgDefault = ui.store.models?.platformDefaults?.find((d) => d.usage === 'image');
      expect(imgDefault?.rawModelId).toBe(onelinkModel.rawModelId);
    });

    ui.renderTab('onelink');
    const onelinkTree = await ui.settle();
    expect(textContent(onelinkTree)).toContain('平台默认 · 图片');
    expect(ui.counts.getModels).toBe(1);
  });

  it('invalidates dependent cross-tab caches after scene saves and manual refreshes', async () => {
    const ui = createWorkspaceHarness();

    await vi.waitFor(() => {
      ui.renderTab('onelink');
      expect(ui.store.modelsLoaded && ui.store.probeLoaded && ui.store.candidatesLoaded).toBe(true);
    });
    await vi.waitFor(() => {
      ui.renderTab('dynamic');
      expect(ui.store.dynamicScenesLoaded).toBe(true);
    });

    const dynamicTree = ui.renderTab('dynamic');
    const enabledToggle = element(
      dynamicTree,
      (node) => node.type === 'input' && node.props['aria-label'] === '启用 智能超清',
    );
    fire(enabledToggle, 'onChange', { target: { checked: true } });
    fire(button(ui.renderTab('dynamic'), '保存场景配置'), 'onClick');
    await vi.waitFor(() => {
      ui.renderTab('dynamic');
      expect(ui.store.dynamicScenes[0]?.enabled).toBe(true);
    });

    ui.renderTab('onelink');
    await vi.waitFor(() => {
      ui.renderTab('onelink');
      expect(ui.counts.getModels).toBe(2);
    });
    expect(ui.counts).toEqual({
      getModels: 2,
      getTemplates: 1,
      getProbe: 1,
      getCandidates: 1,
      getDynamic: 1,
    });

    ui.renderTab('manual');
    const manualTree = await ui.settle();
    const refreshBtn = element(
      manualTree,
      (node) => node.type === 'button' && textContent(node.props.children).includes('刷新'),
    );
    fire(refreshBtn, 'onClick');
    await vi.waitFor(() => {
      ui.renderTab('manual');
      expect(ui.counts.getModels).toBe(3);
      expect(ui.counts.getTemplates).toBe(2);
    });

    ui.renderTab('dynamic');
    await vi.waitFor(() => {
      ui.renderTab('dynamic');
      expect(ui.counts.getDynamic).toBe(2);
    });
    expect(ui.counts.getModels).toBe(3);

    ui.renderTab('onelink');
    await vi.waitFor(() => {
      ui.renderTab('onelink');
      expect(ui.counts.getCandidates).toBe(2);
    });
    expect(ui.counts.getModels).toBe(3);
    expect(ui.counts.getTemplates).toBe(2);
  });

  it.each([
    { outcome: 'changed', message: '恢复并发布为新版本 v3', reads: 2 },
    { outcome: 'unchanged', message: '无需重复发布', reads: 1 },
    { outcome: 'failed', message: '未找到目标历史版本记录', reads: 1 },
  ] as const)(
    'limits model and scene refetches after route rollback ($outcome)',
    async ({ outcome, message, reads }) => {
      const ui = createWorkspaceHarness(outcome);
      vi.stubGlobal('window', { confirm: () => true });
      const modelRow = () =>
        element(
          ui.renderTab('onelink'),
          (node) => node.type === 'tr' && textContent(node).includes(onelinkModel.rawModelId),
        );
      await vi.waitFor(() => {
        expect(textContent(modelRow())).toContain(
          outcome === 'unchanged' ? '生图 · 同步' : '生图 · 路由已停用',
        );
      });
      await vi.waitFor(() => expect(textContent(ui.renderTab('dynamic'))).toContain('智能超清'));
      const warmed = {
        getModels: 1,
        getTemplates: 1,
        getProbe: 1,
        getCandidates: 1,
        getDynamic: 1,
      };
      expect(ui.counts).toEqual(warmed);

      const publish = await vi.waitFor(() => button(ui.renderTab('revisions'), '用此快照重新发布'));
      // 刷新历史仍在途时切页，也必须读到重新发布的路由。
      const refresh = pendingResponse();
      if (outcome === 'changed') ui.getRevisions.mockReturnValueOnce(refresh.promise);
      fire(publish, 'onClick');
      await vi.waitFor(() => expect(textContent(ui.renderTab())).toContain(message));
      expect(ui.getRevisions).toHaveBeenCalledTimes(outcome === 'failed' ? 1 : 2);
      expect(ui.counts).toEqual(warmed);

      await vi.waitFor(() => {
        const row = modelRow();
        expect(ui.counts).toEqual({ ...warmed, getModels: reads });
        expect(textContent(row)).toContain(
          outcome === 'failed' ? '生图 · 路由已停用' : '生图 · 同步',
        );
        if (outcome === 'changed') {
          expect(textContent(row)).not.toContain('路由已停用');
          expect(
            element(row, (node) => String(node.props.title).includes('生图 v3 · 已启用')),
          ).toBeDefined();
        }
      });
      await vi.waitFor(() =>
        expect(button(ui.renderTab('dynamic'), '刷新').props.disabled).toBe(false),
      );
      expect(ui.counts).toEqual({ ...warmed, getModels: reads, getDynamic: reads });
      refresh.finish(json({ routeRevisions: [enabledRevision], auditLogs: [] }));
    },
  );

  it('discards in-flight responses across reset and refetches after session reset', async () => {
    const deferred = pendingResponse();
    let modelCalls = 0;
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url === '/api/v1/admin/models') {
        modelCalls += 1;
        if (modelCalls === 1) return deferred.promise;
        return json({ items: [onelinkModel], platformDefaults: emptyDefaults });
      }
      if (url === '/api/v1/admin/templates') {
        return json(templatesResponse);
      }
      throw new Error(`Unexpected url: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const frame = new HookFrame();
    let store!: ModelWorkspaceStore;
    const renderStore = () =>
      frame.render(() => {
        store = useModelWorkspaceStore();
        return null;
      });
    renderStore();

    const inFlight = store.ensureModels();
    store.reset();
    deferred.finish(json({ items: [hiddenManualModel], platformDefaults: emptyDefaults }));
    await inFlight;
    renderStore();

    expect(store.modelsLoaded).toBe(false);
    expect(store.models).toBeNull();
    expect(modelCalls).toBe(1);

    // Full unmount/remount simulation across logout -> login
    const shell = createWorkspaceHarness();
    await vi.waitFor(() => {
      shell.renderTab('manual');
      expect(shell.store.modelsLoaded && shell.store.templatesLoaded).toBe(true);
    });
    expect(shell.counts.getModels).toBe(1);
    expect(shell.counts.getTemplates).toBe(1);

    shell.store.reset();
    shell.renderTab('loggedOut');
    expect(shell.store.modelsLoaded).toBe(false);
    expect(shell.store.templatesLoaded).toBe(false);

    await vi.waitFor(() => {
      shell.renderTab('manual');
      expect(shell.store.modelsLoaded && shell.store.templatesLoaded).toBe(true);
    });
    expect(shell.counts.getModels).toBe(2);
    expect(shell.counts.getTemplates).toBe(2);
  });
});
