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
import { BatchRoutesJsonModal } from '../src/components/BatchRoutesJsonModal';
import { CreateModelModal, DeleteModelDialog } from '../src/components/CreateModelModal';
import { OneLinkImportModal } from '../src/components/OneLinkImportModal';
import {
  CatalogMenu,
  CatalogRow,
  PlatformDefaultsCard,
} from '../src/components/PlatformDefaultsCard';
import type {
  AdminCatalogSummary,
  AdminModelItem,
  AdminPlatformDefaultItem,
  DiscoveryCandidateItem,
  PlatformDefaultUsage,
  ProbeStatus,
} from '../src/types';

type MockResponse = Response | Promise<Response>;
type Writes = Record<string, () => MockResponse>;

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
  summary: Partial<AdminCatalogSummary> = {},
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
      ...summary,
    },
  });
}

function mockRequests(writes: Writes = {}) {
  const reads = {
    full: (): MockResponse => catalog(),
    filtered: (): MockResponse => catalog(),
    probe: (): MockResponse => json(probeStatus),
    candidates: (): MockResponse => json({ candidates: [candidate] }),
    templates: () =>
      json({
        items: [],
        categories: ['chat', 'image', 'video', 'voice', 'music'],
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
      if (path === '/onelink/probe') return reads.probe();
      if (path === '/onelink/candidates') return reads.candidates();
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
          body: init?.body === undefined ? undefined : (JSON.parse(String(init.body)) as unknown),
        })),
  };
}

function pageView() {
  const frame = new HookFrame();
  return () => frame.render(ModelCatalogPage);
}

async function mountPage() {
  const view = pageView();
  await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(modelId));
  return view;
}

function componentView<Props extends object>(
  view: () => ReactNode,
  type: (props: Props) => ReactNode,
) {
  const frame = new HookFrame();
  return () => frame.render(() => type(component(view(), type)));
}

function renderElement(child: ReturnType<typeof element>) {
  return (child.type as (props: typeof child.props) => ReactNode)(child.props);
}

function renderChild(tree: ReactNode, name: string) {
  return renderElement(
    element(tree, (node) => typeof node.type === 'function' && node.type.name === name),
  );
}

function filters(tree: ReactNode) {
  return renderChild(tree, 'CatalogFilters');
}

function probeControls(importDialog: () => ReactNode) {
  const frame = new HookFrame();
  return () => frame.render(() => renderChild(importDialog(), 'ProbeControls'));
}

function submitForm(tree: ReactNode) {
  fire(
    element(tree, (node) => node.type === 'form'),
    'onSubmit',
    { preventDefault() {} },
  );
}

function labelled(tree: ReactNode, label: string) {
  return element(tree, (node) => node.props['aria-label'] === label);
}

function openMenu(tree: ReactNode, label: string) {
  const menu = element(tree, (node) => node.type === CatalogMenu && node.props.label === label);
  const frame = new HookFrame();
  const view = () =>
    frame.render(() => CatalogMenu(menu.props as unknown as Parameters<typeof CatalogMenu>[0]));
  fire(labelled(view(), label), 'onClick');
  return element(view(), (node) => node.props.role === 'menu');
}

function menuItems(tree: ReactNode) {
  return allElements(tree)
    .filter((node) => node.props.role === 'menuitem')
    .map((node) => textContent(node.props.children));
}

function openBatchRoutes(view: () => ReactNode) {
  fire(button(openMenu(view(), '更多目录操作'), '批量导入/导出路由 JSON'), 'onClick');
  const batch = componentView(view, BatchRoutesJsonModal);
  return () => dialog(batch(), 'batch-routes-title');
}

function catalogTable(tree: ReactNode) {
  return renderChild(tree, 'CatalogTable');
}

function rows(tree: ReactNode) {
  return allElements(catalogTable(tree))
    .filter((node) => node.type === CatalogRow)
    .map((node) => element(renderElement(node), (child) => child.type === 'tr'));
}

function row(tree: ReactNode, rawModelId: string) {
  return element(
    rows(tree),
    (node) => node.type === 'tr' && textContent(node.props.children).includes(rawModelId),
  );
}

function selectFilter(tree: ReactNode, label: string, value: string) {
  fire(labelled(filters(tree), label), 'onChange', { target: { value } });
}

function defaultSelect(view: () => ReactNode, label: string) {
  const card = PlatformDefaultsCard(component(view(), PlatformDefaultsCard));
  const settings = element(card, (node) => node.props.label === label);
  const renderSettings = settings.type as (props: typeof settings.props) => ReactNode;
  return element(renderSettings(settings.props), (node) => node.type === 'select');
}

function setFilter(view: () => ReactNode, query: string) {
  fire(labelled(filters(view()), '搜索模型'), 'onChange', { target: { value: query } });
  view();
}

