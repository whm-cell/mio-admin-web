import { adminApi } from '../api';
import type { AdminModelItem, AdminPlatformDefaultItem } from '../types';

export type ModelCatalogFilters = NonNullable<Parameters<typeof adminApi.listModels>[0]>;
type CatalogRequest = ReturnType<typeof adminApi.listModels>;

interface CatalogReaderOptions {
  onFullItems: (items: AdminModelItem[]) => void;
  onFullError: (message: string | null) => void;
  onFullPending: (pending: boolean) => void;
  onDefaults: (defaults: AdminPlatformDefaultItem[] | null) => void;
}

export function createModelCatalogReader({
  onFullItems,
  onFullError,
  onFullPending,
  onDefaults,
}: CatalogReaderOptions) {
  let fullRequest: CatalogRequest | null = null;
  let requestedFullCatalog = false;
  let previousReadFiltered = false;
  let latestRead = 0;
  let latestDefaultsRead = 0;

  function read(filters: ModelCatalogFilters, refreshFullCatalog: boolean) {
    const readId = ++latestRead;
    const isCurrent = () => readId === latestRead;
    const filtered = Object.values(filters).some(Boolean);
    const filtersCleared = previousReadFiltered && !filtered;
    previousReadFiltered = filtered;

    if (
      refreshFullCatalog ||
      filtersCleared ||
      (!fullRequest && (!filtered || !requestedFullCatalog))
    ) {
      requestedFullCatalog = true;
      onFullPending(true);
      const request = adminApi.listModels();
      fullRequest = request;
      void request.then(
        (catalog) => {
          if (fullRequest !== request) return;
          fullRequest = null;
          onFullItems(catalog.items);
          onFullError(null);
          onFullPending(false);
          if (readId > latestDefaultsRead) {
            latestDefaultsRead = readId;
            onDefaults(catalog.platformDefaults ?? null);
          }
        },
        (error: unknown) => {
          if (fullRequest !== request) return;
          fullRequest = null;
          onFullError(error instanceof Error ? error.message : '读取完整目录失败');
          onFullPending(false);
        },
      );
    }

    // Consecutive unfiltered reads can share the same in-flight request.
    if (!filtered && fullRequest) {
      return { catalog: fullRequest, fullCatalog: fullRequest, isCurrent };
    }
    const catalog = adminApi.listModels(filters).then((result) => {
      if (isCurrent()) {
        latestDefaultsRead = readId;
        onDefaults(result.platformDefaults ?? null);
      }
      return result;
    });
    return { catalog, fullCatalog: fullRequest, isCurrent };
  }

  return {
    read,
    invalidate: () => {
      latestRead += 1;
    },
  };
}
