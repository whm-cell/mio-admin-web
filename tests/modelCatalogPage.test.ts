import {
  HookFrame,
  allElements,
  button,
  component,
  dialog,
  element,
  fire,
  textContent,
} from './componentHarness';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelCatalogPage } from '../src/components/ModelCatalogPage';
import { RouteEditorDrawer } from '../src/components/RouteEditorDrawer';
import { BatchChatContextModal } from '../src/components/BatchChatContextModal';
import {
  PlatformDefaultActions,
  PlatformDefaultsCard,
} from '../src/components/PlatformDefaultsCard';
import type {
  AdminModelItem,
  AdminPlatformDefaultItem,
  DiscoveryCandidateItem,
  PlatformDefaultUsage,
  ProbeStatus,
} from '../src/types';

type Writes = Record<string, () => Response>;

const modelId = 'fixture/chat';
const timestamp = '2026-12-04T12:00:00Z';
const refreshWarning = '写入已生效，但目录刷新失败，请点击刷新';

const model: AdminModelItem = {
  rawModelId: modelId,
  displayLabel: '原始名称',
  vendorLabel: 'fixture-vendor',
  category: 'chat',
  description: null,
  originSource: 'admin-manual',
  inBenchmarkCatalog: false,
  inLatestProbe: false,
  benchmarkMetadata: null,
  benchmarkLastSeenAt: null,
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
  chatRoute: {
    rawModelId: modelId,
    operation: 'chat',
    enabled: true,
    driver: 'fixture-chat-driver',
    submitPath: '/fixture/chat',
    capabilityMetadata: { contextWindow: 8000, maxOutputTokens: 500 },
  },
  imageRoute: null,
  videoRoute: null,
  audioRoutes: [],
  chatRouteMeta: {
    enabled: true,
    declarationVersion: 1,
    driver: 'fixture-chat-driver',
    vendor: 'fixture-vendor',
    updatedAt: timestamp,
  },
  imageRouteMeta: null,
  videoRouteMeta: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};

const candidate: DiscoveryCandidateItem = {
  rawModelId: 'fixture/import',
  suggestedCategory: 'chat',
  suggestedVendor: 'fixture-vendor',
  supplierMetadata: { description: '测试候选' },
  importState: 'new',
  lastSeenAt: timestamp,
};

