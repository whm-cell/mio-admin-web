import { useMemo, useRef, useState } from 'react';
import { adminApi } from '../api';
import type {
  AdminDynamicSceneView,
  AdminModelItem,
  AdminPlatformDefaultItem,
  DiscoveryCandidateItem,
  ProbeStatus,
  TemplatesListResponse,
} from '../types';
import { EMPTY_TEMPLATE_LIBRARY } from './mediaProtocols';

export interface AdminModelsPayload {
  items: AdminModelItem[];
  platformDefaults: AdminPlatformDefaultItem[] | null;
}

export type ModelWorkspaceSlice = 'models' | 'templates' | 'dynamicScenes' | 'probe' | 'candidates';

export interface DeferredCommitResult<T> {
  data: T;
  commit: () => void;
}

interface SliceState<T> {
  value: T;
  loaded: boolean;
  seq: number;
  inFlight: Promise<T> | null;
}

interface StoreRuntime {
  generation: number;
  models: SliceState<AdminModelsPayload | null>;
  templates: SliceState<TemplatesListResponse>;
  dynamicScenes: SliceState<AdminDynamicSceneView[]>;
  probe: SliceState<ProbeStatus | null>;
  candidates: SliceState<DiscoveryCandidateItem[]>;
}

export interface ModelWorkspaceSnapshot {
  models: AdminModelsPayload | null;
  modelsLoaded: boolean;
  templates: TemplatesListResponse;
  templatesLoaded: boolean;
  dynamicScenes: AdminDynamicSceneView[];
  dynamicScenesLoaded: boolean;
  probe: ProbeStatus | null;
  probeLoaded: boolean;
  candidates: DiscoveryCandidateItem[];
  candidatesLoaded: boolean;
}

export interface ModelWorkspaceActions {
  isLoaded: (slice: ModelWorkspaceSlice) => boolean;
  hasDynamicScenes: () => boolean;
  ensureModels: () => Promise<AdminModelsPayload>;
  refreshModels: () => Promise<AdminModelsPayload>;
  ensureTemplates: () => Promise<TemplatesListResponse>;
  refreshTemplates: () => Promise<TemplatesListResponse>;
  loadDynamicScenes: (options: {
    force: boolean;
    deferCommit?: boolean;
  }) => Promise<DeferredCommitResult<AdminDynamicSceneView[]>>;
  ensureProbe: () => Promise<ProbeStatus>;
  refreshProbe: () => Promise<ProbeStatus>;
  ensureCandidates: () => Promise<DiscoveryCandidateItem[]>;
  refreshCandidates: () => Promise<DiscoveryCandidateItem[]>;
  setPlatformDefaults: (platformDefaults: AdminPlatformDefaultItem[]) => void;
  setCandidates: (candidates: DiscoveryCandidateItem[]) => void;
  updateDynamicScene: (updated: AdminDynamicSceneView) => void;
  invalidateModels: () => void;
  invalidateDynamicScenes: () => void;
  invalidateCandidates: () => void;
  reset: () => void;
}

export type ModelWorkspaceStore = ModelWorkspaceSnapshot & ModelWorkspaceActions;

const noop = () => {};

function createSlice<T>(value: T): SliceState<T> {
  return { value, loaded: false, seq: 0, inFlight: null };
}

function createRuntime(generation = 0): StoreRuntime {
  return {
    generation,
    models: createSlice<AdminModelsPayload | null>(null),
    templates: createSlice<TemplatesListResponse>(EMPTY_TEMPLATE_LIBRARY),
    dynamicScenes: createSlice<AdminDynamicSceneView[]>([]),
    probe: createSlice<ProbeStatus | null>(null),
    candidates: createSlice<DiscoveryCandidateItem[]>([]),
  };
}

function createSnapshot(runtime: StoreRuntime): ModelWorkspaceSnapshot {
  return {
    models: runtime.models.value,
    modelsLoaded: runtime.models.loaded,
    templates: runtime.templates.value,
    templatesLoaded: runtime.templates.loaded,
    dynamicScenes: runtime.dynamicScenes.value,
    dynamicScenesLoaded: runtime.dynamicScenes.loaded,
    probe: runtime.probe.value,
    probeLoaded: runtime.probe.loaded,
    candidates: runtime.candidates.value,
    candidatesLoaded: runtime.candidates.loaded,
  };
}

function invalidateSlice<T>(slice: SliceState<T>) {
  slice.loaded = false;
  slice.seq += 1;
  slice.inFlight = null;
}

async function fetchModelsPayload(): Promise<AdminModelsPayload> {
  const res = await adminApi.listModels();
  return { items: res.items, platformDefaults: res.platformDefaults ?? null };
}

