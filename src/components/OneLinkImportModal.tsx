import { ChevronDown, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { adminApi, CODE_LABELS } from '../api';
import type { Category, DiscoveryCandidateItem, ProbeStatus } from '../types';
import { MODEL_CATEGORY_LABELS } from './PlatformDefaultsCard';
import { catalogErrorMessage, useCatalogDialog } from './CreateModelModal';

interface OneLinkImportModalProps {
  categories: Category[];
  probeBanner: ReactNode;
  catalogRefreshAlert: ReactNode;
  onClose: () => void;
  onProbed: (message: string) => void;
  onImported: (message: string) => void;
}

type ProbeInput = Parameters<typeof adminApi.discoverOneLink>[0];
type ProbeInfo = Pick<
  ProbeStatus,
  | 'hasSavedKey'
  | 'maskedHint'
  | 'lastProbedAt'
  | 'lastProbeStatus'
  | 'lastProbeCount'
  | 'lastProbeError'
>;
type CandidateTab = DiscoveryCandidateItem['importState'] | 'all';

interface CandidateSelection {
  items: DiscoveryCandidateItem[];
  tab: CandidateTab;
  search: string;
  ids: Set<string>;
  overrides: Map<string, Category | ''>;
}

const buttonClass =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50';
const inputClass =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-slate-800 outline-none focus:border-indigo-500';
const candidateTabs = [
  ['new', '待导入'],
  ['existing', '已入库'],
  ['ignored', '已忽略'],
  ['all', '全部'],
] as const;

function selectNewCandidates(items: DiscoveryCandidateItem[]): CandidateSelection {
  const ids = new Set(
    items.filter((item) => item.importState === 'new').map((item) => item.rawModelId),
  );
  return { items, ids, tab: ids.size > 0 ? 'new' : 'all', search: '', overrides: new Map() };
}

function candidateDescription(candidate: DiscoveryCandidateItem) {
  const { description } = candidate.supplierMetadata;
  return typeof description === 'string' ? description : '';
}

interface CandidatePickerProps {
  categories: Category[];
  selection: CandidateSelection;
  disabled: boolean;
  onChange: (selection: CandidateSelection) => void;
}

function CandidatePicker({ categories, selection, disabled, onChange }: CandidatePickerProps) {
  const { items, tab, search, ids, overrides } = selection;
  const query = search.trim().toLowerCase();
  const visible = items.filter(
    (item) =>
      (tab === 'all' || item.importState === tab) &&
      [item.rawModelId, item.suggestedVendor, candidateDescription(item)].some((text) =>
        text?.toLowerCase().includes(query),
      ),
  );

  return (
    <fieldset disabled={disabled} className="min-h-0 min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {candidateTabs.map(([value, label]) => {
            const count =
              value === 'all'
                ? items.length
                : items.filter((item) => item.importState === value).length;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={tab === value}
                onClick={() => onChange({ ...selection, tab: value })}
                className={
                  buttonClass +
                  (tab === value ? ' border-indigo-200 bg-indigo-50 text-indigo-700' : '')
                }
              >
                {label} ({count})
              </button>
            );
          })}
        </div>
        <input
          type="search"
          aria-label="搜索候选模型"
          placeholder="搜索候选模型…"
          value={search}
          onChange={(event) => onChange({ ...selection, search: event.target.value })}
          className={inputClass}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() =>
            onChange({
              ...selection,
              ids: new Set([
                ...ids,
                ...visible
                  .filter((item) => item.importState !== 'existing')
                  .map((item) => item.rawModelId),
              ]),
            })
          }
          className={buttonClass}
        >
          全选当前候选
        </button>
        <button
          type="button"
          onClick={() => onChange({ ...selection, ids: new Set() })}
          className={buttonClass}
        >
          清空勾选
        </button>
      </div>
      <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto border-y border-slate-200">
        {visible.length === 0 && (
          <p className="py-6 text-center text-slate-500">当前筛选没有候选模型</p>
        )}
        {visible.map((item) => {
          const { rawModelId, importState, suggestedCategory, suggestedVendor } = item;
          const description = candidateDescription(item);
          const label = [
            suggestedVendor,
            importState === 'ignored' ? '曾删除忽略' : '',
            importState === 'existing' ? '已入库' : '',
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <div
              key={rawModelId}
              className="flex items-center justify-between gap-3 py-2 hover:bg-slate-50"
            >
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  aria-label={`选择 ${rawModelId}`}
                  checked={ids.has(rawModelId)}
                  onChange={(event) => {
                    const next = new Set(ids);
                    if (event.target.checked) next.add(rawModelId);
                    else next.delete(rawModelId);
                    onChange({ ...selection, ids: next });
                  }}
                  className="mt-0.5 size-4 accent-indigo-600 focus-visible:outline-indigo-500"
                />
                <span className="min-w-0">
                  <span
                    className="block truncate font-mono font-semibold text-slate-900"
                    title={rawModelId}
                  >
                    {rawModelId}
                  </span>
                  {label && (
                    <span className="block truncate text-slate-600" title={label}>
                      {label}
                    </span>
                  )}
                  {description && (
                    <span className="block truncate text-slate-500" title={description}>
                      {description}
                    </span>
                  )}
                </span>
              </label>
              <select
                aria-label={`${rawModelId} 模型分类`}
                value={overrides.get(rawModelId) ?? suggestedCategory ?? ''}
                onChange={(event) =>
                  onChange({
                    ...selection,
                    overrides: new Map(overrides).set(
                      rawModelId,
                      event.target.value as Category | '',
                    ),
                  })
                }
                className={inputClass + ' shrink-0 cursor-pointer'}
              >
                <option value="">未分类</option>
                {categories.map((category) => (
                  <option key={category} value={category}>
                    {MODEL_CATEGORY_LABELS[category]}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

function probeFailureReason(code: string | null) {
  if (!code?.trim()) return '上游服务异常';
  return Object.hasOwn(CODE_LABELS, code) ? CODE_LABELS[code] : code;
}

function recentProbeSummary(probe: ProbeInfo | null) {
  if (!probe?.lastProbedAt) return null;
  const lastProbeTime = new Date(probe.lastProbedAt).toLocaleString('zh-CN');
  const result =
    probe.lastProbeStatus === 'connected'
      ? `成功 · ${probe.lastProbeCount ?? 0} 个模型`
      : probe.lastProbeStatus === 'failed'
        ? `失败 · ${probeFailureReason(probe.lastProbeError)}`
        : null;
  return [`最近探测 ${lastProbeTime}`, result].filter(Boolean).join(' · ');
}

interface ProbeControlsProps {
  probe: ProbeInfo | null;
  expanded: boolean;
  busy: boolean;
  onToggleNewKey: () => void;
  onDiscover: (input: ProbeInput) => Promise<boolean>;
  onClear: () => Promise<void>;
}

function ProbeControls({
  probe,
  expanded,
  busy,
  onToggleNewKey,
  onDiscover,
  onClear,
}: ProbeControlsProps) {
  const [apiKey, setApiKey] = useState('');
  const [saveKey, setSaveKey] = useState(false);
  const recentProbe = recentProbeSummary(probe);
  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!apiKey.trim() || busy) return;
    if (await onDiscover({ apiKey: apiKey.trim(), saveKey })) setApiKey('');
  }

  return (
    <div className="space-y-2 border-b border-slate-200 pb-3">
      {probe?.hasSavedKey && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void onDiscover({})}
            className={buttonClass}
          >
            <RefreshCw aria-hidden="true" className="mr-1 inline size-3.5" />
            用已存 Key 刷新探测
          </button>
          {probe.maskedHint && (
            <span className="max-w-40 truncate font-mono text-slate-600" title={probe.maskedHint}>
              {probe.maskedHint}
            </span>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void onClear()}
            className={buttonClass}
          >
            清除已保存的 Key
          </button>
        </div>
      )}
      {recentProbe && (
        <p className="truncate text-slate-600" title={recentProbe}>
          {recentProbe}
        </p>
      )}
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="onelink-new-key"
        disabled={busy}
        onClick={onToggleNewKey}
        className="inline-flex items-center gap-1.5 rounded px-1 py-1 font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-indigo-500 enabled:cursor-pointer"
      >
        <ChevronDown aria-hidden="true" className={expanded ? 'size-3.5' : 'size-3.5 -rotate-90'} />
        使用新 API Key 探测
      </button>
      {expanded && (
        <form
          id="onelink-new-key"
          onSubmit={(event) => void handleSubmit(event)}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            type="password"
            aria-label="OneLink API Key"
            placeholder="输入 OneLink API Key"
            autoComplete="off"
            value={apiKey}
            disabled={busy}
            onChange={(event) => setApiKey(event.target.value)}
            className={inputClass + ' min-w-44 flex-1 font-mono'}
          />
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
            <input
              type="checkbox"
              checked={saveKey}
              disabled={busy}
              onChange={(event) => setSaveKey(event.target.checked)}
              className="size-4 accent-indigo-600 focus-visible:outline-indigo-500"
            />
            加密保存 Key
          </label>
          <button type="submit" disabled={busy || !apiKey.trim()} className={buttonClass}>
            探测模型
          </button>
        </form>
      )}
    </div>
  );
}

export function OneLinkImportModal({
  categories,
  probeBanner,
  catalogRefreshAlert,
  onClose,
  onProbed,
  onImported,
}: OneLinkImportModalProps) {
  const [probe, setProbe] = useState<ProbeInfo | null>(null);
  const [selection, setSelection] = useState<CandidateSelection | null>(null);
  const [showNewKey, setShowNewKey] = useState<boolean | null>(null);
  const [operation, setOperation] = useState<'probe' | 'clear' | 'import' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [cacheError, setCacheError] = useState<string | null>(null);
  const active = useRef(false);
  const statusRequest = useRef(0);
  const cacheRequest = useRef(0);

  const readProbeStatus = useCallback(async () => {
    const id = ++statusRequest.current;
    try {
      const result = await adminApi.getProbeStatus();
      if (!active.current || id !== statusRequest.current) return;
      setProbe(result);
      setStatusError(null);
    } catch (err) {
      if (!active.current || id !== statusRequest.current) return;
      setStatusError(catalogErrorMessage(err, '读取 OneLink 探测状态失败'));
    }
  }, []);

  useEffect(() => {
    active.current = true;
    const id = ++cacheRequest.current;
    void adminApi.listDiscoveryCandidates().then(
      ({ candidates }) => {
        if (active.current && id === cacheRequest.current)
          setSelection(selectNewCandidates(candidates));
      },
      (err: unknown) => {
        if (active.current && id === cacheRequest.current) {
          setCacheError(catalogErrorMessage(err, '读取探测缓存失败'));
        }
      },
    );
    void readProbeStatus();
    return () => {
      active.current = false;
    };
  }, [readProbeStatus]);

  async function discover(input: ProbeInput) {
    if (operation) return false;
    setOperation('probe');
    setError(null);
    let result;
    try {
      result = await adminApi.discoverOneLink(input);
    } catch (err) {
      if (active.current) setError(catalogErrorMessage(err, 'OneLink 探测请求失败'));
      return false;
    } finally {
      if (active.current) setOperation(null);
    }
    if (!active.current) return false;
    if (result.status !== 'connected') {
      setError(`OneLink 探测失败：${probeFailureReason(result.error)}`);
      setProbe((current) => ({
        hasSavedKey: current?.hasSavedKey === true,
        maskedHint: current?.maskedHint ?? null,
        lastProbedAt: result.checkedAt,
        lastProbeStatus: 'failed',
        lastProbeCount: null,
        lastProbeError: result.error,
      }));
      void readProbeStatus();
      return false;
    }

    // The discovery response is newer than the cached candidates requested when opening.
    cacheRequest.current += 1;
    setSelection(selectNewCandidates(result.candidates));
    setCacheError(null);
    setShowNewKey(null);
    setProbe((current) => ({
      hasSavedKey: current?.hasSavedKey === true || result.savedKey,
      maskedHint: result.savedKey ? null : (current?.maskedHint ?? null),
      lastProbedAt: result.checkedAt,
      lastProbeStatus: 'connected',
      lastProbeCount: result.discoveredCount,
      lastProbeError: null,
    }));
    onProbed(
      `OneLink 探测完成：共发现 ${result.discoveredCount} 个模型（待导入 ${result.newCount} · 已入库 ${result.existingCount} · 已忽略 ${result.ignoredCount}）${result.savedKey ? '，探测 Key 已加密保存' : ''}`,
    );
    void readProbeStatus();
    return true;
  }

  async function clearKey() {
    if (operation) return;
    setOperation('clear');
    setError(null);
    try {
      await adminApi.clearProbeKey();
    } catch (err) {
      if (active.current) setError(catalogErrorMessage(err, '清除探测 Key 失败'));
      return;
    } finally {
      if (active.current) setOperation(null);
    }
    if (!active.current) return;
    setShowNewKey(null);
    setProbe((current) => current && { ...current, hasSavedKey: false, maskedHint: null });
    onProbed('已清除服务端保存的加密探测 Key');
    void readProbeStatus();
  }

  async function importSelection() {
    if (operation || !selection?.ids.size) return;
    setOperation('import');
    setError(null);
    const payload = selection.items
      .filter((item) => selection.ids.has(item.rawModelId))
      .map(({ rawModelId, suggestedVendor, suggestedCategory, supplierMetadata }) => ({
        rawModelId,
        vendorLabel: suggestedVendor,
        category: (selection.overrides.get(rawModelId) ?? suggestedCategory) || null,
        supplierMetadata,
      }));
    let result;
    try {
      result = await adminApi.importModels(payload);
    } catch (err) {
      if (active.current) setError(catalogErrorMessage(err, '批量导入模型失败'));
      return;
    } finally {
      if (active.current) setOperation(null);
    }
    if (active.current) {
      onImported(
        `已导入 ${result.imported} 个模型（默认隐藏，待配置并启用路由后上架；跳过已存在 ${result.skipped} 个）`,
      );
    }
  }

  const expanded = showNewKey ?? (!probe?.hasSavedKey || !selection?.items.length);
  const errorMessage = [error, statusError, cacheError].filter(Boolean).join(' · ');
  const selectedCount = selection?.ids.size ?? 0;
  const busy = operation !== null;
  const dialogProps = useCatalogDialog('model-import-title', onClose, busy, 'max-w-4xl space-y-3');

  return (
    <dialog {...dialogProps}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="model-import-title" className="text-base font-semibold text-slate-900">
            OneLink 导入
          </h2>
          <p className="mt-1 text-slate-600">导入的模型默认隐藏。请先发布并启用路由，再上架。</p>
        </div>
        <button
          type="button"
          aria-label="关闭"
          disabled={busy}
          onClick={onClose}
          className={buttonClass}
        >
          <X className="size-4" />
        </button>
      </div>
      <ProbeControls
        probe={probe}
        expanded={expanded}
        busy={busy}
        onToggleNewKey={() => setShowNewKey(!expanded)}
        onDiscover={discover}
        onClear={clearKey}
      />
      {errorMessage && (
        <p
          role="alert"
          className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700"
        >
          {errorMessage}
        </p>
      )}
      {probeBanner}
      {catalogRefreshAlert}
      {selection && selection.items.length > 0 ? (
        <CandidatePicker
          categories={categories}
          selection={selection}
          disabled={busy}
          onChange={setSelection}
        />
      ) : (
        !cacheError && (
          <p role="status" className="py-4 text-center text-slate-500">
            {selection ? '暂无候选模型，请先探测。' : '正在加载候选模型…'}
          </p>
        )
      )}
      <div className="flex items-center justify-end gap-2">
        {operation === 'probe' && (
          <span role="status" className="text-slate-600">
            正在探测 OneLink…
          </span>
        )}
        {operation === 'clear' && (
          <span role="status" className="text-slate-600">
            正在清除已保存的 Key…
          </span>
        )}
        <button type="button" disabled={busy} onClick={onClose} className={buttonClass}>
          取消
        </button>
        <button
          type="button"
          disabled={busy || selectedCount === 0}
          onClick={() => void importSelection()}
          className="rounded-md bg-indigo-600 px-3.5 py-1.5 font-medium text-white hover:bg-indigo-700 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50"
        >
          {operation === 'import' ? '正在导入…' : `导入所选 (${selectedCount})`}
        </button>
      </div>
    </dialog>
  );
}