const probeStatus: ProbeStatus = {
  hasSavedKey: true,
  maskedHint: 'fixture',
  keyVersion: 1,
  lastProbedAt: timestamp,
  lastProbeStatus: 'connected',
  lastProbeCount: 1,
  lastProbeError: null,
  updatedBy: null,
  updatedAt: timestamp,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function catalog(
  items: AdminModelItem[] = [model],
  platformDefaults: AdminPlatformDefaultItem[] = [],
) {
  return json({
    items,
    platformDefaults,
    summary: {
      totalModels: items.length,
      benchmarkModels: 0,
      configuredEnabled: 1,
      configuredDisabled: 0,
      pendingRoutes: 0,
      hiddenFromUsers: 0,
    },
  });
}

function mockRequests(writes: Writes = {}) {
  const reads = {
    full: (): Response | Promise<Response> => catalog(),
    filtered: (): Response | Promise<Response> => catalog(),
    templates: () =>
      json({
        items: [],
        categories: ['chat', 'image'],
        drivers: {
          chat: ['fixture-chat-driver'],
          image: ['fixture-image-driver'],
          video: [],
          audio: [],
        },
      }),
  };
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const path = String(input).replace('/api/v1/admin', '');
    const method = init?.method ?? 'GET';
    if (method === 'GET') {
      if (path === '/models') return reads.full();
      if (path.startsWith('/models?')) return reads.filtered();
      if (path === '/onelink/probe') return json(probeStatus);
      if (path === '/onelink/candidates') return json({ candidates: [candidate] });
      if (path === '/templates') return reads.templates();
    }
    const write = writes[`${method} ${path}`];
    if (write) return write();
    throw new Error(`Unexpected ${method} ${path}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    reads,
    catalogGets: () =>
      fetchMock.mock.calls
        .filter(([path, init]) => String(path).startsWith('/api/v1/admin/models') && !init?.method)
        .map(([path]) => String(path)),
    templateGets: () =>
      fetchMock.mock.calls.filter(
        ([path, init]) => path === '/api/v1/admin/templates' && !init?.method,
      ).length,
    writes: () =>
      fetchMock.mock.calls
        .filter(([, init]) => init?.method)
        .map(([path, init]) => ({
          path,
          method: init!.method,
          body: JSON.parse(String(init?.body)) as unknown,
        })),
  };
}

async function mountPage() {
  const frame = new HookFrame();
  const view = () => frame.render(ModelCatalogPage);
  view();
  await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(modelId));
  return view;
}

function defaultSelect(view: () => ReactNode, label: string) {
  const card = PlatformDefaultsCard(component(view(), PlatformDefaultsCard));
  const settings = element(card, (node) => node.props.label === label);
  const renderSettings = settings.type as (props: typeof settings.props) => ReactNode;
  return element(renderSettings(settings.props), (node) => node.type === 'select');
}

function setFilter(view: () => ReactNode, query: string) {
  const search = element(view(), (node) =>
    String(node.props.placeholder).startsWith('搜索模型 ID'),
  );
  fire(search, 'onChange', { target: { value: query } });
  view();
}

const readFailed = () => json({ error: { code: 'FIXTURE_READ_FAILED' } }, 503);
const published = () => json({ total: 1, inserted: 0, updated: 1, unchanged: 0 });

describe('model catalog administration', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['retains the supplier suggestion', undefined, 'chat'],
    ['explicitly leaves the model unclassified', '', null],
    ['sets a different category', 'image', 'image'],
  ] as const)(
    'imports the selected category when the administrator %s',
    async (_, selection, expected) => {
      const requests = mockRequests({
        'POST /models/import': () => json({ imported: 1, updated: 0, skipped: 0 }),
      });
      const view = await mountPage();
      fire(button(view(), '从探测缓存勾选导入'), 'onClick');
      const importDialog = () => dialog(view(), 'model-import-title');
      const picker = () => element(importDialog(), (node) => node.type === 'select');
      await vi.waitFor(() => expect(picker().props.value).toBe(candidate.suggestedCategory));
      if (selection !== undefined) {
        fire(picker(), 'onChange', { target: { value: selection } });
        expect(picker().props.value).toBe(selection);
      }
      fire(button(importDialog(), '确认导入已勾选模型 (1)'), 'onClick');

      await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain('已导入 1 个模型'));
      expect(requests.writes()).toEqual([
        {
          path: '/api/v1/admin/models/import',
          method: 'POST',
          body: {
            items: [
              {
                rawModelId: candidate.rawModelId,
                vendorLabel: candidate.suggestedVendor,
                category: expected,
                supplierMetadata: candidate.supplierMetadata,
              },
            ],
          },
        },
      ]);
    },
  );

  it('shows the server-reported image runtime blocker in its catalog row and excludes it from choices', async () => {
    const requests = mockRequests();
    const imageMeta = {
      enabled: true,
      declarationVersion: 1,
      driver: 'fixture-image-driver',
      vendor: 'fixture-vendor',
      updatedAt: timestamp,
    };
    const waiting = {
      ...model,
      rawModelId: 'fixture/image-waiting',
      category: 'image',
      chatRoute: null,
      chatRouteMeta: null,
      imageRoute: { driver: imageMeta.driver, paramSpec: { requiresAsync: true } },
      imageRouteMeta: { ...imageMeta, runtimeAvailable: false },
    } satisfies AdminModelItem;
    const compatible = {
      ...waiting,
      rawModelId: 'fixture/image-compatible',
      imageRouteMeta: imageMeta,
    };
    requests.reads.full = () => catalog([model, waiting, compatible]);
    const view = await mountPage();
    const waitingRow = element(
      view(),
      (node) => node.type === 'tr' && textContent(node.props.children).includes(waiting.rawModelId),
    );
    const rowHtml = renderToStaticMarkup(waitingRow);
    expect(rowHtml).toContain('图片默认不可用：图片路由运行未就绪（含异步生图）');
    expect(rowHtml).not.toContain('设为默认 · 图片');
    const html = renderToStaticMarkup(view());
    const imageChoices = html.match(/aria-label="图片默认模型"[^>]*>(.*?)<\/select>/)?.[1];
    expect(imageChoices).toContain(compatible.rawModelId);
    expect(imageChoices).not.toContain(waiting.rawModelId);
  });

  it('renders an import failure in the selected-candidates dialog and imports hidden on success', async () => {
    let acceptImport = false;
    const requests = mockRequests({
      'POST /models/import': () =>
        acceptImport
          ? json({ imported: 1, updated: 0, skipped: 0 })
          : json({ error: { code: 'ADMIN_INPUT_INVALID' } }, 400),
    });
    const view = await mountPage();
    fire(button(view(), '从探测缓存勾选导入'), 'onClick');
    const importDialog = () => dialog(view(), 'model-import-title');
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(importDialog())).toContain('导入的模型默认隐藏'),
    );

    const submit = () => fire(button(importDialog(), '确认导入已勾选模型 (1)'), 'onClick');
    submit();
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(importDialog())).toMatch(
        /role="alert"[^>]*>输入参数格式不符合要求/,
      ),
    );
    expect(requests.catalogGets()).toHaveLength(1);

    acceptImport = true;
    requests.reads.full = readFailed;
    submit();
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(refreshWarning));
    const html = renderToStaticMarkup(view());
    expect(html).toContain('已导入 1 个模型（默认隐藏，待配置并启用路由后上架；跳过已存在 0 个）');
    expect(html).not.toContain('model-import-title');
    expect(requests.writes()).toEqual(
      Array.from({ length: 2 }, () => ({
        path: '/api/v1/admin/models/import',
        method: 'POST',
        body: {
          items: [
            {
              rawModelId: candidate.rawModelId,
              vendorLabel: candidate.suggestedVendor,
              category: candidate.suggestedCategory,
              supplierMetadata: candidate.supplierMetadata,
            },
          ],
        },
      })),
    );
  });

  it('renders a create error inside its dialog and can open the new hidden model outside the filter', async () => {
    const createdId = 'fixture/manual';
    let acceptCreate = false;
    const requests = mockRequests({
      'POST /models': () =>
        acceptCreate
          ? json({ model: { rawModelId: createdId } }, 201)
          : json({ error: { code: 'MODEL_ALREADY_EXISTS' } }, 409),
    });
    const view = await mountPage();
    setFilter(view, modelId);
    fire(button(view(), '新建平台模型'), 'onClick');
    const createDialog = () => dialog(view(), 'model-create-title');
    let html = renderToStaticMarkup(createDialog());
    expect(html).toContain('新建模型默认隐藏。请先发布并启用路由，再上架。');
    expect(html.match(/type="checkbox"/g)).toHaveLength(1);
    fire(
      element(createDialog(), (node) => node.type === 'input' && node.props.required === true),
      'onChange',
      {
        target: { value: createdId },
      },
    );
    const submit = () =>
      fire(
        element(createDialog(), (node) => node.type === 'form'),
        'onSubmit',
        { preventDefault() {} },
      );
    submit();
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(createDialog())).toMatch(
        /role="alert"[^>]*>该模型 ID 已存在于平台模型主表中/,
      ),
    );

    acceptCreate = true;
    requests.reads.full = () =>
      catalog([
        model,
        {
          ...model,
          rawModelId: createdId,
          chatRoute: null,
          chatRouteMeta: null,
          policy: { ...model.policy, userVisible: false },
        },
      ]);
    requests.reads.filtered = readFailed;
    submit();
    await vi.waitFor(() => {
      const drawer = component(view(), RouteEditorDrawer);
      expect(drawer.model?.rawModelId).toBe(createdId);
      expect(renderToStaticMarkup(drawer.catalogRefreshAlert)).toContain(refreshWarning);
    });
    html = renderToStaticMarkup(view());
    expect(html).toContain(`已新建平台模型 ${createdId}（默认隐藏）`);
    expect(html).not.toContain('model-create-title');
    expect(requests.writes()).toHaveLength(2);
    expect(requests.writes()[1]?.body).toEqual({
      rawModelId: createdId,
      displayLabel: null,
      vendorLabel: null,
      category: 'image',
      description: null,
      callNotes: null,
    });
  });

  it.each(['full', 'filtered'] as const)(
    'acknowledges metadata PATCH and keeps its drawer open when the %s catalog read fails',
    async (failedRead) => {
      const requests = mockRequests({
        'PATCH /models': () => json({ model: { rawModelId: modelId } }),
      });
      const view = await mountPage();
      const filteredModel = { ...model, displayLabel: '筛选目录的新名称' };
      requests.reads.filtered = () => catalog([filteredModel]);
      setFilter(view, modelId);
      await vi.waitFor(() =>
        expect(renderToStaticMarkup(view())).toContain(filteredModel.displayLabel),
      );

      const drawerFrame = new HookFrame();
      const drawer = () =>
        drawerFrame.render(() => RouteEditorDrawer(component(view(), RouteEditorDrawer)));
      fire(button(view(), '编辑'), 'onClick');
      component(view(), RouteEditorDrawer).onClose();
      fire(button(view(), '编辑'), 'onClick');
      expect(component(view(), RouteEditorDrawer).model?.displayLabel).toBe(
        filteredModel.displayLabel,
      );
      drawer();
      fire(
        element(
          drawer(),
          (node) => node.type === 'input' && node.props.value === filteredModel.displayLabel,
        ),
        'onChange',
        {
          target: { value: '保存后的名称' },
        },
      );
      requests.reads[failedRead] = readFailed;
      fire(button(drawer(), '保存模型属性'), 'onClick');

      await vi.waitFor(() => {
        const html = renderToStaticMarkup(drawer());
        expect(html).toContain('模型基础信息、可见性与调用要求已保存生效');
        expect(html).toContain(refreshWarning);
      });
      expect(requests.writes()).toEqual([
        {
          path: '/api/v1/admin/models',
          method: 'PATCH',
          body: {
            rawModelId: modelId,
            displayLabel: '保存后的名称',
            vendorLabel: 'fixture-vendor',
            category: 'chat',
            description: null,
            userVisible: true,
            callNotes: null,
          },
        },
      ]);
      expect(requests.catalogGets().slice(-2)).toEqual([
        '/api/v1/admin/models',
        '/api/v1/admin/models?q=fixture%2Fchat',
      ]);

      requests.reads[failedRead] = () => catalog([filteredModel]);
      fire(button(drawer(), '刷新'), 'onClick');
      await vi.waitFor(() => expect(renderToStaticMarkup(drawer())).not.toContain(refreshWarning));
      expect(requests.writes()).toHaveLength(1);
    },
  );

  it('keeps discovery candidates and their selection available while the follow-up reads are pending', async () => {
    const requests = mockRequests({
      'POST /onelink/discover': () =>
        json({
          status: 'connected',
          checkedAt: timestamp,
          discoveredCount: 1,
          newCount: 1,
          existingCount: 0,
          ignoredCount: 0,
          totalCatalogCount: 1,
          savedKey: false,
          error: null,
          candidates: [candidate],
        }),
    });
    const view = await mountPage();
    let finishRead!: (value: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finishRead = resolve;
    });
    requests.reads.full = () => pending;
    fire(button(view(), '用已存 Key 加载 (fixture)'), 'onClick');
    const importDialog = () => dialog(view(), 'model-import-title');
    await vi.waitFor(() =>
      expect(button(importDialog(), '确认导入已勾选模型 (1)').props.disabled).toBe(false),
    );
    fire(button(importDialog(), '清空勾选'), 'onClick');

    finishRead(catalog());
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).not.toContain('animate-spin'));
    expect(button(importDialog(), '确认导入已勾选模型 (0)').props.disabled).toBe(true);
    expect(requests.writes()).toEqual([
      { path: '/api/v1/admin/onelink/discover', method: 'POST', body: {} },
    ]);
  });

  it('keeps the template write receipt in the drawer when refreshing its template list fails', async () => {
    const requests = mockRequests({
      'POST /templates': () => json({ template: { id: 'fixture-template' } }, 201),
    });
    const view = await mountPage();
    fire(button(view(), '编辑'), 'onClick');
    const frame = new HookFrame();
    const drawer = () =>
      frame.render(() => RouteEditorDrawer(component(view(), RouteEditorDrawer)));
    fire(button(drawer(), '另存为快捷模板'), 'onClick');
    for (const [name, value] of [
      ['唯一键 templateKey', 'fixture-template'],
      ['展示标题', '测试模板'],
    ]) {
      fire(
        element(drawer(), (node) => String(node.props.placeholder).startsWith(name)),
        'onChange',
        { target: { value } },
      );
    }

    const listTemplates = requests.reads.templates;
    requests.reads.templates = readFailed;
    fire(button(drawer(), '确认存入模板表'), 'onClick');
    await vi.waitFor(() => {
      const html = renderToStaticMarkup(drawer());
      expect(html).toContain('已将当前路由另存为动态模板「测试模板」');
      expect(html).toContain('模板已保存，但模板列表刷新失败。请关闭抽屉后点击目录的「刷新」。');
    });
    expect(requests.templateGets()).toBe(2);

    fire(button(drawer(), '关闭'), 'onClick');
    requests.reads.templates = listTemplates;
    fire(button(view(), '刷新'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).not.toContain('animate-spin'));
    expect(requests.templateGets()).toBe(3);
    expect(requests.writes()).toEqual([
      expect.objectContaining({ path: '/api/v1/admin/templates', method: 'POST' }),
    ]);
  });

  it('reports the route-required conflict on quick visibility changes before any refresh', async () => {
    const requests = mockRequests({
      'PATCH /models': () => json({ error: { code: 'MODEL_ROUTE_REQUIRED' } }, 409),
    });
    const view = await mountPage();
    requests.reads.filtered = () =>
      catalog([
        {
          ...model,
          policy: { ...model.policy, userVisible: false },
          chatRoute: null,
          chatRouteMeta: null,
        },
      ]);
    setFilter(view, modelId);
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain('已隐藏阻断'));
    fire(button(view(), '已隐藏阻断'), 'onClick');
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(view())).toContain('请先发布并启用该型号的路由，再上架'),
    );
    expect(requests.catalogGets()).toHaveLength(2);
    expect(requests.writes()).toEqual([
      {
        path: '/api/v1/admin/models',
        method: 'PATCH',
        body: { rawModelId: modelId, userVisible: true },
      },
    ]);
  });

  it('retains the confirmed platform default if both catalog reads fail', async () => {
    const current: AdminPlatformDefaultItem = {
      usage: 'chat',
      rawModelId: modelId,
      modelRef: `onelink:${modelId}`,
      displayLabel: '写入返回的默认名称',
      updatedBy: 'fixture-admin',
      updatedAt: timestamp,
    };
    const requests = mockRequests({
      'PUT /models/defaults': () => json({ platformDefaults: [current] }),
    });
    const view = await mountPage();
    setFilter(view, modelId);
    await vi.waitFor(() => expect(requests.catalogGets()).toHaveLength(2));
    requests.reads.full = readFailed;
    requests.reads.filtered = readFailed;

    const rowActions = PlatformDefaultActions(component(view(), PlatformDefaultActions));
    fire(button(rowActions, '设为默认 · 对话'), 'onClick');
    await vi.waitFor(() => {
      const html = renderToStaticMarkup(view());
      expect(html).toContain(current.displayLabel);
      expect(html).toContain(refreshWarning);
    });
    expect(requests.writes()).toEqual([
      {
        path: '/api/v1/admin/models/defaults',
        method: 'PUT',
        body: { usage: 'chat', rawModelId: modelId },
      },
    ]);
  });

  it('keeps stale platform default candidates hidden until a failed full read recovers', async () => {
    const current: AdminPlatformDefaultItem = {
      usage: 'chat',
      rawModelId: modelId,
      modelRef: `onelink:${modelId}`,
      displayLabel: model.displayLabel,
      updatedBy: null,
      updatedAt: null,
    };
    const removed = { ...model, rawModelId: 'fixture/removed-candidate' };
    const replacement = { ...model, rawModelId: 'fixture/replacement-candidate' };
    const requests = mockRequests({
      'PUT /models/defaults': () => json({ platformDefaults: [] }),
    });
    requests.reads.full = () => catalog([model, removed], [current]);
    const view = await mountPage();
    const select = () => defaultSelect(view, '对话');
    const optionValues = () => allElements(select().props.children).map(({ props }) => props.value);
    expect(optionValues()).toEqual(['', modelId, removed.rawModelId]);

    requests.reads.full = readFailed;
    fire(button(view(), '刷新'), 'onClick');
    expect(optionValues()).toEqual(['', modelId, removed.rawModelId]);
    await vi.waitFor(() => expect(optionValues()).toEqual(['', modelId]));

    let finishRead!: () => void;
    const pending = new Promise<void>((resolve) => {
      finishRead = resolve;
    });
    requests.reads.full = async () => {
      await pending;
      return catalog([model, replacement]);
    };
    fire(button(view(), '刷新'), 'onClick');
    expect(requests.catalogGets()).toHaveLength(3);
    expect(optionValues()).toEqual(['', modelId]);
    expect(select().props).toMatchObject({ disabled: false, value: modelId });
    expect(renderToStaticMarkup(view())).toContain('完整候选加载失败');
    expect(requests.writes()).toEqual([]);

    fire(button(view(), '批量导入/导出路由'), 'onClick');
    expect(renderToStaticMarkup(view())).toContain('正在加载完整目录，暂无法导出。');
    expect(
      element(view(), (node) => node.props['aria-label'] === '批量模型路由 JSON').props.value,
    ).toBe('');
    fire(button(view(), '关闭'), 'onClick');

    fire(select(), 'onChange', { target: { value: '' } });
    await vi.waitFor(() => {
      expect(select().props).toMatchObject({ disabled: true, value: '' });
      expect(optionValues()).toEqual(['']);
      expect(requests.catalogGets()).toHaveLength(4);
    });

    finishRead();
    await vi.waitFor(() => expect(optionValues()).toEqual(['', modelId, replacement.rawModelId]));
    expect(select().props).toMatchObject({ disabled: false, value: '' });
    expect(renderToStaticMarkup(view())).not.toContain('完整候选加载失败');
    expect(requests.writes()).toEqual([
      {
        path: '/api/v1/admin/models/defaults',
        method: 'PUT',
        body: { usage: 'chat', rawModelId: null },
      },
    ]);
  });

  const usageFixtures = [
    ['chat', '对话', { chatRoute: model.chatRoute, chatRouteMeta: model.chatRouteMeta }],
    ['image', '图片', { imageRouteMeta: model.chatRouteMeta }],
    ['video', '视频', { videoRouteMeta: model.chatRouteMeta }],
    [
      'voice',
      '语音',
      {
        audioRoutes: [
          {
            operation: 'audio.tts',
            enabled: true,
            runtimeAvailable: true,
            route: {},
            declarationVersion: 1,
            verifiedUserCount: 0,
            updatedAt: timestamp,
          },
        ],
      },
    ],
    ['music', '音乐', { policy: { ...model.policy, userVisible: false } }],
  ] as const satisfies readonly (readonly [
    PlatformDefaultUsage,
    string,
    Partial<AdminModelItem>,
  ])[];

  it.each(usageFixtures)(
    'sets, switches, reloads and clears the %s default from the complete catalog',
    async (usage, label, fields) => {
      const targets = ['first', 'replacement'].map((id): AdminModelItem => ({
        ...model,
        rawModelId: `fixture/${usage}/${id}`,
        displayLabel: null,
        category: usage,
        chatRoute: null,
        chatRouteMeta: null,
        ...fields,
      }));
      const emptyDefaults = usageFixtures.map(([defaultUsage]): AdminPlatformDefaultItem => ({
        usage: defaultUsage,
        rawModelId: null,
        modelRef: null,
        displayLabel: null,
        updatedBy: null,
        updatedAt: null,
      }));
      let defaults = emptyDefaults;
      const confirm = (item: AdminModelItem | undefined) => {
        defaults = emptyDefaults.map((entry) =>
          item && entry.usage === usage
            ? {
                ...entry,
                rawModelId: item.rawModelId,
                modelRef: `onelink:${item.rawModelId}`,
                displayLabel: `写回 ${item.rawModelId}`,
                updatedBy: 'fixture-admin',
                updatedAt: timestamp,
              }
            : entry,
        );
        return json({ platformDefaults: defaults });
      };
      const put = vi
        .fn()
        .mockImplementationOnce(() => confirm(targets[0]))
        .mockImplementationOnce(() => confirm(targets[1]))
        .mockImplementationOnce(() => confirm(undefined));
      const requests = mockRequests({ 'PUT /models/defaults': put });
      requests.reads.full = () => catalog([model, ...targets], defaults);
      requests.reads.filtered = () => catalog([], defaults);

      const view = await mountPage();
      setFilter(view, 'no-matching-model');
      await vi.waitFor(() => expect(requests.catalogGets()).toHaveLength(2));

      for (const target of targets) {
        const select = defaultSelect(view, label);
        expect(select.props.disabled).toBe(false);
        expect(renderToStaticMarkup(select)).toContain(target.rawModelId);
        fire(select, 'onChange', { target: { value: target.rawModelId } });
        expect(defaultSelect(view, label).props).toMatchObject({
          disabled: true,
          value: select.props.value,
        });
        await vi.waitFor(() => {
          expect(defaultSelect(view, label).props).toMatchObject({
            disabled: false,
            value: target.rawModelId,
            title: `写回 ${target.rawModelId} (${target.rawModelId})`,
          });
        });
      }

      const reopened = await mountPage();
      const reopenedSelect = defaultSelect(reopened, label);
      expect(reopenedSelect.props.value).toBe(targets[1].rawModelId);
      fire(reopenedSelect, 'onChange', { target: { value: '' } });
      await vi.waitFor(() => {
        expect(defaultSelect(reopened, label).props).toMatchObject({
          disabled: false,
          value: '',
          title: '未设置',
        });
      });

      const afterClear = defaultSelect(await mountPage(), label);
      expect(afterClear.props).toMatchObject({ value: '', title: '未设置' });
      expect(requests.writes()).toEqual(
        [...targets.map((target) => target.rawModelId), null].map((rawModelId) => ({
          path: '/api/v1/admin/models/defaults',
          method: 'PUT',
          body: { usage, rawModelId },
        })),
      );
    },
  );

  it('reports a stale music category conflict and keeps the confirmed default', async () => {
    const music = { ...model, category: 'music' as const };
    const requests = mockRequests({
      'PUT /models/defaults': () => json({ error: { code: 'MODEL_USAGE_UNSUPPORTED' } }, 409),
    });
    requests.reads.full = () => catalog([music]);
    const view = await mountPage();
    fire(defaultSelect(view, '音乐'), 'onChange', { target: { value: music.rawModelId } });
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(view())).toContain('请选择分类为「音乐」的目录模型'),
    );
    expect(defaultSelect(view, '音乐').props).toMatchObject({
      disabled: false,
      value: '',
      title: '未设置',
    });
    expect(requests.writes()).toEqual([
      {
        path: '/api/v1/admin/models/defaults',
        method: 'PUT',
        body: { usage: 'music', rawModelId: music.rawModelId },
      },
    ]);
    expect(requests.catalogGets()).toHaveLength(1);
  });

  it.each(['POST', 'DELETE'] as const)(
    'closes the route drawer after a confirmed %s and reports a failed catalog refresh',
    async (method) => {
      const requests = mockRequests({
        'POST /routes': published,
        'DELETE /routes': () =>
          json({ deleted: { id: 'revision-1', declarationVersion: 2, action: 'delete' } }),
      });
      const view = await mountPage();
      requests.reads.full = readFailed;
      fire(button(view(), '编辑'), 'onClick');
      const frame = new HookFrame();
      const drawer = () =>
        frame.render(() => RouteEditorDrawer(component(view(), RouteEditorDrawer)));
      drawer();
      if (method === 'POST') {
        fire(button(drawer(), '预览差异并发布路由'), 'onClick');
        fire(button(drawer(), '确认发布并写入版本历史'), 'onClick');
      } else {
        vi.stubGlobal('window', { confirm: () => true });
        fire(button(drawer(), '删除当前路由'), 'onClick');
      }
      await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(refreshWarning));
      expect(allElements(view()).some((node) => node.type === RouteEditorDrawer)).toBe(false);
      expect(requests.writes()).toEqual([
        {
          path: '/api/v1/admin/routes',
          method,
          body:
            method === 'POST'
              ? { route: model.chatRoute }
              : { rawModelId: modelId, operation: 'chat', summary: '后台手动删除 chat 路由' },
        },
      ]);
    },
  );

  it('keeps a deleted model out of the table when the refresh fails', async () => {
    const requests = mockRequests({
      'DELETE /models': () => json({ ok: true, rawModelId: modelId, deletedRoutesCount: 1 }),
    });
    const view = await mountPage();
    requests.reads.full = readFailed;
    fire(
      element(view(), (node) => node.type === 'button' && node.props.title === '删除该模型'),
      'onClick',
    );
    fire(button(view(), '确认删除'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(refreshWarning));
    expect(
      allElements(view()).some(
        (node) => node.type === 'tr' && textContent(node.props.children).includes(modelId),
      ),
    ).toBe(false);
    expect(requests.writes()).toHaveLength(1);
  });

  it('refreshes the catalog after bulk JSON publishing without repeating the publish', async () => {
    const requests = mockRequests({ 'POST /routes': published });
    const view = await mountPage();
    fire(button(view(), '批量导入/导出路由'), 'onClick');
    requests.reads.full = readFailed;
    fire(button(view(), '校验并批量发布'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(refreshWarning));
    expect(renderToStaticMarkup(view())).toContain(
      '批量发布完成：新增 0 条，更新 1 条，未变化 0 条',
    );
    expect(requests.writes()).toEqual([
      {
        path: '/api/v1/admin/routes',
        method: 'POST',
        body: { routes: [model.chatRoute], summary: 'Web 后台批量导入路由' },
      },
    ]);
  });

  it('uses the existing batch contextWindow publish path and reports a failed catalog refresh separately', async () => {
    const requests = mockRequests({ 'POST /routes': published });
    const view = await mountPage();
    const category = element(
      view(),
      (node) => node.type === 'select' && textContent(node.props.children).includes('全部模态'),
    );
    fire(category, 'onChange', { target: { value: 'chat' } });
    fire(
      element(view(), (node) => node.props['aria-label'] === `选择 ${modelId}`),
      'onChange',
      { target: { checked: true } },
    );
    fire(button(view(), '批量设置上下文窗口 (1)'), 'onClick');
    const frame = new HookFrame();
    const batch = () =>
      frame.render(() => BatchChatContextModal(component(view(), BatchChatContextModal)));
    fire(
      element(batch(), (node) => node.type === 'input' && node.props.type === 'number'),
      'onChange',
      {
        target: { value: '16000' },
      },
    );
    requests.reads.filtered = readFailed;
    fire(
      element(batch(), (node) => node.type === 'form'),
      'onSubmit',
      { preventDefault() {} },
    );
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(refreshWarning));
    expect(renderToStaticMarkup(view())).toContain('批量更新文本路由完成');
    expect(requests.writes()).toEqual([
      {
        path: '/api/v1/admin/routes',
        method: 'POST',
        body: {
          routes: [
            {
              ...model.chatRoute,
              capabilityMetadata: { contextWindow: 16000, maxOutputTokens: 500 },
            },
          ],
          summary: '批量设置 1 条文本路由 contextWindow=16000',
        },
      },
    ]);
  });
});
