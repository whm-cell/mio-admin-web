import { HookFrame, button, component, element, fire } from './componentHarness';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminApi } from '../src/api';
import { ModelCatalogPage } from '../src/components/ModelCatalogPage';
import { CatalogMenu } from '../src/components/PlatformDefaultsCard';
import { BatchRoutesJsonModal } from '../src/components/BatchRoutesJsonModal';
import type { AdminModelItem, AudioRouteView, Category } from '../src/types';

type Catalog = Awaited<ReturnType<typeof adminApi.listModels>>;

const timestamp = '2026-12-05T00:00:00Z';

function model(
  rawModelId: string,
  category: Category,
  routes: Partial<AdminModelItem> = {},
): AdminModelItem {
  return {
    rawModelId,
    displayLabel: null,
    vendorLabel: null,
    category,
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
      userVisible: false,
      displayLabel: null,
      callNotes: null,
      updatedBy: null,
      updatedAt: null,
    },
    chatRoute: null,
    imageRoute: null,
    videoRoute: null,
    audioRoutes: [],
    chatRouteMeta: null,
    imageRouteMeta: null,
    videoRouteMeta: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...routes,
  };
}

const routeMeta = {
  enabled: true,
  declarationVersion: 1,
  driver: 'fixture-driver',
  vendor: 'fixture-vendor',
  updatedAt: timestamp,
};

const chat = model('fixture/visible-chat', 'chat', {
  chatRoute: { rawModelId: 'fixture/visible-chat', operation: 'chat', driver: routeMeta.driver },
  chatRouteMeta: routeMeta,
});

const image = model('fixture/filtered-image', 'image', {
  imageRoute: { rawModelId: 'fixture/filtered-image', operation: 'image.generate' },
  imageRouteMeta: routeMeta,
});

const video = model('fixture/filtered-video', 'video', {
  videoRoute: { rawModelId: 'fixture/filtered-video', operation: 'video.generate' },
  videoRouteMeta: { ...routeMeta, runtimeAvailable: true },
});

const audioRoutes: AudioRouteView[] = (
  [
    { operation: 'audio.voices.list', driver: 'fixture-voices', submitPath: '/fixture/voices' },
    { operation: 'audio.tts', driver: 'fixture-tts', submitPath: '/fixture/tts' },
    { operation: 'audio.clone', driver: 'fixture-clone', submitPath: '/fixture/clone' },
  ] as const
).map((data, index) => ({
  operation: data.operation,
  route: { ...data, rawModelId: 'fixture/filtered-voice' },
  enabled: index !== 2,
  declarationVersion: index + 1,
  verifiedUserCount: index + 1,
  updatedAt: timestamp,
}));

const voice = model('fixture/filtered-voice', 'voice', { userDiscoveredCount: 7, audioRoutes });
const music = model('fixture/music', 'music');

function catalog(items: AdminModelItem[]): Catalog {
  return {
    items,
    summary: {
      totalModels: items.length,
      benchmarkModels: 0,
      configuredEnabled: 0,
      configuredDisabled: 0,
      pendingRoutes: 0,
      hiddenFromUsers: 0,
    },
    platformDefaults: [],
  };
}

function deferredCatalog() {
  let resolve!: (value: Catalog) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Catalog>((accept, refuse) => {
    resolve = accept;
    reject = refuse;
  });
  return { promise, resolve, reject };
}

function mountCatalog() {
  vi.spyOn(adminApi, 'getProbeStatus').mockResolvedValue({
    hasSavedKey: false,
    maskedHint: null,
    keyVersion: null,
    lastProbedAt: null,
    lastProbeStatus: null,
    lastProbeCount: null,
    lastProbeError: null,
    updatedBy: null,
    updatedAt: null,
  });
  vi.spyOn(adminApi, 'listTemplates').mockResolvedValue({
    items: [],
    categories: ['chat', 'image', 'video', 'voice', 'music'],
    drivers: { chat: [], image: [], video: [], audio: [] },
  });
  const frame = new HookFrame();
  const view = () => frame.render(ModelCatalogPage);
  view();
  return view;
}

function renderChild(
  tree: ReactNode,
  name: string,
  match?: (props: ReturnType<typeof element>['props']) => boolean,
) {
  const child = element(
    tree,
    (node) =>
      typeof node.type === 'function' && node.type.name === name && (!match || match(node.props)),
  );
  return (child.type as (props: typeof child.props) => ReactNode)(child.props);
}

function setFilter(view: () => ReactNode) {
  const search = element(
    renderChild(view(), 'CatalogFilters'),
    (node) => node.props['aria-label'] === '搜索模型',
  );
  fire(search, 'onChange', { target: { value: chat.rawModelId } });
  view();
}

