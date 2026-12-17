import { useState } from 'react';
import { adminApi } from '../api';
import type { Category, DiscoveryCandidateItem, MediaProtocol, RouteTemplateItem } from '../types';
import { templatesForModels } from './mediaProtocols';
import { catalogErrorMessage } from './CreateModelModal';
import { MODEL_CATEGORY_LABELS } from './PlatformDefaultsCard';
import { OPERATION_LABELS } from './providerOperations';

type CandidateStateTab = DiscoveryCandidateItem['importState'] | 'all';

const STATE_TABS: readonly { value: CandidateStateTab; label: string }[] = [
  { value: 'new', label: '待导入' },
  { value: 'ignored', label: '已忽略' },
  { value: 'existing', label: '已入库' },
  { value: 'all', label: '全部' },
];

interface OneLinkCandidatesPanelProps {
  candidates: DiscoveryCandidateItem[];
  cacheError: string | null;
  categories: Category[];
  templates: RouteTemplateItem[];
  mediaProtocols?: MediaProtocol[];
  busy: boolean;
  onActionDone: (message: string, importedSingleModelId?: string) => Promise<void>;
  onOpenModel?: (rawModelId: string) => void;
  onError: (message: string) => void;
}

function candidateDescription(candidate: DiscoveryCandidateItem): string {
  const { description } = candidate.supplierMetadata;
  return typeof description === 'string' ? description : '';
}

