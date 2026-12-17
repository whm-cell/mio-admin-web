import { ArrowRight, Layers, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { adminApi } from '../api';
import type {
  AdminModelItem,
  AdminPlatformDefaultItem,
  Category,
  PlatformDefaultUsage,
  RouteTemplateItem,
  TemplatesListResponse,
} from '../types';
import { BatchApplyTemplateModal } from './BatchApplyTemplateModal';
import { BatchChatContextModal } from './BatchChatContextModal';
import { BatchFetchSpecsModal } from './BatchFetchSpecsModal';
import type { BatchSpecsTarget } from './BatchFetchSpecsModal';
import { BatchFetchInputFormatsModal } from './BatchFetchInputFormatsModal';
import { catalogErrorMessage, CreateModelModal, DeleteModelDialog } from './CreateModelModal';
import { CatalogRow, MODEL_CATEGORY_LABELS } from './PlatformDefaultsCard';
import { RouteEditorDrawer } from './RouteEditorDrawer';

type ModelStatusFilter =
  '' | 'configured_enabled' | 'configured_disabled' | 'pending' | 'upstream_missing';

function hasEnabledRoute(item: AdminModelItem): boolean {
  return Boolean(
    item.chatRouteMeta?.enabled ||
    item.imageRouteMeta?.enabled ||
    item.videoRouteMeta?.enabled ||
    item.audioRoutes.some((route) => route.enabled),
  );
}

function hasAnyRoute(item: AdminModelItem): boolean {
  return Boolean(
    item.chatRouteMeta || item.imageRouteMeta || item.videoRouteMeta || item.audioRoutes.length,
  );
}

function matchesSearch(item: AdminModelItem, q: string): boolean {
  if (!q) return true;
  const lower = q.toLowerCase();
  const benchDesc =
    typeof item.benchmarkMetadata?.description === 'string'
      ? item.benchmarkMetadata.description
      : '';
  return [
    item.rawModelId,
    item.displayLabel,
    item.vendorLabel,
    item.description,
    item.policy.callNotes,
    benchDesc,
  ].some((text) => text?.toLowerCase().includes(lower));
}

interface ModelTableWorkspaceProps {
  scopeItems: AdminModelItem[];
  otherScopeItems: AdminModelItem[];
  otherScopeLabel: string;
  allModels: AdminModelItem[];
  fullCatalogError: string | null;
  platformDefaults: AdminPlatformDefaultItem[] | null;
  templates: RouteTemplateItem[];
  mediaProtocols?: TemplatesListResponse['mediaProtocols'];
  drivers: TemplatesListResponse['drivers'];
  categories: Category[];
  loading: boolean;
  includeUpstreamMissingFilter?: boolean;
  initialSearch?: string;
  initialStatus?: ModelStatusFilter;
  editingModelId: string | null;
  onEditingModelIdChange: (rawModelId: string | null) => void;
  onRefreshAll: () => Promise<void>;
  onRefreshTemplates: () => Promise<void>;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onJumpToOtherScope?: (query: string) => void;
  onOpenRevisions?: (rawModelId: string) => void;
}

export function ModelTableWorkspace({
  scopeItems,
  otherScopeItems,
  otherScopeLabel,
  allModels,
  fullCatalogError,
  platformDefaults,
  templates,
  mediaProtocols,
  drivers,
  categories,
  loading,
  includeUpstreamMissingFilter = false,
  initialSearch = '',
  initialStatus = '',
  editingModelId,
  onEditingModelIdChange,
  onRefreshAll,
  onRefreshTemplates,
  onNotice,
  onError,
  onJumpToOtherScope,
  onOpenRevisions,
}: ModelTableWorkspaceProps) {
  const [search, setSearch] = useState(initialSearch);
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<ModelStatusFilter>(initialStatus);
  const [visibilityFilter, setVisibilityFilter] = useState<'' | 'visible' | 'hidden'>('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [deletingItem, setDeletingItem] = useState<AdminModelItem | null>(null);
  const [copyingItem, setCopyingItem] = useState<AdminModelItem | null>(null);

  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    setStatusFilter(initialStatus);
  }, [initialStatus]);

  const trimmedSearch = search.trim();
  const visibleItems = scopeItems.filter((item) => {
    if (categoryFilter && item.category !== categoryFilter) return false;
    if (visibilityFilter === 'visible' && !item.policy.userVisible) return false;
    if (visibilityFilter === 'hidden' && item.policy.userVisible) return false;
    if (statusFilter === 'configured_enabled' && !hasEnabledRoute(item)) return false;
    if (statusFilter === 'configured_disabled' && (!hasAnyRoute(item) || hasEnabledRoute(item))) {
      return false;
    }
    if (statusFilter === 'pending' && hasAnyRoute(item)) return false;
    if (statusFilter === 'upstream_missing' && !(item.inBenchmarkCatalog && !item.inLatestProbe)) {
      return false;
    }
    return matchesSearch(item, trimmedSearch);
  });

  const crossScopeMatches =
    trimmedSearch && visibleItems.length === 0
      ? otherScopeItems.filter((item) => matchesSearch(item, trimmedSearch))
      : [];

  const selectedModels = scopeItems.filter((item) => selectedIds.has(item.rawModelId));
  const editingModel =
    (editingModelId ? scopeItems.find((item) => item.rawModelId === editingModelId) : null) ??
    (editingModelId ? allModels.find((item) => item.rawModelId === editingModelId) : null) ??
    null;

  return (
    <div className="space-y-3 text-xs">
      {/* Modality Tabs + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={categoryFilter === ''}
            onClick={() => setCategoryFilter('')}
            className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
              categoryFilter === ''
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            全部 ({scopeItems.length})
          </button>
          {categories.map((cat) => {
            const count = scopeItems.filter((item) => item.category === cat).length;
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
                  active
                    ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {MODEL_CATEGORY_LABELS[cat]} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="按路由状态筛选"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ModelStatusFilter)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="">全部状态</option>
            <option value="configured_enabled">已配并启用路由</option>
            <option value="configured_disabled">路由已停用</option>
            <option value="pending">待配置路由</option>
            {includeUpstreamMissingFilter && <option value="upstream_missing">上游已消失</option>}
          </select>
          <select
            aria-label="按 C 端可见性筛选"
            value={visibilityFilter}
            onChange={(e) => setVisibilityFilter(e.target.value as '' | 'visible' | 'hidden')}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="">全部可见性</option>
            <option value="visible">C 端公开</option>
            <option value="hidden">C 端隐藏</option>
          </select>
          <input
            type="search"
            aria-label="搜索模型"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索模型 ID / 名称 / 厂商 / 备注…"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 outline-none focus:border-indigo-500 min-w-52"
          />
        </div>
      </div>

      {selectedModels.length > 0 && (
        <BatchActions
          selectedModels={selectedModels}
          setSelectedIds={setSelectedIds}
          disabled={loading || fullCatalogError !== null}
          templates={templates}
          mediaProtocols={mediaProtocols}
          onNotice={onNotice}
          onRefreshAll={onRefreshAll}
        />
      )}
      {/* Cross-source Search Hint */}
      {crossScopeMatches.length > 0 && onJumpToOtherScope && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-indigo-900">
          <span>
            当前列表中未找到 “<span className="font-mono font-semibold">{trimmedSearch}</span>”，
            但在「{otherScopeLabel}」中发现 {crossScopeMatches.length} 个匹配模型。
          </span>
          <button
            type="button"
            onClick={() => onJumpToOtherScope(trimmedSearch)}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1 font-medium cursor-pointer"
          >
            前往「{otherScopeLabel}」查看 <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <ModelTable
        visibleItems={visibleItems}
        loading={loading}
        platformDefaults={platformDefaults}
        selectedIds={selectedIds}
        setSelectedIds={setSelectedIds}
        onEditingModelIdChange={onEditingModelIdChange}
        setCopyingItem={setCopyingItem}
        setDeletingItem={setDeletingItem}
        onRefreshAll={onRefreshAll}
        onNotice={onNotice}
        onError={onError}
        onOpenRevisions={onOpenRevisions}
      />
      {editingModel && (
        <RouteEditorDrawer
          key={editingModel.rawModelId}
          model={editingModel}
          templates={templates}
          mediaProtocols={mediaProtocols}
          drivers={drivers}
          categories={categories}
          catalogRefreshAlert={null}
          onClose={() => onEditingModelIdChange(null)}
          onSaved={() => void onRefreshAll()}
          onTemplateSaved={onRefreshTemplates}
          onOpenRevisions={onOpenRevisions}
        />
      )}

      {deletingItem && (
        <DeleteModelDialog
          item={deletingItem}
          onClose={() => setDeletingItem(null)}
          onDeleted={(res) => {
            setDeletingItem(null);
            setSelectedIds((prev) => {
              const next = new Set(prev);
              next.delete(res.rawModelId);
              return next;
            });
            onNotice(`已删除模型 ${res.rawModelId}（同步删除 ${res.deletedRoutesCount} 条路由）`);
            void onRefreshAll();
          }}
        />
      )}

      {copyingItem && (
        <CreateModelModal
          categories={categories}
          templates={templates}
          mediaProtocols={mediaProtocols}
          existingModels={allModels}
          initialCopyFrom={copyingItem}
          onClose={() => setCopyingItem(null)}
          onCreated={(rawModelId, openDrawer, customNotice) => {
            setCopyingItem(null);
            onNotice(
              customNotice ?? `已从 ${copyingItem.rawModelId} 复制新建手动模型 ${rawModelId}`,
            );
            void onRefreshAll().then(() => {
              if (openDrawer) onEditingModelIdChange(rawModelId);
            });
          }}
        />
      )}
    </div>
  );
}

function BatchActions({
  selectedModels,
  setSelectedIds,
  disabled,
  templates,
  mediaProtocols,
  onNotice,
  onRefreshAll,
}: Pick<ModelTableWorkspaceProps, 'templates' | 'mediaProtocols' | 'onNotice' | 'onRefreshAll'> & {
  selectedModels: AdminModelItem[];
  setSelectedIds: (ids: Set<string>) => void;
  disabled: boolean;
}) {
  const [batchTemplateOpen, setBatchTemplateOpen] = useState(false);
  const [batchChatOpen, setBatchChatOpen] = useState(false);
  const selectedChatModels = selectedModels.filter((item) => item.chatRoute !== null);
  const selectedSpecsTargets = selectedChatModels.filter(
    (item): item is AdminModelItem & BatchSpecsTarget => item.chatRouteMeta !== null,
  );

  function published(message: string) {
    setSelectedIds(new Set());
    onNotice(message);
    void onRefreshAll();
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-2">
        <span className="font-medium text-indigo-900">已勾选 {selectedModels.length} 个模型</span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setBatchTemplateOpen(true)}
            className="inline-flex items-center gap-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1 font-medium cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" /> 批量套用快捷模板
          </button>
          <button
            type="button"
            disabled={selectedChatModels.length === 0}
            onClick={() => setBatchChatOpen(true)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 px-3 py-1 font-medium disabled:opacity-40 cursor-pointer"
          >
            <Layers className="h-3.5 w-3.5" /> 批量设置上下文 ({selectedChatModels.length})
          </button>
          {selectedSpecsTargets.length > 0 && (
            <BatchFetchSpecsModal
              targets={selectedSpecsTargets}
              disabled={disabled}
              onRefreshCatalog={onRefreshAll}
              onPublished={published}
            />
          )}
          <BatchFetchInputFormatsModal
            models={selectedModels}
            disabled={disabled}
            onPublished={published}
          />
          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="px-2 py-1 text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            取消选择
          </button>
        </div>
      </div>

      {batchTemplateOpen && (
        <BatchApplyTemplateModal
          targets={selectedModels}
          templates={templates}
          mediaProtocols={mediaProtocols}
          onClose={() => setBatchTemplateOpen(false)}
          onPublished={published}
        />
      )}
      {batchChatOpen && (
        <BatchChatContextModal
          targets={selectedChatModels}
          onClose={() => setBatchChatOpen(false)}
          onRemoveTarget={(id) =>
            setSelectedIds(
              new Set(selectedModels.map((item) => item.rawModelId).filter((key) => key !== id)),
            )
          }
          onPublished={published}
        />
      )}
    </>
  );
}

function ModelTable({
  visibleItems,
  loading,
  platformDefaults,
  selectedIds,
  setSelectedIds,
  onEditingModelIdChange,
  setCopyingItem,
  setDeletingItem,
  onRefreshAll,
  onNotice,
  onError,
  onOpenRevisions,
}: Pick<
  ModelTableWorkspaceProps,
  | 'loading'
  | 'platformDefaults'
  | 'onEditingModelIdChange'
  | 'onRefreshAll'
  | 'onNotice'
  | 'onError'
  | 'onOpenRevisions'
> & {
  visibleItems: AdminModelItem[];
  selectedIds: Set<string>;
  setSelectedIds: (ids: Set<string>) => void;
  setCopyingItem: (model: AdminModelItem) => void;
  setDeletingItem: (model: AdminModelItem) => void;
}) {
  const [visibilityPendingId, setVisibilityPendingId] = useState<string | null>(null);
  const [savingDefault, setSavingDefault] = useState(false);
  async function handleToggleVisibility(item: AdminModelItem) {
    if (visibilityPendingId) return;
    setVisibilityPendingId(item.rawModelId);
    try {
      await adminApi.updateModel({
        rawModelId: item.rawModelId,
        userVisible: !item.policy.userVisible,
      });
      onNotice(
        `模型 ${item.rawModelId} 已${item.policy.userVisible ? '对 C 端隐藏' : '对 C 端公开上架'}`,
      );
      await onRefreshAll();
    } catch (err) {
      onError(catalogErrorMessage(err, '切换可见性失败'));
    } finally {
      setVisibilityPendingId(null);
    }
  }

  async function handleDefaultChange(usage: PlatformDefaultUsage, rawModelId: string | null) {
    if (savingDefault) return false;
    setSavingDefault(true);
    try {
      await adminApi.setPlatformDefault(usage, rawModelId);
      onNotice(
        rawModelId
          ? `已将 ${rawModelId} 设为平台默认（${MODEL_CATEGORY_LABELS[usage]}）`
          : `已清空平台默认（${MODEL_CATEGORY_LABELS[usage]}）`,
      );
      await onRefreshAll();
      return true;
    } catch (err) {
      onError(catalogErrorMessage(err, '更新平台默认失败'));
      return false;
    } finally {
      setSavingDefault(false);
    }
  }

  const allVisibleSelected =
    visibleItems.length > 0 && visibleItems.every((item) => selectedIds.has(item.rawModelId));

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
      <table className="w-full min-w-[44rem] table-fixed text-left text-xs">
        <thead>
          <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
            <th scope="col" className="py-2.5 pl-3 w-9">
              <input
                type="checkbox"
                aria-label="全选当前列表模型"
                checked={allVisibleSelected}
                onChange={(e) => {
                  if (e.target.checked) {
                    setSelectedIds(new Set(visibleItems.map((item) => item.rawModelId)));
                  } else {
                    setSelectedIds(new Set());
                  }
                }}
                className="size-4 accent-indigo-600"
              />
            </th>
            <th scope="col" className="py-2.5 px-3 w-[38%]">
              模型标识 / 来源与场景绑定
            </th>
            <th scope="col" className="py-2.5 px-3">
              路由能力与就绪状态
            </th>
            <th scope="col" className="py-2.5 px-3 w-28">
              C 端可见性
            </th>
            <th scope="col" className="py-2.5 px-3 text-right w-32">
              操作
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {visibleItems.length === 0 ? (
            <tr>
              <td colSpan={5} className="py-12 text-center text-slate-400">
                {loading ? '正在加载模型列表…' : '当前筛选条件下暂无模型记录'}
              </td>
            </tr>
          ) : (
            visibleItems.map((item) => (
              <CatalogRow
                key={item.rawModelId}
                item={item}
                platformDefaults={platformDefaults}
                savingDefault={savingDefault}
                visibilityPending={visibilityPendingId === item.rawModelId}
                selected={selectedIds.has(item.rawModelId)}
                selectionDisabled={false}
                selectionMode="all"
                onSelect={(checked) => {
                  const next = new Set(selectedIds);
                  if (checked) next.add(item.rawModelId);
                  else next.delete(item.rawModelId);
                  setSelectedIds(next);
                }}
                onEdit={() => onEditingModelIdChange(item.rawModelId)}
                onDelete={() => setDeletingItem(item)}
                onVisibility={() => void handleToggleVisibility(item)}
                onDefaultChange={handleDefaultChange}
                onCopyModel={() => setCopyingItem(item)}
                onOpenRevisions={
                  onOpenRevisions ? () => onOpenRevisions(item.rawModelId) : undefined
                }
              />
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