const readFailed = () => json({ error: { code: 'FIXTURE_READ_FAILED' } }, 503);
const readFailedWithoutMessage = () =>
  json({ error: { code: 'FIXTURE_READ_FAILED', message: '' } }, 503);
const published = () => json({ total: 1, inserted: 0, updated: 1, unchanged: 0 });

function pendingResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

function discovered(candidates: DiscoveryCandidateItem[], savedKey = false) {
  return json({
    status: 'connected',
    checkedAt: timestamp,
    discoveredCount: candidates.length,
    newCount: candidates.length,
    existingCount: 0,
    ignoredCount: 0,
    totalCatalogCount: candidates.length,
    savedKey,
    error: null,
    candidates,
  });
}

describe('model catalog administration', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('offers import and manual creation after a successful unfiltered empty read', async () => {
    const requests = mockRequests();
    requests.reads.full = readFailedWithoutMessage;
    const view = pageView();
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain('加载模型目录失败'));
    expect(allElements(catalogTable(view())).some((node) => node.type === 'button')).toBe(false);

    requests.reads.full = () => catalog([], [], { configuredEnabled: 0 });
    fire(button(filters(view()), '刷新'), 'onClick');
    await vi.waitFor(() =>
      expect(button(catalogTable(view()), '从 OneLink 导入模型')).toBeDefined(),
    );
    fire(button(catalogTable(view()), '手动新建模型'), 'onClick');
    const create = componentView(view, CreateModelModal);
    expect(dialog(create(), 'model-create-title').type).toBe('dialog');
    expect(renderToStaticMarkup(dialog(create(), 'model-create-title'))).toContain(
      'aria-modal="true"',
    );
    fire(button(create(), '取消'), 'onClick');
    fire(button(catalogTable(view()), '从 OneLink 导入模型'), 'onClick');
    const importer = componentView(view, OneLinkImportModal);
    expect(dialog(importer(), 'model-import-title').type).toBe('dialog');
    expect(renderToStaticMarkup(dialog(importer(), 'model-import-title'))).toContain(
      'aria-modal="true"',
    );
    expect(allElements(view()).some((node) => node.type === CreateModelModal)).toBe(false);
  });

  it('renders the four catalog columns with identity, route, visibility and actions', async () => {
    const described = { ...model, description: '测试模型描述' };
    const current: AdminPlatformDefaultItem = {
      usage: 'chat',
      rawModelId: modelId,
      modelRef: `onelink:${modelId}`,
      displayLabel: model.displayLabel,
      updatedBy: null,
      updatedAt: null,
    };
    const requests = mockRequests();
    const unrouted = {
      ...model,
      rawModelId: 'fixture/unrouted',
      chatRoute: null,
      chatRouteMeta: null,
    };
    requests.reads.full = () => catalog([described, unrouted], [current]);
    const view = await mountPage();
    const headers = allElements(catalogTable(view()))
      .filter((node) => node.type === 'th')
      .map((node) => textContent(node.props.children));
    expect(headers).toEqual(['模型', '路由与能力', '可见性', '操作']);
    const cells = allElements(row(view(), modelId)).filter((node) => node.type === 'td');
    expect(cells).toHaveLength(4);
    const [identity, routeStatus, visibility, actions] = cells;
    const identityHtml = renderToStaticMarkup(identity);
    for (const text of [modelId, '对话', described.description, '平台默认 · 对话']) {
      expect(identityHtml).toContain(text);
    }
    expect(renderToStaticMarkup(routeStatus)).toContain('对话 · 8K');
    expect(labelled(visibility, `切换 ${modelId} 可见性`).props['aria-pressed']).toBe(true);
    expect(button(actions, '编辑')).toBeDefined();
    expect(menuItems(openMenu(actions, `更多操作 ${modelId}`))).toEqual(['删除模型']);
    fire(button(row(view(), unrouted.rawModelId), '配路由'), 'onClick');
    expect(component(view(), RouteEditorDrawer).model?.rawModelId).toBe(unrouted.rawModelId);
  });

  it('localizes the filters and keeps the counts and state selectors in sync', async () => {
    const requests = mockRequests();
    const summary = {
      configuredEnabled: 1,
      configuredDisabled: 1,
      pendingRoutes: 2,
      hiddenFromUsers: 1,
    };
    requests.reads.full = () => catalog([model], [], summary);
    requests.reads.filtered = () => catalog([model], [], summary);
    const view = await mountPage();
    const options = (label: string) =>
      allElements(labelled(filters(view()), label).props.children).map((node) => [
        node.props.value,
        textContent(node.props.children),
      ]);
    expect(options('模型分类')).toEqual([
      ['', '全部模态'],
      ['chat', '对话'],
      ['image', '图片'],
      ['video', '视频'],
      ['voice', '语音'],
      ['music', '音乐'],
    ]);
    selectFilter(view(), '模型分类', 'chat');
    setFilter(view, modelId);
    const counter = (label: string) =>
      element(
        filters(view()),
        (node) => node.type === 'button' && textContent(node.props.children).startsWith(label),
      );
    await vi.waitFor(() => expect(counter('已启用').props['aria-pressed']).toBe(false));
    fire(counter('已启用'), 'onClick');
    expect(labelled(filters(view()), '路由状态').props.value).toBe('enabled');
    await vi.waitFor(() => expect(counter('已启用').props['aria-pressed']).toBe(true));
    selectFilter(view(), '路由状态', 'pending');
    await vi.waitFor(() => expect(counter('待配路由').props['aria-pressed']).toBe(true));
    fire(counter('隐藏'), 'onClick');
    expect(labelled(filters(view()), '可见性').props.value).toBe('hidden');
    await vi.waitFor(() => expect(counter('隐藏').props['aria-pressed']).toBe(true));
    fire(counter('共'), 'onClick');
    expect(labelled(filters(view()), '路由状态').props.value).toBe('');
    expect(labelled(filters(view()), '可见性').props.value).toBe('');
    expect(labelled(filters(view()), '模型分类').props.value).toBe('chat');
    expect(labelled(filters(view()), '搜索模型').props.value).toBe(modelId);
    await vi.waitFor(() => expect(counter('共').props['aria-pressed']).toBe(true));
    expect(requests.catalogGets().at(-1)).toBe(
      '/api/v1/admin/models?q=fixture%2Fchat&category=chat',
    );
  });

  it('limits missing-context and batch tools to the applicable views', async () => {
    const missing = {
      ...model,
      rawModelId: 'fixture/missing-context',
      chatRoute: { ...model.chatRoute, capabilityMetadata: { maxOutputTokens: 500 } },
    };
    const image = {
      ...model,
      rawModelId: 'fixture/image-with-chat-route',
      category: 'image',
    } satisfies AdminModelItem;
    const requests = mockRequests();
    requests.reads.full = () => catalog([model, missing, image]);
    const view = await mountPage();
    const missingFilter = () =>
      element(
        filters(view()),
        (node) => node.type === 'button' && textContent(node.props.children).includes('缺上下文'),
      );
    const hasSelection = () =>
      allElements(rows(view())).some(
        (node) => node.props['aria-label'] === `选择 ${missing.rawModelId}`,
      );
    expect(hasSelection()).toBe(false);
    expect(renderToStaticMarkup(row(view(), missing.rawModelId))).toContain('缺上下文');
    fire(missingFilter(), 'onClick');
    expect(missingFilter().props['aria-pressed']).toBe(true);
    expect(rows(view())).toHaveLength(1);
    fire(labelled(row(view(), missing.rawModelId), `选择 ${missing.rawModelId}`), 'onChange', {
      target: { checked: true },
    });
    expect(button(catalogTable(view()), '批量设置上下文窗口 (1)').props.disabled).toBe(false);
    fire(button(filters(view()), '共 3'), 'onClick');
    expect(missingFilter().props['aria-pressed']).toBe(false);
    expect(hasSelection()).toBe(false);
    fire(missingFilter(), 'onClick');
    requests.reads.filtered = () => catalog([image]);
    selectFilter(view(), '模型分类', 'image');
    await vi.waitFor(() => {
      expect(rows(view())).toHaveLength(1);
      expect(renderToStaticMarkup(row(view(), image.rawModelId))).toContain('未配置图片路由');
    });
    expect(hasSelection()).toBe(false);
    expect(
      allElements(filters(view())).some(
        (node) => node.type === 'button' && textContent(node.props.children).includes('缺上下文'),
      ),
    ).toBe(false);
    const pendingChat = pendingResponse();
    requests.reads.filtered = () => pendingChat.promise;
    selectFilter(view(), '模型分类', 'chat');
    const assertImageUnavailable = () => {
      expect(
        allElements(filters(view())).some((node) => node.props['aria-label'] === '目录统计'),
      ).toBe(false);
      const table = catalogTable(view());
      expect(labelled(table, '全选当前对话路由').props.disabled).toBe(true);
      expect(
        labelled(row(view(), image.rawModelId), `选择 ${image.rawModelId}`).props.disabled,
      ).toBe(true);
      expect(button(table, '批量设置上下文窗口 (0)').props.disabled).toBe(true);
    };
    assertImageUnavailable();
    pendingChat.resolve(readFailed());
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain('请求失败 (HTTP 503)'));
    assertImageUnavailable();

    requests.reads.filtered = () => catalog([model, missing]);
    fire(button(filters(view()), '刷新'), 'onClick');
    await vi.waitFor(() => {
      expect(hasSelection()).toBe(true);
      expect(button(filters(view()), '共 2').props['aria-pressed']).toBe(true);
      expect(missingFilter().props['aria-pressed']).toBe(false);
      expect(labelled(catalogTable(view()), '全选当前对话路由').props.disabled).toBe(false);
    });
    expect(button(catalogTable(view()), '批量设置上下文窗口 (0)').props.disabled).toBe(true);
  });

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
      fire(button(view(), 'OneLink 导入'), 'onClick');
      const modal = componentView(view, OneLinkImportModal);
      const importDialog = () => dialog(modal(), 'model-import-title');
      const picker = () =>
        labelled(
          renderChild(importDialog(), 'CandidatePicker'),
          `${candidate.rawModelId} 模型分类`,
        );
      await vi.waitFor(() => expect(picker().props.value).toBe(candidate.suggestedCategory));
      if (selection !== undefined) {
        fire(picker(), 'onChange', { target: { value: selection } });
        expect(picker().props.value).toBe(selection);
      }
      fire(button(importDialog(), '导入所选 (1)'), 'onClick');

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
      imageRoute: {
        driver: imageMeta.driver,
        paramSpec: {
          requiresAsync: true,
          allowedSizes: ['1024x1024', '1536x1024'],
          allowedAspectRatios: ['1:1', '3:2'],
        },
      },
      imageRouteMeta: { ...imageMeta, runtimeAvailable: false },
    } satisfies AdminModelItem;
    const compatible = {
      ...waiting,
      rawModelId: 'fixture/image-compatible',
      imageRouteMeta: imageMeta,
    };
    requests.reads.full = () => catalog([model, waiting, compatible]);
    const view = await mountPage();
    const waitingRow = row(view(), waiting.rawModelId);
    const rowHtml = renderToStaticMarkup(waitingRow);
    expect(rowHtml).toContain('图片路由运行未就绪');
    expect(rowHtml).toMatch(/title="[^"]*尺寸 1024x1024\/1536x1024[^"]*比例 1:1\/3:2/);
    expect(menuItems(openMenu(waitingRow, `更多操作 ${waiting.rawModelId}`))).toEqual(['删除模型']);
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
    requests.reads.probe = () => json({ ...probeStatus, lastProbeCount: 17 });
    const view = await mountPage();
    fire(button(view(), 'OneLink 导入'), 'onClick');
    const modal = componentView(view, OneLinkImportModal);
    const importDialog = () => dialog(modal(), 'model-import-title');
    const controls = probeControls(importDialog);
    await vi.waitFor(() => {
      expect(renderToStaticMarkup(importDialog())).toContain('导入的模型默认隐藏');
      expect(button(importDialog(), '导入所选 (1)').props.disabled).toBe(false);
      expect(button(controls(), '使用新 API Key 探测').props['aria-expanded']).toBe(false);
      expect(button(controls(), '用已存 Key 刷新探测').props.disabled).toBe(false);
      const summary = textContent(element(controls(), (node) => node.type === 'p').props.children);
      expect(summary).toContain(new Date(timestamp).toLocaleString('zh-CN'));
      expect(summary).toContain('17 个');
    });

    const submit = () => fire(button(importDialog(), '导入所选 (1)'), 'onClick');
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
    fire(button(view(), '+ 新建模型'), 'onClick');
    const modal = componentView(view, CreateModelModal);
    const createDialog = () => dialog(modal(), 'model-create-title');
    expect(element(createDialog(), (node) => node.props.type === 'checkbox').props.checked).toBe(
      true,
    );
    fire(
      element(createDialog(), (node) => node.type === 'input' && node.props.required === true),
      'onChange',
      {
        target: { value: createdId },
      },
    );
    const submit = () => submitForm(createDialog());
    submit();
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(createDialog())).toMatch(
        /role="alert"[^>]*>该模型 ID 已存在于平台模型主表中/,
      ),
    );

    acceptCreate = true;
    const { promise: pendingFull, resolve: finishFull } = pendingResponse();
    const { promise: pendingFiltered, resolve: finishFiltered } = pendingResponse();
    requests.reads.full = () => pendingFull;
    requests.reads.filtered = () => pendingFiltered;
    submit();
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(view())).toContain(`已新建平台模型 ${createdId}（默认隐藏）`),
    );
    expect(allElements(view()).some((node) => node.type === RouteEditorDrawer)).toBe(false);

    const created = {
      ...model,
      rawModelId: createdId,
      displayLabel: '目录确认的模型',
      vendorLabel: null,
      category: 'image',
      chatRoute: null,
      chatRouteMeta: null,
      policy: { ...model.policy, userVisible: false },
    } satisfies AdminModelItem;
    finishFull(catalog([model, created]));
    await vi.waitFor(() => expect(component(view(), RouteEditorDrawer).model).toEqual(created));
    expect(rows(view()).some((item) => textContent(item.props.children).includes(createdId))).toBe(
      false,
    );
    finishFiltered(readFailed());
    await vi.waitFor(() => {
      const drawer = component(view(), RouteEditorDrawer);
      expect(renderToStaticMarkup(drawer.catalogRefreshAlert)).toContain(refreshWarning);
    });
    const html = renderToStaticMarkup(view());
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

  it('keeps the drawer closed when creation opts out of opening it', async () => {
    const createdId = 'fixture/manual-without-drawer';
    const requests = mockRequests({
      'POST /models': () => json({ model: { rawModelId: createdId } }, 201),
    });
    const view = await mountPage();
    fire(button(view(), '+ 新建模型'), 'onClick');
    const modal = componentView(view, CreateModelModal);
    const create = () => dialog(modal(), 'model-create-title');
    fire(
      element(create(), (node) => node.type === 'input' && node.props.required === true),
      'onChange',
      {
        target: { value: createdId },
      },
    );
    fire(
      element(create(), (node) => node.props.type === 'checkbox'),
      'onChange',
      { target: { checked: false } },
    );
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
    submitForm(create());
    await vi.waitFor(() => expect(row(view(), createdId)).toBeDefined());
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(view())).toContain(`已新建平台模型 ${createdId}`),
    );
    expect(allElements(view()).some((node) => node.type === RouteEditorDrawer)).toBe(false);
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

      const drawer = componentView(view, RouteEditorDrawer);
      fire(button(row(view(), modelId), '编辑'), 'onClick');
      component(view(), RouteEditorDrawer).onClose();
      fire(button(row(view(), modelId), '编辑'), 'onClick');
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

  it('shows the last probe failure and ends loading if the candidate cache fails', async () => {
    const reason = '上游返回测试错误';
    const requests = mockRequests();
    requests.reads.probe = () =>
      json({
        ...probeStatus,
        lastProbeStatus: 'failed',
        lastProbeCount: null,
        lastProbeError: reason,
      });
    requests.reads.candidates = readFailedWithoutMessage;
    const view = await mountPage();
    fire(button(view(), 'OneLink 导入'), 'onClick');
    const modal = componentView(view, OneLinkImportModal);
    const importDialog = () => dialog(modal(), 'model-import-title');
    const controls = probeControls(importDialog);
    await vi.waitFor(() => {
      const summary = textContent(element(controls(), (node) => node.type === 'p').props.children);
      expect(summary).toContain(new Date(timestamp).toLocaleString('zh-CN'));
      expect(summary).toContain(reason);
      const alert = element(importDialog(), (node) => node.props.role === 'alert');
      expect(textContent(alert.props.children)).toContain('读取探测缓存失败');
      expect(renderToStaticMarkup(importDialog())).not.toContain('正在加载候选模型');
    });
    expect(requests.writes()).toEqual([]);
  });

  it('offers the new Key immediately on a cold start and probes with the selected save option', async () => {
    const requests = mockRequests({
      'POST /onelink/discover': () => discovered([candidate], true),
    });
    requests.reads.probe = () => json({ ...probeStatus, hasSavedKey: false, lastProbeCount: 0 });
    requests.reads.candidates = () => json({ candidates: [] });
    const view = await mountPage();
    fire(button(view(), 'OneLink 导入'), 'onClick');
    const modal = componentView(view, OneLinkImportModal);
    const importDialog = () => dialog(modal(), 'model-import-title');
    const controls = probeControls(importDialog);
    expect(button(controls(), '使用新 API Key 探测').props['aria-expanded']).toBe(true);
    expect(button(controls(), '探测模型').props.disabled).toBe(true);
    fire(labelled(controls(), 'OneLink API Key'), 'onChange', {
      target: { value: ' fixture-probe-key ' },
    });
    fire(
      element(controls(), (node) => node.props.type === 'checkbox'),
      'onChange',
      {
        target: { checked: true },
      },
    );
    submitForm(controls());
    await vi.waitFor(() => {
      const picker = renderChild(importDialog(), 'CandidatePicker');
      expect(labelled(picker, `选择 ${candidate.rawModelId}`).props.checked).toBe(true);
      expect(button(importDialog(), '导入所选 (1)').props.disabled).toBe(false);
    });
    expect(requests.writes()).toEqual([
      {
        path: '/api/v1/admin/onelink/discover',
        method: 'POST',
        body: { apiKey: 'fixture-probe-key', saveKey: true },
      },
    ]);
  });

  it('uses successful probe candidates before the follow-up reads finish and ignores stale cached candidates', async () => {
    const requests = mockRequests({
      'POST /onelink/discover': () => discovered([candidate]),
    });
    const view = await mountPage();
    const { promise: pendingCandidates, resolve: finishCandidates } = pendingResponse();
    requests.reads.candidates = () => pendingCandidates;
    const { promise: pendingCatalog, resolve: finishCatalog } = pendingResponse();
    requests.reads.full = () => pendingCatalog;
    fire(button(view(), 'OneLink 导入'), 'onClick');
    const modal = componentView(view, OneLinkImportModal);
    const importDialog = () => dialog(modal(), 'model-import-title');
    const controls = probeControls(importDialog);
    const refreshProbe = () => button(controls(), '用已存 Key 刷新探测');
    const selectedCandidate = () =>
      labelled(renderChild(importDialog(), 'CandidatePicker'), `选择 ${candidate.rawModelId}`);
    await vi.waitFor(() => expect(refreshProbe().props.disabled).toBe(false));
    expect(button(controls(), '使用新 API Key 探测').props['aria-expanded']).toBe(true);
    fire(refreshProbe(), 'onClick');
    await vi.waitFor(() =>
      expect(button(importDialog(), '导入所选 (1)').props.disabled).toBe(false),
    );
    fire(selectedCandidate(), 'onChange', { target: { checked: false } });

    const stale = { ...candidate, rawModelId: 'fixture/stale-candidate' };
    const cached = json({ candidates: [stale] });
    const readCached = vi.spyOn(cached, 'json');
    finishCandidates(cached);
    finishCatalog(catalog());
    await vi.waitFor(() => expect(readCached).toHaveBeenCalledOnce());
    await readCached.mock.results[0]?.value;
    expect(selectedCandidate().props.checked).toBe(false);
    expect(button(importDialog(), '导入所选 (0)').props.disabled).toBe(true);
    expect(renderToStaticMarkup(importDialog())).not.toContain(stale.rawModelId);
    expect(requests.writes()).toEqual([
      { path: '/api/v1/admin/onelink/discover', method: 'POST', body: {} },
    ]);
  });

  it('keeps the template write receipt in the drawer when refreshing its template list fails', async () => {
    const requests = mockRequests({
      'POST /templates': () => json({ template: { id: 'fixture-template' } }, 201),
    });
    const view = await mountPage();
    fire(button(row(view(), modelId), '编辑'), 'onClick');
    const drawer = componentView(view, RouteEditorDrawer);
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
    fire(button(filters(view()), '刷新'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).not.toContain('animate-spin'));
    expect(requests.templateGets()).toBe(3);
    expect(requests.writes()).toEqual([
      expect.objectContaining({ path: '/api/v1/admin/templates', method: 'POST' }),
    ]);
  });

  it('publishes a chat output budget of 393216 through the catalog drawer', async () => {
    const currentRoute = { ...model.chatRoute, capabilityMetadata: { inputModalities: ['text'] } };
    const updatedRoute = {
      ...currentRoute,
      capabilityMetadata: { ...currentRoute.capabilityMetadata, maxOutputTokens: 393216 },
    };
    let chatRoute = currentRoute;
    const requests = mockRequests({
      'POST /routes': () => {
        chatRoute = updatedRoute;
        return published();
      },
    });
    requests.reads.full = () => catalog([{ ...model, chatRoute }]);
    const view = await mountPage();
    fire(button(row(view(), modelId), '编辑'), 'onClick');
    const drawer = componentView(view, RouteEditorDrawer);
    const budget = () =>
      element(
        drawer(),
        (node) => node.type === 'input' && node.props.id === 'route-chat-max-output-tokens',
      );
    expect(budget().props.value).toBe('');
    expect(budget().props.max).toBeUndefined();
    fire(budget(), 'onChange', { target: { value: '393216' } });
    expect(textContent(drawer())).not.toContain('填写时请以模型实际规格为准');
    fire(button(drawer(), '预览差异并发布路由'), 'onClick');
    expect(requests.writes()).toEqual([]);
    fire(button(drawer(), '确认发布并写入版本历史'), 'onClick');
    await vi.waitFor(() => {
      expect(allElements(view()).some((node) => node.type === RouteEditorDrawer)).toBe(false);
      expect(renderToStaticMarkup(row(view(), modelId))).toContain('maxTokens=393216');
    });
    expect(requests.writes()).toEqual([
      { path: '/api/v1/admin/routes', method: 'POST', body: { route: updatedRoute } },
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
    const toggle = () => labelled(row(view(), modelId), `切换 ${modelId} 可见性`);
    await vi.waitFor(() => expect(toggle().props['aria-pressed']).toBe(false));
    fire(toggle(), 'onClick');
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(view())).toContain('请先发布并启用该型号的路由，再上架'),
    );
    expect(toggle().props['aria-pressed']).toBe(false);
    expect(requests.catalogGets()).toHaveLength(2);
    expect(requests.writes()).toEqual([
      {
        path: '/api/v1/admin/models',
        method: 'PATCH',
        body: { rawModelId: modelId, userVisible: true },
      },
    ]);
  });

  it('uses the confirmed visibility for a second click while the catalog refresh is pending', async () => {
    const hidden = { ...model, policy: { ...model.policy, userVisible: false } };
    const requests = mockRequests({
      'PATCH /models': () => json({ model: { rawModelId: modelId } }),
    });
    requests.reads.full = () => catalog([hidden]);
    const view = await mountPage();
    const toggle = () => labelled(row(view(), modelId), `切换 ${modelId} 可见性`);
    expect(toggle().props['aria-pressed']).toBe(false);

    const firstRead = pendingResponse();
    requests.reads.full = () => firstRead.promise;
    fire(toggle(), 'onClick');
    await vi.waitFor(() => {
      expect(toggle().props).toMatchObject({ 'aria-pressed': true, disabled: false });
      expect(requests.catalogGets()).toHaveLength(2);
    });
    expect(renderToStaticMarkup(defaultSelect(view, '对话'))).toContain(modelId);

    const secondRead = pendingResponse();
    requests.reads.full = () => secondRead.promise;
    fire(toggle(), 'onClick');
    await vi.waitFor(() => {
      expect(toggle().props).toMatchObject({ 'aria-pressed': false, disabled: false });
      expect(requests.catalogGets()).toHaveLength(3);
    });
    firstRead.resolve(catalog([model]));
    secondRead.resolve(readFailed());
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(refreshWarning));
    expect(toggle().props['aria-pressed']).toBe(false);
    expect(requests.writes()).toEqual(
      [true, false].map((userVisible) => ({
        path: '/api/v1/admin/models',
        method: 'PATCH',
        body: { rawModelId: modelId, userVisible },
      })),
    );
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

    fire(
      button(openMenu(row(view(), modelId), `更多操作 ${modelId}`), '设为默认 · 对话'),
      'onClick',
    );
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

    requests.reads.full = readFailedWithoutMessage;
    fire(button(filters(view()), '刷新'), 'onClick');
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
    fire(button(filters(view()), '刷新'), 'onClick');
    expect(requests.catalogGets()).toHaveLength(3);
    expect(optionValues()).toEqual(['', modelId]);
    expect(select().props).toMatchObject({ disabled: false, value: modelId });
    expect(renderToStaticMarkup(view())).toContain('完整候选加载失败');
    expect(requests.writes()).toEqual([]);

    const batchDialog = openBatchRoutes(view);
    expect(element(batchDialog(), (node) => node.props.role === 'status').props.children).toContain(
      '正在加载完整目录，暂无法导出。',
    );
    expect(labelled(batchDialog(), '批量模型路由 JSON').props.value).toBe('');
    fire(button(batchDialog(), '关闭'), 'onClick');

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

  it('reports a stale music category conflict from the row menu and keeps the confirmed default', async () => {
    const music = {
      ...model,
      category: 'music',
      policy: { ...model.policy, userVisible: false },
    } satisfies AdminModelItem;
    const current: AdminPlatformDefaultItem = {
      usage: 'music',
      rawModelId: 'fixture/current-music',
      modelRef: 'onelink:fixture/current-music',
      displayLabel: '已保存的音乐模型',
      updatedBy: null,
      updatedAt: null,
    };
    const requests = mockRequests({
      'PUT /models/defaults': () => json({ error: { code: 'MODEL_USAGE_UNSUPPORTED' } }, 409),
    });
    requests.reads.full = () => catalog([music], [current]);
    const view = await mountPage();
    const musicRow = row(view(), music.rawModelId);
    expect(renderToStaticMarkup(musicRow)).toContain('音乐生成未接入');
    const menu = openMenu(musicRow, `更多操作 ${music.rawModelId}`);
    expect(menuItems(menu)).toEqual(['设为默认 · 音乐', '删除模型']);
    fire(button(menu, '设为默认 · 音乐'), 'onClick');
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(view())).toContain('请选择分类为「音乐」的目录模型'),
    );
    expect(defaultSelect(view, '音乐').props).toMatchObject({
      disabled: false,
      value: current.rawModelId,
      title: `${current.displayLabel} (${current.rawModelId})`,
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
      fire(button(row(view(), modelId), '编辑'), 'onClick');
      const drawer = componentView(view, RouteEditorDrawer);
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
    fire(button(openMenu(row(view(), modelId), `更多操作 ${modelId}`), '删除模型'), 'onClick');
    const deleteModal = componentView(view, DeleteModelDialog);
    const deleteDialog = () => dialog(deleteModal(), 'model-delete-title');
    const ignore = () => element(deleteDialog(), (node) => node.props.type === 'checkbox');
    expect(ignore().props.checked).toBe(true);
    fire(ignore(), 'onChange', { target: { checked: false } });
    fire(button(deleteDialog(), '确认删除'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(refreshWarning));
    expect(renderToStaticMarkup(view())).toContain('同步删除 1 条路由');
    expect(rows(view()).some((item) => textContent(item.props.children).includes(modelId))).toBe(
      false,
    );
    expect(requests.writes()).toEqual([
      {
        path: '/api/v1/admin/models',
        method: 'DELETE',
        body: {
          rawModelId: modelId,
          ignoreFutureImports: false,
          summary: `Web 后台删除模型 ${modelId}`,
        },
      },
    ]);
  });

  it('refreshes the catalog after bulk JSON publishing without repeating the publish', async () => {
    const requests = mockRequests({ 'POST /routes': published });
    const view = await mountPage();
    const batchDialog = openBatchRoutes(view);
    requests.reads.full = readFailedWithoutMessage;
    fire(button(batchDialog(), '校验并批量发布'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(refreshWarning));
    expect(renderToStaticMarkup(view())).toContain(
      '批量发布完成：新增 0 条，更新 1 条，未变化 0 条',
    );
    const reopened = openBatchRoutes(view);
    expect(
      textContent(element(reopened(), (node) => node.props.role === 'alert').props.children),
    ).toContain('完整目录加载失败');
    expect(labelled(reopened(), '批量模型路由 JSON').props.value).toBe('');
    expect(button(reopened(), '校验并批量发布').props.disabled).toBe(true);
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
    selectFilter(view(), '模型分类', 'chat');
    const select = () => labelled(row(view(), modelId), `选择 ${modelId}`);
    await vi.waitFor(() => expect(select().props.disabled).toBe(false));
    fire(select(), 'onChange', { target: { checked: true } });
    fire(button(catalogTable(view()), '批量设置上下文窗口 (1)'), 'onClick');
    const batch = componentView(view, BatchChatContextModal);
    fire(
      element(batch(), (node) => node.type === 'input' && node.props.type === 'number'),
      'onChange',
      {
        target: { value: '16000' },
      },
    );
    requests.reads.filtered = readFailed;
    submitForm(batch());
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

  it('clears only the window and submits the optional audit fields after an in-place route error', async () => {
    let acceptPublish = false;
    const requests = mockRequests({
      'POST /routes': () =>
        acceptPublish ? published() : json({ error: { code: 'ROUTE_INVALID' } }, 400),
    });
    const view = await mountPage();
    selectFilter(view(), '模型分类', 'chat');
    const select = () => labelled(row(view(), modelId), `选择 ${modelId}`);
    await vi.waitFor(() => expect(select().props.disabled).toBe(false));
    fire(select(), 'onChange', { target: { checked: true } });
    fire(button(catalogTable(view()), '批量设置上下文窗口 (1)'), 'onClick');
    const batch = componentView(view, BatchChatContextModal);
    const batchDialog = () => dialog(batch(), 'batch-chat-context-title');
    fire(button(batchDialog(), '清空为未设置'), 'onClick');
    const fields = () => renderChild(batchDialog(), 'ContextAuditFields');
    expect(element(fields(), (node) => node.type === 'details').props.open).toBeUndefined();
    const sourceKind = () => element(fields(), (node) => node.type === 'select');
    expect(allElements(sourceKind().props.children).map((node) => node.props.value)).toEqual([
      'protocol-reference',
      'runtime-observation',
    ]);
    fire(sourceKind(), 'onChange', { target: { value: 'runtime-observation' } });
    for (const [placeholder, value] of [
      ['留空沿用原依据', '实测记录'],
      ['留空沿用原版本', 'fixture-v2'],
      ['留空自动生成摘要', '清理旧窗口'],
    ]) {
      fire(
        element(fields(), (node) => node.props.placeholder === placeholder),
        'onChange',
        {
          target: { value },
        },
      );
    }
    submitForm(batchDialog());
    await vi.waitFor(() =>
      expect(
        textContent(element(batchDialog(), (node) => node.props.role === 'alert').props.children),
      ).toContain('协议路由参数校验未通过'),
    );
    expect(requests.catalogGets()).toHaveLength(2);

    acceptPublish = true;
    submitForm(batchDialog());
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain('已清空上下文窗口'));
    const write = {
      path: '/api/v1/admin/routes',
      method: 'POST',
      body: {
        routes: [
          {
            ...model.chatRoute,
            capabilityMetadata: { maxOutputTokens: 500 },
            sourceKind: 'runtime-observation',
            source: '实测记录',
            sourceVersion: 'fixture-v2',
          },
        ],
        summary: '清理旧窗口',
      },
    };
    expect(requests.writes()).toEqual([write, write]);
  });
});
