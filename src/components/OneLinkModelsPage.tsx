import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { catalogErrorMessage } from './CreateModelModal';
import { ModelTableWorkspace } from './ModelTableWorkspace';
import { OneLinkCandidatesPanel } from './OneLinkCandidatesPanel';
import { OneLinkProbeBar } from './OneLinkProbeBar';
import { ModelJsonMenu } from './ModelJsonMenu';

import { useModelWorkspaceStore } from './modelWorkspaceStore';
import type { ModelWorkspaceStore } from './modelWorkspaceStore';

interface OneLinkModelsPageProps {
  initialSearch?: string;
  onJumpToManual?: (query: string) => void;
  onOpenRevisions?: (rawModelId: string) => void;
  workspace?: ModelWorkspaceStore;
}

function useOneLinkModelsData(workspace?: ModelWorkspaceStore) {
  const fallbackWorkspace = useModelWorkspaceStore();
  const store = workspace ?? fallbackWorkspace;
  const {
    isLoaded,
    ensureModels,
    refreshModels,
    ensureTemplates,
    refreshTemplates,
    ensureProbe,
    refreshProbe,
    ensureCandidates,
    refreshCandidates,
    setCandidates,
  } = store;

  const [probeStatusError, setProbeStatusError] = useState<string | null>(null);
  const [cacheError, setCacheError] = useState<string | null>(null);
  const [fullCatalogError, setFullCatalogError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(
    () =>
      !(store.modelsLoaded && store.templatesLoaded && store.probeLoaded && store.candidatesLoaded),
  );
  const probeRequest = useRef(0);
  const catalogRequest = useRef(0);

  const loadTemplates = useCallback(
    async (force = true) => {
      await (force ? refreshTemplates() : ensureTemplates());
    },
    [ensureTemplates, refreshTemplates],
  );

  const loadProbeAndCandidates = useCallback(
    async (force = true) => {
      const request = ++probeRequest.current;
      const [probeRes, candRes] = await Promise.allSettled([
        force ? refreshProbe() : ensureProbe(),
        force ? refreshCandidates() : ensureCandidates(),
      ]);
      if (request !== probeRequest.current) return;
      if (probeRes.status === 'fulfilled') {
        setProbeStatusError(null);
      } else {
        setProbeStatusError(catalogErrorMessage(probeRes.reason, '读取探测状态失败'));
      }
      if (candRes.status === 'fulfilled') {
        setCacheError(null);
      } else {
        setCacheError(catalogErrorMessage(candRes.reason, '读取探测缓存失败'));
      }
    },
    [ensureCandidates, ensureProbe, refreshCandidates, refreshProbe],
  );

  const loadAll = useCallback(
    async (force = true) => {
      if (
        !force &&
        isLoaded('models') &&
        isLoaded('templates') &&
        isLoaded('probe') &&
        isLoaded('candidates')
      ) {
        return;
      }
      const request = ++catalogRequest.current;
      setLoading(true);
      setError(null);
      const [modelsRes, tplRes] = await Promise.allSettled([
        force ? refreshModels() : ensureModels(),
        loadTemplates(force),
        loadProbeAndCandidates(force),
      ]);
      if (request !== catalogRequest.current) return;
      if (modelsRes.status === 'fulfilled') {
        setFullCatalogError(null);
      } else {
        setFullCatalogError(catalogErrorMessage(modelsRes.reason, '加载模型列表失败'));
      }
      if (tplRes.status === 'rejected' && modelsRes.status === 'fulfilled') {
        setError((prev) => prev ?? catalogErrorMessage(tplRes.reason, '加载快捷模板失败'));
      }
      setLoading(false);
    },
    [ensureModels, isLoaded, loadProbeAndCandidates, loadTemplates, refreshModels],
  );

  const refreshAll = useCallback(() => loadAll(true), [loadAll]);
  const refreshTemplatesOnly = useCallback(() => loadTemplates(true), [loadTemplates]);
  const refreshProbeOnly = useCallback(
    () => loadProbeAndCandidates(true),
    [loadProbeAndCandidates],
  );

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  return {
    allModels: store.models?.items ?? [],
    platformDefaults: store.models?.platformDefaults ?? null,
    templatesLibrary: store.templates,
    probe: store.probe,
    candidates: store.candidates,
    loading,
    error,
    setError,
    probeStatusError,
    cacheError,
    setCacheError,
    fullCatalogError,
    setCandidates,
    loadProbeAndCandidates,
    loadAll,
    refreshAll,
    refreshTemplatesOnly,
    refreshProbeOnly,
  };
}

export function OneLinkModelsPage({
  initialSearch = '',
  onJumpToManual,
  onOpenRevisions,
  workspace,
}: OneLinkModelsPageProps) {
  const [subTab, setSubTab] = useState<'imported' | 'candidates'>('imported');
  const [probeBusy, setProbeBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [recentImportedModelId, setRecentImportedModelId] = useState<string | null>(null);
  const [statusPreset, setStatusPreset] = useState<'' | 'upstream_missing'>('');
  const {
    allModels,
    platformDefaults,
    templatesLibrary: { items: templates, drivers, categories, mediaProtocols },
    probe,
    candidates,
    loading,
    error,
    setError,
    probeStatusError,
    cacheError,
    setCacheError,
    fullCatalogError,
    setCandidates,
    loadProbeAndCandidates,
    loadAll,
    refreshAll,
    refreshTemplatesOnly,
    refreshProbeOnly,
  } = useOneLinkModelsData(workspace);

  const onelinkModels = allModels.filter((item) => item.originSource !== 'admin-manual');
  const manualModels = allModels.filter((item) => item.originSource === 'admin-manual');
  const newCandidateCount = candidates.filter((item) => item.importState === 'new').length;
  const upstreamMissingCount = onelinkModels.filter(
    (item) => item.inBenchmarkCatalog && !item.inLatestProbe,
  ).length;
  const pageError = error ?? fullCatalogError;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="text-base font-semibold text-slate-900 shrink-0">基础模型配置</h2>
          {notice && (
            <span
              role="status"
              title={notice}
              className="text-xs text-emerald-700 truncate min-w-0"
            >
              {notice}
            </span>
          )}
          {recentImportedModelId && (
            <button
              type="button"
              onClick={() => {
                setSubTab('imported');
                setEditingModelId(recentImportedModelId);
                setRecentImportedModelId(null);
              }}
              className="px-2 py-0.5 rounded-md border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-medium shrink-0 cursor-pointer"
            >
              立即打开配置抽屉
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAll()}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> 刷新
          </button>
          <ModelJsonMenu
            allModels={allModels}
            loading={loading}
            fullCatalogError={fullCatalogError}
            onPublished={(message) => {
              setNotice(message);
              setRecentImportedModelId(null);
              void loadAll();
            }}
          />
        </div>
      </div>

      <OneLinkProbeBar
        probe={probe}
        statusError={probeStatusError}
        busy={probeBusy}
        onBusyChange={setProbeBusy}
        onDiscovered={(result) => {
          setCandidates(result.candidates);
          setCacheError(null);
          setNotice(
            `已同步 ${result.discoveredCount} 个模型（待导入 ${result.newCount}）${result.savedKey ? '，Key 已保存' : ''}`,
          );
          setRecentImportedModelId(null);
          setError(null);
          if (result.newCount > 0) setSubTab('candidates');
          void loadAll();
        }}
        onCleared={() => {
          setNotice('已清除保存的探测 Key');
          setRecentImportedModelId(null);
          void loadProbeAndCandidates();
        }}
        onProbeError={(msg) => setError(msg)}
        onRefreshProbeStatus={() => void refreshProbeOnly()}
      />

      {pageError && (
        <div
          role="alert"
          className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700"
        >
          {pageError}
        </div>
      )}

      <OneLinkTabs
        subTab={subTab}
        setSubTab={setSubTab}
        importedCount={onelinkModels.length}
        newCandidateCount={newCandidateCount}
        candidateCount={candidates.length}
        upstreamMissingCount={upstreamMissingCount}
        onToggleMissing={() =>
          setStatusPreset((prev) => (prev === 'upstream_missing' ? '' : 'upstream_missing'))
        }
      />
      {subTab === 'imported' ? (
        <ModelTableWorkspace
          scopeItems={onelinkModels}
          otherScopeItems={manualModels}
          otherScopeLabel="手动新增模型配置"
          allModels={allModels}
          fullCatalogError={fullCatalogError}
          platformDefaults={platformDefaults}
          templates={templates}
          mediaProtocols={mediaProtocols}
          drivers={drivers}
          categories={categories}
          loading={loading}
          includeUpstreamMissingFilter
          initialSearch={initialSearch}
          initialStatus={statusPreset}
          editingModelId={editingModelId}
          onEditingModelIdChange={setEditingModelId}
          onRefreshAll={refreshAll}
          onRefreshTemplates={refreshTemplatesOnly}
          onNotice={(msg) => {
            setNotice(msg);
            setRecentImportedModelId(null);
            setError(null);
          }}
          onError={(msg) => setError(msg)}
          onJumpToOtherScope={onJumpToManual}
          onOpenRevisions={onOpenRevisions}
        />
      ) : (
        <OneLinkCandidatesPanel
          candidates={candidates}
          cacheError={cacheError}
          categories={categories}
          templates={templates}
          mediaProtocols={mediaProtocols}
          busy={probeBusy || loading}
          onActionDone={async (msg, importedSingleModelId) => {
            setNotice(msg);
            setRecentImportedModelId(importedSingleModelId ?? null);
            setError(null);
            await loadAll();
          }}
          onOpenModel={(rawModelId) => {
            setSubTab('imported');
            setEditingModelId(rawModelId);
            setRecentImportedModelId(null);
          }}
          onError={(msg) => setError(msg)}
        />
      )}
    </div>
  );
}

function OneLinkTabs({
  subTab,
  setSubTab,
  importedCount,
  newCandidateCount,
  candidateCount,
  upstreamMissingCount,
  onToggleMissing,
}: {
  subTab: 'imported' | 'candidates';
  setSubTab: (tab: 'imported' | 'candidates') => void;
  importedCount: number;
  newCandidateCount: number;
  candidateCount: number;
  upstreamMissingCount: number;
  onToggleMissing: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
        <button
          type="button"
          aria-pressed={subTab === 'imported'}
          onClick={() => setSubTab('imported')}
          className={`px-3 py-1 rounded-md font-medium tabular-nums cursor-pointer ${
            subTab === 'imported' ? 'bg-indigo-600 text-white' : 'text-slate-600'
          }`}
        >
          已入库 OneLink 模型 ({importedCount})
        </button>
        <button
          type="button"
          aria-pressed={subTab === 'candidates'}
          onClick={() => setSubTab('candidates')}
          className={`px-3 py-1 rounded-md font-medium tabular-nums cursor-pointer ${
            subTab === 'candidates' ? 'bg-indigo-600 text-white' : 'text-slate-600'
          }`}
        >
          待导入与已忽略候选 (
          {newCandidateCount > 0 ? `${newCandidateCount} 待导入` : candidateCount})
        </button>
      </div>

      {upstreamMissingCount > 0 && (
        <button
          type="button"
          onClick={() => {
            setSubTab('imported');
            onToggleMissing();
          }}
          className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 hover:bg-amber-200/80 text-xs font-medium tabular-nums cursor-pointer"
        >
          上游已消失 {upstreamMissingCount}
        </button>
      )}
    </div>
  );
}
