import { RefreshCw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { adminApi } from '../api';
import type {
  AdminCatalogSummary,
  AdminModelItem,
  AdminPlatformDefaultItem,
  Category,
  PlatformDefaultUsage,
  TemplatesListResponse,
} from '../types';
import { BatchChatContextModal } from './BatchChatContextModal';
import { BatchRoutesJsonModal } from './BatchRoutesJsonModal';
import { catalogErrorMessage, CreateModelModal, DeleteModelDialog } from './CreateModelModal';
import { OneLinkImportModal } from './OneLinkImportModal';
import {
  CatalogMenu,
  CatalogRow,
  MODEL_CATEGORY_LABELS,
  PlatformDefaultsCard,
} from './PlatformDefaultsCard';
import { RouteEditorDrawer } from './RouteEditorDrawer';
import { isChatRouteMissingContextWindow } from './chatContextWindow';
import { createModelCatalogReader } from './modelCatalogReads';
import type { ModelCatalogFilters } from './modelCatalogReads';

type CatalogLoadReason = 'filter' | 'refresh' | 'write';
type ActiveDialog =
  | { kind: 'import' | 'create' | 'batch' | 'batch-context' }
  | { kind: 'delete'; item: AdminModelItem }
  | null;
const categories = Object.keys(MODEL_CATEGORY_LABELS) as Category[];
const checkboxClass = 'size-4 accent-indigo-600 focus-visible:outline-indigo-500';
const buttonClass =
  'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-50 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-50';
const selectClass =
  'h-8 cursor-pointer rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus-visible:outline-indigo-500';
const emptyItems: AdminModelItem[] = [];

function useCatalogData(filters: ModelCatalogFilters) {
  const [catalog, setCatalog] = useState<{
    summary: AdminCatalogSummary;
    items: AdminModelItem[];
    filters: ModelCatalogFilters;
  } | null>(null);
  const [fullItems, setFullItems] = useState<AdminModelItem[] | null>(null);
  const [fullCatalogError, setFullCatalogError] = useState<string | null>(null);
  const [fullCatalogPending, setFullCatalogPending] = useState(true);
  const [platformDefaults, setPlatformDefaults] = useState<AdminPlatformDefaultItem[] | null>(null);
  const [catalogReader] = useState(() =>
    createModelCatalogReader({
      onFullItems: setFullItems,
      onFullError: (message) =>
        setFullCatalogError(message !== null && !message.trim() ? '读取完整目录失败' : message),
      onFullPending: setFullCatalogPending,
      onDefaults: setPlatformDefaults,
    }),
  );
  const [templates, setTemplates] = useState<TemplatesListResponse>({
    items: [],
    drivers: { chat: [], image: [], video: [], audio: [] },
    categories,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [catalogRefreshFailed, setCatalogRefreshFailed] = useState(false);
  const latestCatalogRefresh = useRef(0);
  const writeAwaitingCatalog = useRef(false);
  const currentFilters = useRef(filters);

  const loadData = useCallback(
    async (reason: CatalogLoadReason = 'refresh') => {
      const refreshFullCatalog = reason !== 'filter';
      const refreshId = refreshFullCatalog ? ++latestCatalogRefresh.current : null;
      if (reason === 'write') writeAwaitingCatalog.current = true;
      const followsWrite = refreshFullCatalog && writeAwaitingCatalog.current;
      setLoading(true);
      setError(null);
      const requestedFilters = currentFilters.current;
      const {
        catalog: rows,
        fullCatalog,
        isCurrent,
      } = catalogReader.read(requestedFilters, refreshFullCatalog);
      const loadRows = rows.then(({ summary, items }) => {
        if (isCurrent()) setCatalog({ summary, items, filters: requestedFilters });
      });
      const loadTemplates =
        reason === 'write'
          ? null
          : adminApi.listTemplates().then((result) => {
              if (isCurrent()) setTemplates(result);
            });
      const [rowsResult, fullResult, metadataResult] = await Promise.allSettled([
        loadRows,
        refreshFullCatalog ? fullCatalog : null,
        loadTemplates,
      ]);
      const catalogFailure = [rowsResult, fullResult].find(
        (result) => result.status === 'rejected',
      );
      if (followsWrite && refreshId === latestCatalogRefresh.current) {
        setCatalogRefreshFailed(Boolean(catalogFailure));
        writeAwaitingCatalog.current = Boolean(catalogFailure);
      }
      if (isCurrent()) {
        setLoading(false);
        const failure =
          (!followsWrite && catalogFailure) ||
          (metadataResult.status === 'rejected' && metadataResult);
        if (failure) setError(catalogErrorMessage(failure.reason, '加载模型目录失败'));
      }
    },
    [catalogReader],
  );

  useEffect(() => {
    currentFilters.current = filters;
    void loadData('filter');
    return catalogReader.invalidate;
  }, [catalogReader, filters, loadData]);

  function removeModel(rawModelId: string) {
    const withoutModel = (items: AdminModelItem[]) =>
      items.filter((item) => item.rawModelId !== rawModelId);
    setCatalog((current) => current && { ...current, items: withoutModel(current.items) });
    setFullItems((current) => current && withoutModel(current));
  }

  function setModelVisibility(rawModelId: string, userVisible: boolean) {
    const update = (items: AdminModelItem[]) =>
      items.map((item) =>
        item.rawModelId === rawModelId
          ? { ...item, policy: { ...item.policy, userVisible } }
          : item,
      );
    setFullItems((current) => current && update(current));
    setCatalog((current) => {
      if (!current) return current;
      const filter = current.filters.visibility;
      const matches = !filter || (filter === 'visible') === userVisible;
      return {
        ...current,
        items: matches
          ? update(current.items)
          : current.items.filter((item) => item.rawModelId !== rawModelId),
      };
    });
  }

  async function loadTemplatesOnly() {
    setTemplates(await adminApi.listTemplates());
  }

  return {
    catalog,
    fullItems,
    fullCatalogError,
    fullCatalogPending,
    platformDefaults,
    setPlatformDefaults,
    templates,
    loading,
    error,
    setError,
    catalogRefreshFailed,
    loadData,
    removeModel,
    setModelVisibility,
    loadTemplatesOnly,
  };
}

function useCatalogMutations({
  loadData,
  setError,
  setPlatformDefaults,
  setModelVisibility,
}: Pick<
  ReturnType<typeof useCatalogData>,
  'loadData' | 'setError' | 'setPlatformDefaults' | 'setModelVisibility'
>) {
  const [savingDefault, setSavingDefault] = useState(false);
  const [defaultError, setDefaultError] = useState<string | null>(null);
  const [pendingVisibility, setPendingVisibility] = useState<Set<string>>(new Set());

  async function handleQuickToggleVisibility(item: AdminModelItem) {
    const { rawModelId } = item;
    const userVisible = !item.policy.userVisible;
    if (pendingVisibility.has(rawModelId)) return;
    setError(null);
    setPendingVisibility((current) => new Set(current).add(rawModelId));
    try {
      await adminApi.updateModel({ rawModelId, userVisible });
    } catch (err) {
      setError(catalogErrorMessage(err, '切换可见性失败'));
      return;
    } finally {
      setPendingVisibility((current) => {
        const next = new Set(current);
        next.delete(rawModelId);
        return next;
      });
    }
    setModelVisibility(rawModelId, userVisible);
    void loadData('write');
  }

  async function handlePlatformDefaultChange(
    usage: PlatformDefaultUsage,
    rawModelId: string | null,
  ) {
    if (savingDefault) return false;
    setSavingDefault(true);
    setDefaultError(null);
    let result;
    try {
      result = await adminApi.setPlatformDefault(usage, rawModelId);
    } catch (err) {
      setDefaultError(catalogErrorMessage(err, '更新平台默认模型失败'));
      return false;
    } finally {
      setSavingDefault(false);
    }
    setPlatformDefaults(result.platformDefaults);
    void loadData('write');
    return true;
  }

  return {
    pendingVisibility,
    savingDefault,
    defaultError,
    handlePlatformDefaultChange,
    handleQuickToggleVisibility,
  };
}

interface CatalogFilterState {
  keyword: string;
  categoryFilter: Category | '';
  statusFilter: string;
  visibilityFilter: ModelCatalogFilters['visibility'] | '';
  missingChatContextOnly: boolean;
}

function CatalogFilters({
  filters,
  summary,
  missingCount,
  onChange,
  onRefresh,
  loading,
}: {
  filters: CatalogFilterState;
  summary: AdminCatalogSummary | undefined;
  missingCount: number;
  onChange: (change: Partial<CatalogFilterState>) => void;
  onRefresh: () => void;
  loading: boolean;
}) {
  const { keyword, categoryFilter, statusFilter, visibilityFilter, missingChatContextOnly } =
    filters;
  const status = (value: string) => onChange({ statusFilter: statusFilter === value ? '' : value });
  const stats = summary
    ? ([
        [
          `共 ${summary.totalModels}`,
          !statusFilter && !visibilityFilter && !missingChatContextOnly,
          () => onChange({ statusFilter: '', visibilityFilter: '', missingChatContextOnly: false }),
        ],
        [
          `已启用 ${summary.configuredEnabled}`,
          statusFilter === 'enabled',
          () => status('enabled'),
        ],
        [`待配路由 ${summary.pendingRoutes}`, statusFilter === 'pending', () => status('pending')],
        [
          `隐藏 ${summary.hiddenFromUsers}`,
          visibilityFilter === 'hidden',
          () => onChange({ visibilityFilter: visibilityFilter === 'hidden' ? '' : 'hidden' }),
        ],
      ] as const)
    : [];
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-44 flex-1">
          <Search
            aria-hidden="true"
            className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400"
          />
          <input
            type="search"
            aria-label="搜索模型"
            value={keyword}
            onChange={(event) => onChange({ keyword: event.target.value })}
            placeholder="搜索模型 ID、名称或供应商…"
            className="h-8 w-full rounded-md border border-slate-300 bg-white pr-2.5 pl-8 text-xs outline-none focus:border-indigo-500"
          />
        </label>
        <select
          aria-label="模型分类"
          value={categoryFilter}
          onChange={(event) => {
            const value = event.target.value as Category | '';
            onChange({
              categoryFilter: value,
              missingChatContextOnly: value && value !== 'chat' ? false : missingChatContextOnly,
            });
          }}
          className={selectClass}
        >
          <option value="">全部模态</option>
          {categories.map((value) => (
            <option key={value} value={value}>
              {MODEL_CATEGORY_LABELS[value]}
            </option>
          ))}
        </select>
        <select
          aria-label="路由状态"
          value={statusFilter}
          onChange={(event) => onChange({ statusFilter: event.target.value })}
          className={selectClass}
        >
          <option value="">全部路由状态</option>
          <option value="enabled">已启用路由</option>
          <option value="pending">待配置路由</option>
          <option value="disabled">已停用路由</option>
        </select>
        <select
          aria-label="可见性"
          value={visibilityFilter}
          onChange={(event) =>
            onChange({
              visibilityFilter: event.target.value as CatalogFilterState['visibilityFilter'],
            })
          }
          className={selectClass}
        >
          <option value="">全部可见性</option>
          <option value="visible">可见</option>
          <option value="hidden">已隐藏</option>
        </select>
        <button type="button" onClick={onRefresh} className={buttonClass}>
          <RefreshCw aria-hidden="true" className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />{' '}
          刷新
        </button>
      </div>
      {summary && (
        <div
          aria-label="目录统计"
          className="flex items-center gap-x-1 overflow-x-auto py-0.5 text-xs tabular-nums text-slate-500"
        >
          {[
            ...stats,
            ...(!categoryFilter || categoryFilter === 'chat'
              ? [
                  [
                    `缺上下文 ${missingCount}`,
                    missingChatContextOnly,
                    () => onChange({ missingChatContextOnly: !missingChatContextOnly }),
                  ] as const,
                ]
              : []),
          ].map(([label, pressed, onClick], index) => (
            <span key={index} className="inline-flex shrink-0 items-center gap-1">
              {index > 0 && <span aria-hidden="true">·</span>}
              <button
                type="button"
                aria-pressed={pressed}
                onClick={onClick}
                className={`cursor-pointer rounded px-1.5 py-0.5 whitespace-nowrap hover:bg-slate-100 focus-visible:outline-indigo-500 ${pressed ? 'bg-indigo-50 font-semibold text-indigo-800' : 'text-slate-600'}`}
              >
                {label}
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

interface CatalogTableProps {
  displayed: AdminModelItem[];
  selection: {
    selected: Set<string>;
    selectable: AdminModelItem[];
    targets: AdminModelItem[];
    missingChatItems: AdminModelItem[];
    ready: boolean;
  } | null;
  platformDefaults: AdminPlatformDefaultItem[] | null;
  mutations: ReturnType<typeof useCatalogMutations>;
  loading: boolean;
  showEmptyState: boolean;
  hasFilters: boolean;
  onSelectionChange: (selection: Set<string>) => void;
  onSelect: (rawModelId: string, checked: boolean) => void;
  onEdit: (item: AdminModelItem) => void;
  onOpenDialog: (dialog: ActiveDialog) => void;
}

function CatalogTable({
  displayed,
  selection,
  platformDefaults,
  mutations,
  loading,
  showEmptyState,
  hasFilters,
  onSelectionChange,
  onSelect,
  onEdit,
  onOpenDialog,
}: CatalogTableProps) {
  return (
    <>
      {selection && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-600">已选 {selection.targets.length} 条对话路由</span>
          {selection.missingChatItems.length > 0 && (
            <button
              type="button"
              disabled={!selection.ready}
              onClick={() =>
                onSelectionChange(
                  new Set(selection.missingChatItems.map((item) => item.rawModelId)),
                )
              }
              className={buttonClass}
            >
              选中当前缺上下文项
            </button>
          )}
          <button
            type="button"
            disabled={!selection.targets.length}
            onClick={() => onOpenDialog({ kind: 'batch-context' })}
            className={buttonClass}
          >
            批量设置上下文窗口 ({selection.targets.length})
          </button>
          {selection.targets.length > 0 && (
            <button
              type="button"
              onClick={() => onSelectionChange(new Set())}
              className={buttonClass}
            >
              清空勾选
            </button>
          )}
        </div>
      )}
      {displayed.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[40rem] table-fixed text-left">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
              <tr>
                {selection && (
                  <th scope="col" className="w-9 py-2 pl-3">
                    <input
                      type="checkbox"
                      aria-label="全选当前对话路由"
                      checked={
                        selection.selectable.length > 0 &&
                        selection.targets.length === selection.selectable.length
                      }
                      disabled={!selection.selectable.length}
                      onChange={(event) =>
                        onSelectionChange(
                          new Set(
                            event.target.checked
                              ? selection.selectable.map((item) => item.rawModelId)
                              : [],
                          ),
                        )
                      }
                      className={checkboxClass}
                    />
                  </th>
                )}
                <th scope="col" className="w-[38%] px-3 py-2">
                  模型
                </th>
                <th scope="col" className="px-3 py-2">
                  路由与能力
                </th>
                <th scope="col" className="w-28 px-3 py-2">
                  可见性
                </th>
                <th scope="col" className="w-32 px-3 py-2 text-right">
                  操作
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {displayed.map((item) => (
                <CatalogRow
                  key={item.rawModelId}
                  item={item}
                  platformDefaults={platformDefaults}
                  savingDefault={mutations.savingDefault}
                  visibilityPending={mutations.pendingVisibility.has(item.rawModelId)}
                  selected={selection?.selected.has(item.rawModelId)}
                  selectionDisabled={!selection?.ready}
                  onSelect={(checked) => onSelect(item.rawModelId, checked)}
                  onEdit={() => onEdit(item)}
                  onDelete={() => onOpenDialog({ kind: 'delete', item })}
                  onVisibility={() => void mutations.handleQuickToggleVisibility(item)}
                  onDefaultChange={mutations.handlePlatformDefaultChange}
                />
              ))}
            </tbody>
          </table>
        </div>
      ) : loading ? (
        <p role="status" className="py-8 text-center text-xs text-slate-500">
          正在加载模型目录…
        </p>
      ) : (
        showEmptyState && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white px-4 py-8 text-center text-xs text-slate-600">
            <p>{hasFilters ? '当前筛选没有匹配的模型。' : '暂无模型。'}</p>
            {!hasFilters && (
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenDialog({ kind: 'import' })}
                  className={buttonClass}
                >
                  从 OneLink 导入模型
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDialog({ kind: 'create' })}
                  className={buttonClass}
                >
                  手动新建模型
                </button>
              </div>
            )}
          </div>
        )
      )}
    </>
  );
}

export function ModelCatalogPage() {
  const [filters, setFilters] = useState<CatalogFilterState>({
    keyword: '',
    categoryFilter: '',
    statusFilter: '',
    visibilityFilter: '',
    missingChatContextOnly: false,
  });
  const { keyword, categoryFilter, statusFilter, visibilityFilter, missingChatContextOnly } =
    filters;
  const requestFilters = useMemo(
    () => ({
      q: keyword.trim() || undefined,
      category: categoryFilter || undefined,
      status: statusFilter || undefined,
      visibility: visibilityFilter || undefined,
    }),
    [keyword, categoryFilter, statusFilter, visibilityFilter],
  );
  const data = useCatalogData(requestFilters);
  const { catalog, fullItems, platformDefaults, loading, error, loadData } = data;
  const [activeDialog, setActiveDialog] = useState<ActiveDialog>(null);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const mutations = useCatalogMutations(data);
  const [probeBanner, setProbeBanner] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const items = catalog?.items ?? emptyItems;
  const missingChatItems = items.filter(isChatRouteMissingContextWindow);
  const displayed = missingChatContextOnly ? missingChatItems : items;
  const batchMode = categoryFilter === 'chat' || missingChatContextOnly;
  const hasCurrentCatalog = catalog?.filters === requestFilters;
  const batchReady = batchMode && hasCurrentCatalog;
  const selectable = batchReady ? displayed.filter((item) => item.chatRoute !== null) : [];
  const targets = selectable.filter((item) => selected.has(item.rawModelId));
  const editingModel =
    editingModelId &&
    (items.find((item) => item.rawModelId === editingModelId) ??
      fullItems?.find((item) => item.rawModelId === editingModelId));
  const hasFilters = Object.values(requestFilters).some(Boolean) || missingChatContextOnly;

  function closeDialog() {
    setActiveDialog(null);
  }

  function finishWrite(message: string) {
    setProbeBanner(message);
    void loadData('write');
  }

  function finishDialogWrite(message: string) {
    closeDialog();
    finishWrite(message);
  }

  function selectModel(rawModelId: string, checked: boolean) {
    if (!batchReady) return;
    const next = new Set(selected);
    if (checked) next.add(rawModelId);
    else next.delete(rawModelId);
    setSelected(next);
    if (activeDialog?.kind === 'batch-context' && next.size === 0) closeDialog();
  }

  const catalogRefreshAlert = data.catalogRefreshFailed && (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
    >
      <span>写入已生效，但目录刷新失败，请点击刷新</span>
      <button
        type="button"
        onClick={() => void loadData()}
        className="cursor-pointer rounded font-medium underline focus-visible:outline-indigo-500"
      >
        刷新
      </button>
    </div>
  );
  const banner = probeBanner && (
    <div
      role="status"
      className="flex h-7 min-w-0 items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
    >
      <span className="min-w-0 truncate" title={probeBanner}>
        {probeBanner}
      </span>
      <button
        type="button"
        aria-label="关闭提示"
        onClick={() => setProbeBanner(null)}
        className="cursor-pointer rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-indigo-500"
      >
        <X className="size-4" />
      </button>
    </div>
  );

  return (
    <div className="space-y-3.5">
      <header className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap">
        <h1 className="shrink-0 text-lg font-semibold text-slate-900">模型目录</h1>
        <div className="order-last min-w-0 basis-full empty:hidden sm:order-none sm:flex-1 sm:basis-0">
          {activeDialog?.kind !== 'import' && banner}
        </div>
        <div className="ml-auto flex shrink-0 flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setActiveDialog({ kind: 'import' })}
            className={buttonClass}
          >
            OneLink 导入
          </button>
          <button
            type="button"
            onClick={() => setActiveDialog({ kind: 'create' })}
            className="cursor-pointer rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 focus-visible:outline-indigo-500"
          >
            + 新建模型
          </button>
          <CatalogMenu
            label="更多目录操作"
            items={[
              {
                label: '批量导入/导出路由 JSON',
                onSelect: () => setActiveDialog({ kind: 'batch' }),
              },
            ]}
          />
        </div>
      </header>
      <PlatformDefaultsCard
        items={fullItems}
        platformDefaults={platformDefaults}
        candidatesError={data.fullCatalogError}
        saving={mutations.savingDefault}
        error={mutations.defaultError}
        onChange={mutations.handlePlatformDefaultChange}
      />
      {!editingModel && activeDialog?.kind !== 'import' && catalogRefreshAlert}
      {error && (
        <p
          role="alert"
          className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {error}
        </p>
      )}
      <CatalogFilters
        filters={filters}
        summary={hasCurrentCatalog ? catalog?.summary : undefined}
        missingCount={missingChatItems.length}
        loading={loading}
        onChange={(change) => {
          setFilters((current) => ({ ...current, ...change }));
          setSelected(new Set());
        }}
        onRefresh={() => void loadData()}
      />
      <CatalogTable
        displayed={displayed}
        selection={
          batchMode ? { selected, selectable, targets, missingChatItems, ready: batchReady } : null
        }
        platformDefaults={platformDefaults}
        mutations={mutations}
        loading={loading}
        showEmptyState={hasCurrentCatalog && error === null && !data.catalogRefreshFailed}
        hasFilters={hasFilters}
        onSelectionChange={setSelected}
        onSelect={selectModel}
        onEdit={(item) => setEditingModelId(item.rawModelId)}
        onOpenDialog={setActiveDialog}
      />
      {activeDialog?.kind === 'import' && (
        <OneLinkImportModal
          categories={data.templates.categories}
          probeBanner={banner}
          catalogRefreshAlert={catalogRefreshAlert}
          onClose={closeDialog}
          onProbed={finishWrite}
          onImported={finishDialogWrite}
        />
      )}
      {activeDialog?.kind === 'create' && (
        <CreateModelModal
          categories={data.templates.categories}
          onClose={closeDialog}
          onCreated={(rawModelId, openDrawer) => {
            if (openDrawer) setEditingModelId(rawModelId);
            finishDialogWrite(`已新建平台模型 ${rawModelId}（默认隐藏）`);
          }}
        />
      )}
      {activeDialog?.kind === 'batch' && (
        <BatchRoutesJsonModal
          fullItems={fullItems}
          fullCatalogPending={data.fullCatalogPending}
          fullCatalogError={data.fullCatalogError}
          onClose={closeDialog}
          onPublished={finishDialogWrite}
        />
      )}
      {activeDialog?.kind === 'batch-context' && (
        <BatchChatContextModal
          targets={targets}
          onClose={closeDialog}
          onRemoveTarget={(id) => selectModel(id, false)}
          onPublished={(message) => {
            setSelected(new Set());
            finishDialogWrite(message);
          }}
        />
      )}
      {activeDialog?.kind === 'delete' && (
        <DeleteModelDialog
          item={activeDialog.item}
          onClose={closeDialog}
          onDeleted={({ rawModelId, deletedRoutesCount }) => {
            data.removeModel(rawModelId);
            if (editingModelId === rawModelId) setEditingModelId(null);
            finishDialogWrite(`已删除 ${rawModelId}（同步删除 ${deletedRoutesCount} 条路由）`);
          }}
        />
      )}
      {editingModel && (
        <RouteEditorDrawer
          key={editingModel.rawModelId}
          model={editingModel}
          templates={data.templates.items}
          drivers={data.templates.drivers}
          categories={data.templates.categories}
          catalogRefreshAlert={catalogRefreshAlert}
          onClose={() => setEditingModelId(null)}
          onSaved={() => void loadData('write')}
          onTemplateSaved={data.loadTemplatesOnly}
        />
      )}
    </div>
  );
}