function openBatchRoutes(view: () => ReactNode) {
  const menuFrame = new HookFrame();
  const menu = () =>
    menuFrame.render(() => {
      const node = element(
        view(),
        (candidate) => candidate.type === CatalogMenu && candidate.props.label === '更多目录操作',
      );
      return CatalogMenu(node.props as unknown as Parameters<typeof CatalogMenu>[0]);
    });
  fire(
    element(menu(), (node) => node.props['aria-label'] === '更多目录操作'),
    'onClick',
  );
  fire(button(menu(), '批量导入/导出路由 JSON'), 'onClick');
  const frame = new HookFrame();
  return () => frame.render(() => BatchRoutesJsonModal(component(view(), BatchRoutesJsonModal)));
}

function batchEditor(tree: ReactNode) {
  return element(tree, (node) => node.props['aria-label'] === '批量模型路由 JSON');
}

function exportText(tree: ReactNode): string {
  return String(batchEditor(tree).props.value);
}

function row(tree: ReactNode, rawModelId: string) {
  return renderChild(
    renderChild(tree, 'CatalogTable'),
    'CatalogRow',
    (props) => (props.item as AdminModelItem).rawModelId === rawModelId,
  );
}

describe('catalog route display and export', () => {
  afterEach(() => vi.restoreAllMocks());

  it('renders the three voice operations, their verified counts and the music availability', async () => {
    vi.spyOn(adminApi, 'listModels').mockResolvedValue(catalog([voice, music]));
    const view = mountCatalog();

    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(voice.rawModelId));
    const voiceRow = row(view(), voice.rawModelId);
    const html = renderToStaticMarkup(voiceRow);
    expect(html).toContain(
      'title="音色查询 v1 · 已启用 · fixture-voices · /fixture/voices · 1 账号实测"',
    );
    expect(html).toContain(
      'title="配音 TTS v2 · 已启用 · fixture-tts · /fixture/tts · 2 账号实测"',
    );
    expect(html).toContain(
      'title="声音复刻 v3 · 已停用 · fixture-clone · /fixture/clone · 3 账号实测"',
    );
    expect(html).toContain('声音复刻 · 路由已停用');
    expect(html).toContain('7 发现 · 6 实测');
    expect(button(voiceRow, '编辑').props.className).toContain('bg-white');
    expect(renderToStaticMarkup(row(view(), music.rawModelId))).toContain('音乐生成未接入');
  });

  it('exports the complete catalog while the table only shows the search result', async () => {
    const full = catalog([chat, image, video, voice, music]);
    const filtered = catalog([chat]);
    vi.spyOn(adminApi, 'listModels').mockImplementation(async (query) =>
      query?.q ? filtered : full,
    );
    const view = mountCatalog();

    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(video.rawModelId));
    setFilter(view);
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).not.toContain(video.rawModelId));
    const batch = openBatchRoutes(view);
    expect(JSON.parse(exportText(batch()))).toEqual([
      chat.chatRoute,
      image.imageRoute,
      video.videoRoute,
      ...audioRoutes.map(({ route }) => route),
    ]);
  });

  it('shows an empty import editor if the full read is pending or fails while filtered rows are ready', async () => {
    const full = deferredCatalog();
    vi.spyOn(adminApi, 'listModels').mockImplementation((query) =>
      query?.q ? Promise.resolve(catalog([chat])) : full.promise,
    );
    const view = mountCatalog();
    setFilter(view);
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(chat.rawModelId));

    const batch = openBatchRoutes(view);
    expect(exportText(batch())).toBe('');
    expect(renderToStaticMarkup(batch())).toContain('正在加载完整目录，暂无法导出');

    full.reject(new Error('目录暂时不可用'));
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(batch())).toContain(
        '完整目录加载失败（目录暂时不可用），暂无法导出。请刷新目录后重试。',
      ),
    );
    expect(exportText(batch())).toBe('');
    const draft = JSON.stringify([chat.chatRoute]);
    fire(batchEditor(batch()), 'onChange', { target: { value: draft } });
    expect(exportText(batch())).toBe(draft);
    expect(button(batch(), '校验并批量发布').props.disabled).toBe(false);
  });

  it('withdraws an old export while refreshing and retains a manually edited draft', async () => {
    const refresh = deferredCatalog();
    vi.spyOn(adminApi, 'listModels')
      .mockResolvedValueOnce(catalog([chat]))
      .mockReturnValueOnce(refresh.promise);
    const view = mountCatalog();
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(chat.rawModelId));
    const batch = openBatchRoutes(view);
    expect(JSON.parse(exportText(batch()))).toEqual([chat.chatRoute]);

    fire(button(renderChild(view(), 'CatalogFilters'), '刷新'), 'onClick');
    expect(exportText(batch())).toBe('');
    expect(renderToStaticMarkup(batch())).toContain('正在加载完整目录，暂无法导出');

    const draft = JSON.stringify([{ rawModelId: 'fixture/manual', operation: 'audio.tts' }]);
    fire(batchEditor(batch()), 'onChange', { target: { value: draft } });
    refresh.resolve(catalog([video]));
    await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(video.rawModelId));
    expect(exportText(batch())).toBe(draft);

    fire(button(batch(), '关闭'), 'onClick');
    const reopened = openBatchRoutes(view);
    expect(JSON.parse(exportText(reopened()))).toEqual([video.videoRoute]);
  });
});
