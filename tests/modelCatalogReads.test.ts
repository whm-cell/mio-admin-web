import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminApi } from '../src/api';
import { createModelCatalogReader } from '../src/components/modelCatalogReads';

type Catalog = Awaited<ReturnType<typeof adminApi.listModels>>;

function catalog(rawModelId: string, totalModels: number): Catalog {
  return {
    summary: {
      totalModels,
      benchmarkModels: 0,
      configuredEnabled: 0,
      configuredDisabled: 0,
      pendingRoutes: 0,
      hiddenFromUsers: 0,
    },
    items: [],
    platformDefaults: [
      {
        usage: 'image',
        rawModelId,
        modelRef: null,
        displayLabel: null,
        updatedBy: null,
        updatedAt: null,
      },
    ],
  };
}

function imageModel(rawModelId: string): Catalog['items'][number] {
  return {
    rawModelId,
    displayLabel: null,
    vendorLabel: null,
    category: 'image',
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
    chatRoute: null,
    imageRoute: { driver: 'fixture-image-driver' },
    videoRoute: null,
    audioRoutes: [],
    chatRouteMeta: null,
    imageRouteMeta: {
      enabled: true,
      declarationVersion: 1,
      driver: 'fixture-image-driver',
      vendor: 'fixture-vendor',
      updatedAt: '2026-12-04T00:00:00.000Z',
    },
    videoRouteMeta: null,
    createdAt: '2026-12-04T00:00:00.000Z',
    updatedAt: '2026-12-04T00:00:00.000Z',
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

function setupReader() {
  const onFullItems = vi.fn();
  const onFullError = vi.fn();
  const onFullPending = vi.fn();
  const onDefaults = vi.fn();
  const reader = createModelCatalogReader({ onFullItems, onFullError, onFullPending, onDefaults });
  return { reader, onFullItems, onFullError, onFullPending, onDefaults };
}

describe('model catalog reads', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shares the in-flight first read and requests current catalog rows when filters are reset', async () => {
    const initial = deferredCatalog();
    const filtered = catalog('sample-new-default', 2);
    const refreshed = catalog('sample-new-default', 3);
    const listModels = vi
      .spyOn(adminApi, 'listModels')
      .mockReturnValueOnce(initial.promise)
      .mockResolvedValueOnce(filtered)
      .mockResolvedValueOnce(refreshed);
    const { reader, onFullItems, onDefaults } = setupReader();

    const first = reader.read({}, false);
    reader.invalidate();
    const coalesced = reader.read({}, false);
    expect(coalesced.catalog).toBe(first.catalog);
    expect(coalesced.fullCatalog).toBe(coalesced.catalog);
    initial.resolve(catalog('sample-old-default', 1));
    await first.catalog;

    await expect(reader.read({ q: 'sample-new-model' }, false).catalog).resolves.toBe(filtered);
    expect(onDefaults).toHaveBeenLastCalledWith(filtered.platformDefaults);
    expect(onFullItems).toHaveBeenCalledTimes(1);

    await expect(reader.read({}, false).catalog).resolves.toBe(refreshed);
    expect(onFullItems).toHaveBeenCalledTimes(2);
    expect(listModels.mock.calls).toEqual([[], [{ q: 'sample-new-model' }], []]);
  });

  it('starts a fresh full read when a filter is cleared while the initial full snapshot is pending', async () => {
    const initial = deferredCatalog();
    const refreshed = deferredCatalog();
    const originalModel = imageModel('sample-old-model');
    const newModel = imageModel('sample-new-model');
    const staleFull = { ...catalog(originalModel.rawModelId, 1), items: [originalModel] };
    const filtered = { ...catalog(newModel.rawModelId, 2), items: [newModel] };
    const freshFull = { ...filtered, items: [originalModel, newModel] };
    const listModels = vi
      .spyOn(adminApi, 'listModels')
      .mockReturnValueOnce(initial.promise)
      .mockResolvedValueOnce(filtered)
      .mockReturnValueOnce(refreshed.promise);
    const { reader, onFullItems, onFullPending, onDefaults } = setupReader();

    const first = reader.read({}, false);
    await expect(reader.read({ q: newModel.rawModelId }, false).catalog).resolves.toBe(filtered);
    expect(onFullPending.mock.calls).toEqual([[true]]);
    expect(onDefaults).toHaveBeenLastCalledWith(filtered.platformDefaults);

    const cleared = reader.read({}, false);
    expect(cleared.catalog).not.toBe(first.catalog);
    expect(listModels.mock.calls).toEqual([[], [{ q: newModel.rawModelId }], []]);
    refreshed.resolve(freshFull);
    await expect(cleared.catalog).resolves.toBe(freshFull);

    initial.resolve(staleFull);
    await first.catalog;
    expect(first.isCurrent()).toBe(false);
    expect(cleared.isCurrent()).toBe(true);
    expect(onFullItems.mock.calls).toEqual([[freshFull.items]]);
    expect(onFullPending.mock.calls).toEqual([[true], [true], [false]]);
    expect(onDefaults).toHaveBeenLastCalledWith(freshFull.platformDefaults);
  });

  it('keeps the filtered result when the first full candidate read fails and can refresh both', async () => {
    const initial = deferredCatalog();
    const filtered = catalog('sample-new-default', 2);
    const refreshed = catalog('sample-new-default', 3);
    const listModels = vi
      .spyOn(adminApi, 'listModels')
      .mockReturnValueOnce(initial.promise)
      .mockResolvedValueOnce(filtered)
      .mockResolvedValueOnce(refreshed)
      .mockResolvedValueOnce(filtered);
    const { reader, onFullItems, onFullError, onDefaults } = setupReader();

    const q = { category: 'image' };
    await expect(reader.read(q, false).catalog).resolves.toBe(filtered);
    initial.reject(new Error('读取完整目录失败'));
    await initial.promise.catch(() => undefined);
    expect(onDefaults).toHaveBeenLastCalledWith(filtered.platformDefaults);
    expect(onFullItems).not.toHaveBeenCalled();
    expect(onFullError).toHaveBeenLastCalledWith('读取完整目录失败');

    const refresh = reader.read(q, true);
    await expect(refresh.catalog).resolves.toBe(filtered);
    await expect(refresh.fullCatalog).resolves.toBe(refreshed);
    expect(onFullItems).toHaveBeenCalledWith(refreshed.items);
    expect(onFullError).toHaveBeenLastCalledWith(null);
    expect(listModels.mock.calls).toEqual([[], [q], [], [q]]);
  });

  it('does not replay the defaults from a late full read or a superseded filter response', async () => {
    const initial = deferredCatalog();
    const oldFilter = deferredCatalog();
    const filtered = catalog('sample-new-default', 3);
    vi.spyOn(adminApi, 'listModels')
      .mockReturnValueOnce(initial.promise)
      .mockReturnValueOnce(oldFilter.promise)
      .mockResolvedValueOnce(filtered);
    const { reader, onFullItems, onDefaults } = setupReader();

    const initialFilter = reader.read({ q: 'old' }, false);
    const currentFilter = reader.read({ q: 'current' }, false);
    await expect(currentFilter.catalog).resolves.toBe(filtered);

    const staleFull = catalog('sample-old-default', 2);
    initial.resolve(staleFull);
    oldFilter.resolve(catalog('sample-previous-default', 1));
    await initialFilter.catalog;
    expect(initialFilter.isCurrent()).toBe(false);
    expect(currentFilter.isCurrent()).toBe(true);
    expect(onDefaults).toHaveBeenCalledTimes(1);
    expect(onDefaults).toHaveBeenCalledWith(filtered.platformDefaults);
    expect(onFullItems).toHaveBeenCalledWith(staleFull.items);
  });
});
