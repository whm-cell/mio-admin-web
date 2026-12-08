import { Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { adminApi } from '../api';
import type {
  AdminModelItem,
  AdminPlatformDefaultItem,
  Category,
  RouteTemplateItem,
  TemplatesListResponse,
} from '../types';
import { catalogErrorMessage, CreateModelModal } from './CreateModelModal';
import { ModelTableWorkspace } from './ModelTableWorkspace';
import { CatalogMenu } from './PlatformDefaultsCard';

const EMPTY_DRIVERS: TemplatesListResponse['drivers'] = {
  chat: [],
  image: [],
  video: [],
  audio: [],
};

interface ManualModelsPageProps {
  initialSearch?: string;
  onJumpToOneLink?: (query: string) => void;
  onOpenRevisions?: (rawModelId: string) => void;
}

export function ManualModelsPage({
  initialSearch = '',
  onJumpToOneLink,
  onOpenRevisions,
}: ManualModelsPageProps) {
  const [allModels, setAllModels] = useState<AdminModelItem[]>([]);
  const [platformDefaults, setPlatformDefaults] = useState<AdminPlatformDefaultItem[] | null>(null);
  const [templates, setTemplates] = useState<RouteTemplateItem[]>([]);
  const [drivers, setDrivers] = useState<TemplatesListResponse['drivers']>(EMPTY_DRIVERS);
  const [categories, setCategories] = useState<Category[]>([
    'chat',
    'image',
    'video',
    'voice',
    'music',
  ]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fullCatalogError, setFullCatalogError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [batchJsonOpen, setBatchJsonOpen] = useState(false);
  const catalogRequest = useRef(0);

  const loadTemplates = useCallback(async () => {
    const res = await adminApi.listTemplates();
    setTemplates(res.items);
    setDrivers(res.drivers);
    setCategories(res.categories);
  }, []);

  const loadAll = useCallback(async () => {
    const request = ++catalogRequest.current;
    setLoading(true);
    setError(null);
    const [modelsRes, tplRes] = await Promise.allSettled([adminApi.listModels(), loadTemplates()]);
    if (request !== catalogRequest.current) return;
    if (modelsRes.status === 'fulfilled') {
      setAllModels(modelsRes.value.items);
      setPlatformDefaults(modelsRes.value.platformDefaults ?? null);
      setFullCatalogError(null);
    } else {
      setFullCatalogError(catalogErrorMessage(modelsRes.reason, '加载手动模型列表失败'));
    }
    if (tplRes.status === 'rejected' && modelsRes.status === 'fulfilled') {
      setError((prev) => prev ?? catalogErrorMessage(tplRes.reason, '加载快捷模板失败'));
    }
    setLoading(false);
  }, [loadTemplates]);

  useEffect(() => {
    void loadAll();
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
          <CatalogMenu
            label="更多操作"
            items={[{ label: '批量导入/导出路由 JSON', onSelect: () => setBatchJsonOpen(true) }]}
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
        drivers={drivers}
        categories={categories}
        loading={loading}
        initialSearch={initialSearch}
        editingModelId={editingModelId}
        onEditingModelIdChange={setEditingModelId}
        onRefreshAll={loadAll}
        onRefreshTemplates={loadTemplates}
        onNotice={(msg) => {
          setNotice(msg);
          setError(null);
        }}
        onError={(msg) => setError(msg)}
        onJumpToOtherScope={onJumpToOneLink}
        onOpenRevisions={onOpenRevisions}
        batchJsonOpen={batchJsonOpen}
        onBatchJsonOpenChange={setBatchJsonOpen}
      />

      {createOpen && (
        <CreateModelModal
          categories={categories}
          templates={templates}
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