export function useModelWorkspaceStore(): ModelWorkspaceStore {
  const runtimeRef = useRef<StoreRuntime | null>(null);
  if (!runtimeRef.current) runtimeRef.current = createRuntime();

  const [snapshot, setSnapshot] = useState<ModelWorkspaceSnapshot>(() =>
    createSnapshot(runtimeRef.current!),
  );

  const actions = useMemo<ModelWorkspaceActions>(() => {
    const sync = () => {
      setSnapshot(createSnapshot(runtimeRef.current!));
    };

    const loadSlice = async <T>(
      getSlice: (runtime: StoreRuntime) => SliceState<T>,
      fetcher: () => Promise<T>,
      options: { force: boolean; deferCommit?: boolean; onStart?: (runtime: StoreRuntime) => void },
    ): Promise<DeferredCommitResult<T>> => {
      const runtime = runtimeRef.current!;
      const slice = getSlice(runtime);
      if (!options.force) {
        if (slice.loaded) return { data: slice.value, commit: noop };
        if (slice.inFlight && !options.deferCommit) {
          const data = await slice.inFlight;
          return { data, commit: noop };
        }
      }
      options.onStart?.(runtime);
      const gen = runtime.generation;
      const seq = ++slice.seq;
      const commitValue = (data: T) => {
        const current = runtimeRef.current!;
        if (current.generation !== gen || getSlice(current).seq !== seq) return;
        const target = getSlice(current);
        target.value = data;
        target.loaded = true;
        sync();
      };
      const promise = (async () => {
        const data = await fetcher();
        if (!options.deferCommit) commitValue(data);
        return data;
      })().finally(() => {
        if (slice.inFlight === promise) slice.inFlight = null;
      });
      slice.inFlight = promise;
      const data = await promise;
      return {
        data,
        commit: options.deferCommit ? () => commitValue(data) : noop,
      };
    };

    const fetchModels = (force: boolean) =>
      loadSlice((r) => r.models, fetchModelsPayload, {
        force,
        // Scene availability states reflect model changes; mark stale without aborting parallel scene loads.
        onStart: force
          ? (r) => {
              r.dynamicScenes.loaded = false;
            }
          : undefined,
      }).then((r) => r.data);

    const fetchTemplates = (force: boolean) =>
      loadSlice(
        (r) => r.templates,
        () => adminApi.listTemplates(),
        { force },
      ).then((r) => r.data);

    const fetchProbe = (force: boolean) =>
      loadSlice(
        (r) => r.probe,
        () => adminApi.getProbeStatus(),
        { force },
      ).then((r) => r.data);

    const fetchCandidates = (force: boolean) =>
      loadSlice(
        (r) => r.candidates,
        () => adminApi.listDiscoveryCandidates().then((res) => res.candidates),
        { force },
      ).then((r) => r.data);

    return {
      isLoaded: (slice) => runtimeRef.current![slice].loaded,
      hasDynamicScenes: () => runtimeRef.current!.dynamicScenes.value.length > 0,
      ensureModels: () => fetchModels(false) as Promise<AdminModelsPayload>,
      refreshModels: () => fetchModels(true) as Promise<AdminModelsPayload>,
      ensureTemplates: () => fetchTemplates(false),
      refreshTemplates: () => fetchTemplates(true),
      loadDynamicScenes: (options) =>
        loadSlice(
          (r) => r.dynamicScenes,
          () => adminApi.listDynamicModels().then((res) => res.items),
          options,
        ),
      ensureProbe: () => fetchProbe(false) as Promise<ProbeStatus>,
      refreshProbe: () => fetchProbe(true) as Promise<ProbeStatus>,
      ensureCandidates: () => fetchCandidates(false),
      refreshCandidates: () => fetchCandidates(true),
      setPlatformDefaults: (platformDefaults) => {
        const modelsSlice = runtimeRef.current!.models;
        if (!modelsSlice.value) return;
        modelsSlice.value = { ...modelsSlice.value, platformDefaults };
        sync();
      },
      setCandidates: (candidates) => {
        const slice = runtimeRef.current!.candidates;
        slice.value = candidates;
        slice.loaded = true;
        slice.seq += 1;
        slice.inFlight = null;
        sync();
      },
      updateDynamicScene: (updated) => {
        const runtime = runtimeRef.current!;
        runtime.dynamicScenes.value = runtime.dynamicScenes.value.map((item) =>
          item.sceneKey === updated.sceneKey ? updated : item,
        );
        runtime.dynamicScenes.loaded = true;
        invalidateSlice(runtime.models);
        sync();
      },
      invalidateModels: () => {
        invalidateSlice(runtimeRef.current!.models);
      },
      invalidateDynamicScenes: () => {
        invalidateSlice(runtimeRef.current!.dynamicScenes);
      },
      invalidateCandidates: () => {
        invalidateSlice(runtimeRef.current!.candidates);
      },
      reset: () => {
        const nextGen = runtimeRef.current!.generation + 1;
        runtimeRef.current = createRuntime(nextGen);
        sync();
      },
    };
  }, []);

  return useMemo(() => ({ ...snapshot, ...actions }), [snapshot, actions]);
}