export function OneLinkCandidatesPanel({
  candidates,
  cacheError,
  categories,
  templates: allTemplates,
  mediaProtocols,
  busy,
  onActionDone,
  onOpenModel,
  onError,
}: OneLinkCandidatesPanelProps) {
  const [stateTab, setStateTab] = useState<CandidateStateTab>('new');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [overrides, setOverrides] = useState<Map<string, Category | ''>>(() => new Map());
  const [applyTemplateId, setApplyTemplateId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const query = search.trim().toLowerCase();
  const visible = candidates.filter((item) => {
    if (stateTab !== 'all' && item.importState !== stateTab) return false;
    const effectiveCat = overrides.get(item.rawModelId) ?? item.suggestedCategory ?? '';
    if (categoryFilter === 'unclassified' && effectiveCat !== '') return false;
    if (
      categoryFilter !== 'all' &&
      categoryFilter !== 'unclassified' &&
      effectiveCat !== categoryFilter
    ) {
      return false;
    }
    if (!query) return true;
    return [item.rawModelId, item.suggestedVendor, candidateDescription(item)].some((text) =>
      text?.toLowerCase().includes(query),
    );
  });

  const selectedItems = candidates.filter((item) => selectedIds.has(item.rawModelId));
  const selectedImportable = selectedItems.filter((item) => item.importState !== 'existing');
  const templates = templatesForModels(allTemplates, mediaProtocols, selectedImportable);
  const tpl = templates.find((item) => item.id === applyTemplateId);
  const selectedNew = selectedItems.filter((item) => item.importState === 'new');
  const selectedIgnored = selectedItems.filter((item) => item.importState === 'ignored');
  const working = busy || submitting;

  async function handleImport() {
    if (working || selectedImportable.length === 0) return;
    setSubmitting(true);
    try {
      const payload = selectedImportable.map(
        ({ rawModelId, suggestedVendor, suggestedCategory, supplierMetadata }) => ({
          rawModelId,
          vendorLabel: suggestedVendor,
          category: (overrides.get(rawModelId) ?? suggestedCategory) || null,
          supplierMetadata,
        }),
      );
      const importRes = await adminApi.importModels(payload);
      setSelectedIds(new Set());
      if (!tpl) {
        const singleImportedId =
          importRes.imported === 1 && payload.length === 1 ? payload[0]?.rawModelId : undefined;
        await onActionDone(
          `已导入 ${importRes.imported} 个模型（默认隐藏；跳过已存在 ${importRes.skipped} 个）`,
          singleImportedId,
        );
        return;
      }
      if (importRes.skipped > 0) {
        await onActionDone(
          `已导入 ${importRes.imported} 个模型，跳过已存在 ${importRes.skipped} 个。本批未套用「${tpl.label}」，请在已入库列表中核对路由。`,
        );
        return;
      }
      try {
        const routes = payload.map((item) => ({
          ...structuredClone(tpl.routeTemplate),
          rawModelId: item.rawModelId,
        }));
        const routeRes = await adminApi.publishBatchRoutes(
          routes,
          `导入 OneLink 候选并套用模板 ${tpl.templateKey}`,
        );
        await onActionDone(
          `已导入 ${importRes.imported} 个模型并套用「${tpl.label}」（新增路由 ${routeRes.inserted}，更新 ${routeRes.updated}）`,
        );
      } catch (routeErr) {
        await onActionDone(
          `已导入 ${importRes.imported} 个模型，但套用「${tpl.label}」失败（${catalogErrorMessage(routeErr, '路由校验未通过')}），请在已入库列表中补配`,
        );
      }
    } catch (err) {
      onError(catalogErrorMessage(err, '导入候选模型失败'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleIgnore(rawModelIds: string[]) {
    if (working || rawModelIds.length === 0) return;
    setSubmitting(true);
    try {
      const res = await adminApi.ignoreOneLinkCandidates(rawModelIds);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of rawModelIds) next.delete(id);
        return next;
      });
      await onActionDone(`已忽略 ${res.ignored} 个候选模型`);
    } catch (err) {
      onError(catalogErrorMessage(err, '忽略候选模型失败'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUnignore(rawModelIds: string[]) {
    if (working || rawModelIds.length === 0) return;
    setSubmitting(true);
    try {
      const res = await adminApi.unignoreOneLinkCandidates(rawModelIds);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of rawModelIds) next.delete(id);
        return next;
      });
      await onActionDone(`已恢复 ${res.removed} 个候选回待导入列表`);
    } catch (err) {
      onError(catalogErrorMessage(err, '恢复候选模型失败'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {STATE_TABS.map(({ value, label }) => {
            const count =
              value === 'all'
                ? candidates.length
                : candidates.filter((item) => item.importState === value).length;
            const active = stateTab === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => setStateTab(value)}
                className={`px-2.5 py-1 rounded-lg border font-medium tabular-nums cursor-pointer ${
                  active
                    ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="按建议分类筛选候选"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
          >
            <option value="all">全部模态</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {MODEL_CATEGORY_LABELS[cat]}
              </option>
            ))}
            <option value="unclassified">未分类</option>
          </select>
          <input
            type="search"
            aria-label="搜索候选模型"
            placeholder="搜索模型 ID / 厂商…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      {/* Unified Batch Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={working}
            onClick={() =>
              setSelectedIds(
                new Set([
                  ...selectedIds,
                  ...visible
                    .filter((item) => item.importState !== 'existing')
                    .map((item) => item.rawModelId),
                ]),
              )
            }
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            全选当前候选
          </button>
          {selectedIds.size > 0 && (
            <button
              type="button"
              disabled={working}
              onClick={() => setSelectedIds(new Set())}
              className="rounded-md px-2 py-1 text-slate-500 hover:text-slate-800 cursor-pointer tabular-nums"
            >
              清空 ({selectedIds.size})
            </button>
          )}
          {selectedNew.length > 0 && (
            <button
              type="button"
              disabled={working}
              onClick={() => void handleIgnore(selectedNew.map((i) => i.rawModelId))}
              className="rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 px-2.5 py-1 font-medium cursor-pointer"
            >
              忽略所选 ({selectedNew.length})
            </button>
          )}
          {selectedIgnored.length > 0 && (
            <button
              type="button"
              disabled={working}
              onClick={() => void handleUnignore(selectedIgnored.map((i) => i.rawModelId))}
              className="rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 px-2.5 py-1 font-medium cursor-pointer"
            >
              恢复候选 ({selectedIgnored.length})
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="导入并套用快捷模板"
            value={tpl?.id ?? ''}
            disabled={working}
            onChange={(e) => setApplyTemplateId(e.target.value)}
            className="max-w-56 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs"
          >
            <option value="">仅导入（不套用模板）</option>
            {templates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                套用：[{OPERATION_LABELS[tpl.operation]}] {tpl.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={working || selectedImportable.length === 0}
            onClick={() => void handleImport()}
            className="rounded-md bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white px-3 py-1 font-medium cursor-pointer tabular-nums"
          >
            {submitting ? '导入中…' : `导入所选 (${selectedImportable.length})`}
          </button>
        </div>
      </div>

      {/* Candidate List */}
      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
        {cacheError && (
          <p role="alert" className="bg-rose-50 px-3.5 py-2.5 text-rose-700">
            {cacheError}
          </p>
        )}
        {visible.length === 0
          ? !cacheError && (
              <div className="py-10 text-center text-slate-400">
                {candidates.length === 0
                  ? '暂无探测缓存，请先在上方点击同步。'
                  : '当前筛选无候选模型。'}
              </div>
            )
          : visible.map((item) => {
              const description = candidateDescription(item);
              const checked = selectedIds.has(item.rawModelId);
              return (
                <div
                  key={item.rawModelId}
                  className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50"
                >
                  <label className="flex min-w-0 flex-1 items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      aria-label={`选择候选 ${item.rawModelId}`}
                      checked={checked}
                      disabled={working || item.importState === 'existing'}
                      onChange={(e) => {
                        const next = new Set(selectedIds);
                        if (e.target.checked) next.add(item.rawModelId);
                        else next.delete(item.rawModelId);
                        setSelectedIds(next);
                      }}
                      className="mt-0.5 size-4 accent-indigo-600"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="font-mono font-semibold text-slate-900 truncate"
                          title={item.rawModelId}
                        >
                          {item.rawModelId}
                        </span>
                        {item.suggestedVendor && (
                          <span className="text-[11px] text-slate-500 shrink-0">
                            {item.suggestedVendor}
                          </span>
                        )}
                        {stateTab === 'all' && item.importState !== 'new' && (
                          <span className="text-[11px] text-slate-400 shrink-0">
                            {item.importState === 'ignored' ? '已忽略' : '已入库'}
                          </span>
                        )}
                      </div>
                      {description && (
                        <p className="text-slate-500 truncate mt-0.5" title={description}>
                          {description}
                        </p>
                      )}
                    </div>
                  </label>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label={`${item.rawModelId} 模型分类`}
                      value={overrides.get(item.rawModelId) ?? item.suggestedCategory ?? ''}
                      disabled={working || item.importState === 'existing'}
                      onChange={(e) =>
                        setOverrides((prev) =>
                          new Map(prev).set(item.rawModelId, e.target.value as Category | ''),
                        )
                      }
                      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      <option value="">未分类</option>
                      {categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {MODEL_CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </select>

                    {item.importState === 'new' && (
                      <button
                        type="button"
                        disabled={working}
                        onClick={() => void handleIgnore([item.rawModelId])}
                        className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        忽略
                      </button>
                    )}
                    {item.importState === 'ignored' && (
                      <button
                        type="button"
                        disabled={working}
                        onClick={() => void handleUnignore([item.rawModelId])}
                        className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        恢复候选
                      </button>
                    )}
                    {item.importState === 'existing' && onOpenModel && (
                      <button
                        type="button"
                        disabled={working}
                        onClick={() => onOpenModel(item.rawModelId)}
                        className="px-2.5 py-1 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                      >
                        编辑
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
      </div>
    </div>
  );
}
