import { Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { catalogErrorMessage, CreateModelModal } from './CreateModelModal';
import { ModelTableWorkspace } from './ModelTableWorkspace';
import { ModelJsonMenu } from './ModelJsonMenu';
import { useModelWorkspaceStore } from './modelWorkspaceStore';
import type { ModelWorkspaceStore } from './modelWorkspaceStore';

interface ManualModelsPageProps {
  initialSearch?: string;
  onJumpToOneLink?: (query: string) => void;
  onOpenRevisions?: (rawModelId: string) => void;
  workspace?: ModelWorkspaceStore;
}

export function ManualModelsPage({
  initialSearch = '',
  onJumpToOneLink,
  onOpenRevisions,
  workspace,
}: ManualModelsPageProps) {
  const fallbackWorkspace = useModelWorkspaceStore();
  const store = workspace ?? fallbackWorkspace;
  const {
    isLoaded,
    ensureModels,
    refreshModels,
    ensureTemplates,
    refreshTemplates,
    invalidateCandidates,
  } = store;
  const allModels = store.models?.items ?? [];
  const platformDefaults = store.models?.platformDefaults ?? null;
  const { items: templates, drivers, categories, mediaProtocols } = store.templates;
  const [loading, setLoading] = useState(() => !(store.modelsLoaded && store.templatesLoaded));
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fullCatalogError, setFullCatalogError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const catalogRequest = useRef(0);

  const loadTemplates = useCallback(
    async (force = true) => {
      await (force ? refreshTemplates() : ensureTemplates());
    },
    [ensureTemplates, refreshTemplates],
  );

  const loadAll = useCallback(
    async (force = true) => {
      if (!force && isLoaded('models') && isLoaded('templates')) return;
      if (force) invalidateCandidates();
      const request = ++catalogRequest.current;
      setLoading(true);
      setError(null);
      const [modelsRes, tplRes] = await Promise.allSettled([
        force ? refreshModels() : ensureModels(),
        loadTemplates(force),
      ]);
      if (request !== catalogRequest.current) return;
      if (modelsRes.status === 'fulfilled') {
        setFullCatalogError(null);
      } else {
        setFullCatalogError(catalogErrorMessage(modelsRes.reason, '加载手动模型列表失败'));
      }
      if (tplRes.status === 'rejected' && modelsRes.status === 'fulfilled') {
        setError((prev) => prev ?? catalogErrorMessage(tplRes.reason, '加载快捷模板失败'));
      }
      setLoading(false);
    },
    [ensureModels, invalidateCandidates, isLoaded, loadTemplates, refreshModels],
  );

  const refreshAll = useCallback(() => loadAll(true), [loadAll]);
  const refreshTemplatesOnly = useCallback(() => loadTemplates(true), [loadTemplates]);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const manualModels = allModels.filter((item) => item.originSource === 'admin-manual');
  const onelinkModels = allModels.filter((item) => item.originSource !== 'admin-manual');
  const pageError = error ?? fullCatalogError;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="text-base font-semibold text-slate-900 shrink-0">手动新增模型配置</h2>
          {notice && (
            <span
              role="status"
              title={notice}
              className="text-xs text-emerald-700 truncate min-w-0"
            >
              {notice}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> 新建手动模型
          </button>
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
              void loadAll();
            }}
          />
        </div>
      </div>

      {pageError && (
        <div
          role="alert"
          className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700"
        >
          {pageError}
        </div>
      )}

      <ModelTableWorkspace
        scopeItems={manualModels}
        otherScopeItems={onelinkModels}
        otherScopeLabel="基础模型配置"
        allModels={allModels}
        fullCatalogError={fullCatalogError}
        platformDefaults={platformDefaults}
        templates={templates}
        mediaProtocols={mediaProtocols}
        drivers={drivers}
        categories={categories}
        loading={loading}
        initialSearch={initialSearch}
        editingModelId={editingModelId}
        onEditingModelIdChange={setEditingModelId}
        onRefreshAll={refreshAll}
        onRefreshTemplates={refreshTemplatesOnly}
        onNotice={(msg) => {
          setNotice(msg);
          setError(null);
        }}
        onError={(msg) => setError(msg)}
        onJumpToOtherScope={onJumpToOneLink}
        onOpenRevisions={onOpenRevisions}
      />

      {createOpen && (
        <CreateModelModal
          categories={categories}
          templates={templates}
          mediaProtocols={mediaProtocols}
          existingModels={allModels}
          onClose={() => setCreateOpen(false)}
          onCreated={(rawModelId, openDrawer, customNotice) => {
            setCreateOpen(false);
            setNotice(customNotice ?? `已新建手动模型 ${rawModelId}（默认隐藏）`);
            void loadAll().then(() => {
              if (openDrawer) setEditingModelId(rawModelId);
            });
          }}
        />
      )}
    </div>
  );
}
