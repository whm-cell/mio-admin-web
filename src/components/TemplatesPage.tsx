import { Code2, Plus, RefreshCw, Sliders, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { adminApi, parseRouteJson } from '../api';
import { useModelWorkspaceStore } from './modelWorkspaceStore';
import type { ModelWorkspaceStore } from './modelWorkspaceStore';
import { PROVIDER_OPERATIONS } from '../types';
import type {
  MediaProtocol,
  ProviderOperation,
  RouteTemplateItem,
  RouteTemplateUiHints,
  TemplatesListResponse,
} from '../types';
import { formatContextWindowTokens, readChatContextWindow } from './chatContextWindow';
import { normalizeInputFormats } from './inputMediaFormats';
import { normalizeImageRouteDraft } from './ImageRouteForm';
import { deriveMatrixBounds, readResolutionMatrix } from './ImageResolutionMatrixEditor';
import { CatalogMenu } from './PlatformDefaultsCard';
import { OPERATION_LABELS } from './providerOperations';
import type { RouteDraft } from './routeFormHelpers';
import { createScaffoldRoute, imageRouteChoices, splitCsvTokens } from './routeFormHelpers';
import { RouteModalityForm } from './RouteModalityForm';
import { ProtocolPaths } from './MediaProtocolSummary';
import { matchesProtocol } from './mediaProtocols';

type ModalityFilter = 'all' | 'chat' | 'image' | 'video' | 'voice';

const MODALITY_TABS: readonly { key: ModalityFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'chat', label: '对话' },
  { key: 'image', label: '图片' },
  { key: 'video', label: '视频' },
  { key: 'voice', label: '语音' },
];

function matchesModality(operation: ProviderOperation, filter: ModalityFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'chat') return operation === 'chat';
  if (filter === 'image') return operation === 'image.generate';
  if (filter === 'video') return operation === 'video.generate';
  return operation.startsWith('audio.');
}

interface TemplateModalProps {
  source?: RouteTemplateItem;
  mediaProtocols?: MediaProtocol[];
  copy?: boolean;
  drivers: TemplatesListResponse['drivers'];
  onClose: () => void;
  onSaved: (notice: string) => Promise<void>;
}

function TemplateFormModal({
  source,
  mediaProtocols,
  copy = false,
  drivers,
  onClose,
  onSaved,
}: TemplateModalProps) {
  const editingId = copy ? null : (source?.id ?? null);
  const [details, setDetails] = useState(() => ({
    templateKey: source ? source.templateKey + (copy ? '-copy' : '') : '',
    label: source ? source.label + (copy ? ' (副本)' : '') : '',
    description: source?.description ?? '',
    sortOrder: source ? source.sortOrder + (copy ? 5 : 0) : 100,
    sizesCsv: (source?.uiHints.recommendedSizes ?? []).join(', '),
    ratiosCsv: (source?.uiHints.recommendedAspectRatios ?? []).join(', '),
    formatsCsv: (source?.uiHints.recommendedOutputFormats ?? []).join(', '),
  }));
  const { templateKey, label, description, sortOrder, sizesCsv, ratiosCsv, formatsCsv } = details;
  const [editorMode, setEditorMode] = useState<'visual' | 'json'>(source ? 'visual' : 'json');
  const [routeOperation, setRouteOperation] = useState<ProviderOperation>(
    source?.operation ?? 'image.generate',
  );
  const protocol = mediaProtocols?.find(
    (p) => p.templateKey === source?.templateKey && p.operation === routeOperation,
  );
  const [routeDraft, setRouteDraft] = useState<RouteDraft | null>(() =>
    source ? { ...structuredClone(source.routeTemplate), operation: source.operation } : null,
  );
  const [routeJsonText, setRouteJsonText] = useState(
    source ? JSON.stringify(source.routeTemplate, null, 2) : '',
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const switchToVisual = () => {
    if (editorMode === 'visual') return;
    setFormError(null);
    if (!routeJsonText.trim()) {
      handleDraftChange(createScaffoldRoute(routeOperation, drivers));
      setEditorMode('visual');
      return;
    }
    try {
      const parsed = parseRouteJson(routeJsonText);
      setRouteOperation(parsed.operation);
      handleDraftChange(normalizeInputFormats(parsed));
      setEditorMode('visual');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '路由 JSON 解析失败');
    }
  };

  const handleOperationSwitch = (nextOp: ProviderOperation) => {
    setRouteOperation(nextOp);
    handleDraftChange(createScaffoldRoute(nextOp, drivers));
  };

  const handleDraftChange = (next: RouteDraft) => {
    setRouteDraft(next);
    setRouteJsonText(JSON.stringify(next, null, 2));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    let routeTemplate: RouteDraft;
    if (editorMode === 'visual' && routeDraft) {
      routeTemplate =
        routeOperation === 'image.generate'
          ? normalizeImageRouteDraft({ ...routeDraft })
          : normalizeInputFormats({ ...routeDraft });
      delete routeTemplate.rawModelId;
    } else {
      try {
        routeTemplate = normalizeInputFormats(parseRouteJson(routeJsonText));
      } catch (err) {
        setFormError(err instanceof Error ? err.message : '路由 JSON 解析失败');
        return;
      }
    }

    const uiHints: RouteTemplateUiHints = { ...(source?.uiHints ?? {}) };
    const hintFields = [
      ['recommendedSizes', sizesCsv],
      ['recommendedAspectRatios', ratiosCsv],
      ['recommendedOutputFormats', formatsCsv],
    ] as const;
    for (const [key, text] of hintFields) {
      if (text !== (uiHints[key] ?? []).join(', ')) uiHints[key] = splitCsvTokens(text);
    }
    const payload = {
      templateKey: templateKey.trim(),
      label: label.trim(),
      description: description.trim(),
      sortOrder,
      routeTemplate,
      ...(source?.uiHints || Object.keys(uiHints).length ? { uiHints } : {}),
    };

    setSaving(true);
    try {
      if (editingId) {
        await adminApi.updateTemplate({ id: editingId, ...payload });
      } else {
        await adminApi.createTemplate(payload);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '保存模板失败');
      return;
    } finally {
      setSaving(false);
    }
    await onSaved(`已${editingId ? '更新' : '新建'}快捷配置模板「${payload.label}」`);
  };

  const visualImage = routeOperation === 'image.generate' && editorMode === 'visual';
  const dynamicHints = {
    sizes: splitCsvTokens(sizesCsv),
    ratios: splitCsvTokens(ratiosCsv),
    formats: splitCsvTokens(formatsCsv),
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="route-template-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4 py-6 overflow-y-auto"
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="w-full max-w-4xl rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4 my-auto max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <h3 id="route-template-title" className="text-base font-semibold text-slate-900">
            {editingId ? '编辑快捷配置模板' : '新建快捷配置模板'}
          </h3>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {formError && (
          <div
            role="alert"
            className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700"
          >
            {formError}
          </div>
        )}

        <TemplateDetails details={details} visualImage={visualImage} onChange={setDetails} />
        <div className="space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="route-template-json" className="font-medium text-slate-700">
              协议路由配置 *
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {editorMode === 'visual' && (
                <select
                  aria-label="模板协议操作类型"
                  value={routeOperation}
                  onChange={(e) => handleOperationSwitch(e.target.value as ProviderOperation)}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                >
                  {PROVIDER_OPERATIONS.map((op) => (
                    <option key={op} value={op}>
                      {OPERATION_LABELS[op]} ({op})
                    </option>
                  ))}
                </select>
              )}
              <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                <button
                  type="button"
                  onClick={switchToVisual}
                  aria-pressed={editorMode === 'visual'}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    editorMode === 'visual' ? 'bg-white text-slate-900' : 'text-slate-500'
                  }`}
                >
                  <Sliders className="h-3.5 w-3.5" /> 表单
                </button>
                <button
                  type="button"
                  onClick={() => setEditorMode('json')}
                  aria-pressed={editorMode === 'json'}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    editorMode === 'json' ? 'bg-white text-slate-900' : 'text-slate-500'
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5" /> JSON
                </button>
              </div>
            </div>
          </div>

          {editorMode === 'visual' && routeDraft ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4">
              <RouteModalityForm
                operation={routeOperation}
                protocol={protocol}
                protocolTemplate={protocol ? source : undefined}
                routeDraft={routeDraft}
                drivers={drivers}
                dynamicUiHints={dynamicHints}
                onChange={handleDraftChange}
              />
            </div>
          ) : (
            <textarea
              id="route-template-json"
              rows={14}
              required
              value={routeJsonText}
              onChange={(e) => setRouteJsonText(e.target.value)}
              className="w-full font-mono text-xs p-3.5 rounded-xl bg-slate-950 text-slate-100 border border-slate-800 outline-none"
            />
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-700 cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
          >
            {saving ? '保存中…' : '保存模板'}
          </button>
        </div>
      </form>
    </div>
  );
}

interface TemplateDetailsValue {
  templateKey: string;
  label: string;
  description: string;
  sortOrder: number;
  sizesCsv: string;
  ratiosCsv: string;
  formatsCsv: string;
}

function TemplateDetails({
  details,
  visualImage,
  onChange,
}: {
  details: TemplateDetailsValue;
  visualImage: boolean;
  onChange: (next: TemplateDetailsValue) => void;
}) {
  const { templateKey, label, description, sortOrder, sizesCsv, ratiosCsv, formatsCsv } = details;
  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div>
          <label className="block font-medium text-slate-700 mb-1">模板标识 *</label>
          <input
            type="text"
            required
            value={templateKey}
            onChange={(e) => onChange({ ...details, templateKey: e.target.value })}
            placeholder="如 seedream-pro-sync"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">模板名称 *</label>
          <input
            type="text"
            required
            value={label}
            onChange={(e) => onChange({ ...details, label: e.target.value })}
            placeholder="如 火山方舟高分同步模板"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">排序权重</label>
          <input
            type="number"
            value={sortOrder}
            onChange={(e) => onChange({ ...details, sortOrder: Number(e.target.value) })}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 tabular-nums"
          />
        </div>
      </div>
      <div className="text-xs">
        <label className="block font-medium text-slate-700 mb-1">适用场景说明</label>
        <input
          type="text"
          value={description}
          onChange={(e) => onChange({ ...details, description: e.target.value })}
          placeholder="简要说明适用模型系列与参数特征"
          className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
        />
      </div>
      {!visualImage && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">推荐尺寸（逗号分隔）</label>
            <input
              type="text"
              value={sizesCsv}
              onChange={(e) => onChange({ ...details, sizesCsv: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">推荐比例（逗号分隔）</label>
            <input
              type="text"
              value={ratiosCsv}
              onChange={(e) => onChange({ ...details, ratiosCsv: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              推荐输出格式（逗号分隔）
            </label>
            <input
              type="text"
              value={formatsCsv}
              onChange={(e) => onChange({ ...details, formatsCsv: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>
        </div>
      )}
    </>
  );
}

function summarizeImageTemplate(routeTemplate: Record<string, unknown>): string[] {
  const spec = (routeTemplate.paramSpec as Record<string, unknown> | undefined) ?? {};
  const pills: string[] = [];
  const matrix = readResolutionMatrix(spec);
  const choices = imageRouteChoices(routeTemplate);
  const { allowedSizes: sizes, allowedAspectRatios: ratios } = matrix
    ? deriveMatrixBounds(matrix)
    : {
        allowedSizes: choices.recommendedSizes,
        allowedAspectRatios: choices.recommendedAspectRatios,
      };
  if (sizes.length > 0) pills.push(`${matrix ? '矩阵 ' : ''}${sizes.join('/')}`);
  if (ratios.length > 0) pills.push(`${ratios.length} 种比例`);
  if (typeof spec.maxN === 'number') pills.push(`≤${spec.maxN} 张`);
  if (typeof spec.maxReferenceImages === 'number' && spec.maxReferenceImages > 0) {
    pills.push(`≤${spec.maxReferenceImages} 参考图`);
  }
  pills.push(spec.requiresAsync ? '异步' : '同步');
  return pills;
}

function ProtocolList({
  protocols,
  templates,
}: {
  protocols: MediaProtocol[];
  templates: RouteTemplateItem[];
}) {
  if (!protocols.length) return null;
  return (
    <details className="rounded-xl bg-white border border-slate-200 text-xs text-slate-700">
      <summary className="cursor-pointer px-4 py-3 font-medium text-slate-900">
        按型号查看媒体协议 ({protocols.length})
      </summary>
      <div className="border-t border-slate-100 divide-y divide-slate-100">
        {protocols.map((p) => {
          const template = templates.find(
            (t) => t.templateKey === p.templateKey && matchesProtocol(t.routeTemplate, p),
          );
          return (
            <div
              key={p.templateKey + ':' + p.modelIds.join(',')}
              className="grid gap-2 md:grid-cols-[2fr_3fr] px-4 py-3"
            >
              <div className="space-y-1">
                <p className="font-medium">{template?.label ?? `缺少匹配模板 ${p.templateKey}`}</p>
                <p className="flex flex-wrap gap-x-2">
                  <span className="font-mono">{p.driver}</span>
                  <span className={p.runtimeAvailable ? 'text-emerald-700' : 'text-amber-800'}>
                    {p.runtimeAvailable ? '驱动可执行' : '驱动未就绪'}
                  </span>
                </p>
                <p className="font-mono text-[11px] text-slate-500 break-all">
                  {p.modelIds.join('、')}
                </p>
              </div>
              <ProtocolPaths protocol={p} />
            </div>
          );
        })}
      </div>
    </details>
  );
}

interface TemplatesPageProps {
  workspace?: ModelWorkspaceStore;
}

export function TemplatesPage({ workspace }: TemplatesPageProps = {}) {
  const fallbackWorkspace = useModelWorkspaceStore();
  const store = workspace ?? fallbackWorkspace;
  const { isLoaded, ensureTemplates, refreshTemplates } = store;
  const { items: templates, drivers, mediaProtocols } = store.templates;
  const [modality, setModality] = useState<ModalityFilter>('all');
  const [loading, setLoading] = useState(() => !store.templatesLoaded);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [modalState, setModalState] = useState<{
    open: boolean;
    source?: RouteTemplateItem;
    copy?: boolean;
  }>({ open: false });

  const loadTemplates = useCallback(
    async (force = true) => {
      if (!force && isLoaded('templates')) return;
      setLoading(true);
      setError(null);
      try {
        await (force ? refreshTemplates() : ensureTemplates());
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载快捷配置模板失败');
      } finally {
        setLoading(false);
      }
    },
    [ensureTemplates, isLoaded, refreshTemplates],
  );

  useEffect(() => {
    void loadTemplates(false);
  }, [loadTemplates]);

  const handleDelete = async (tpl: RouteTemplateItem) => {
    if (
      !window.confirm(
        `确认删除快捷配置模板「${tpl.label} (${tpl.templateKey})」吗？删除后不会影响已发布的线上模型路由。`,
      )
    ) {
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await adminApi.deleteTemplate(tpl.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除模板失败');
      return;
    }
    setNotice(`已删除快捷配置模板「${tpl.label}」`);
    await loadTemplates();
  };

  const visibleTemplates = templates.filter((tpl) => matchesModality(tpl.operation, modality));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="text-base font-semibold text-slate-900 shrink-0">快捷配置模板</h2>
          {notice && (
            <span role="status" title={notice} className="text-xs text-emerald-700 truncate">
              {notice}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadTemplates()}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> 刷新
          </button>
          <button
            type="button"
            onClick={() => setModalState({ open: true })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> 新建快捷模板
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {MODALITY_TABS.map((tab) => {
          const count = templates.filter((tpl) => matchesModality(tpl.operation, tab.key)).length;
          const active = modality === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              aria-pressed={active}
              onClick={() => setModality(tab.key)}
              className={`px-2.5 py-1 rounded-lg border text-xs font-medium tabular-nums transition cursor-pointer ${
                active
                  ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700"
        >
          {error}
        </div>
      )}

      <ProtocolList
        protocols={mediaProtocols?.filter((p) => matchesModality(p.operation, modality)) ?? []}
        templates={templates}
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {visibleTemplates.length === 0 ? (
          <div className="col-span-full rounded-xl bg-white border border-slate-200 py-10 text-center text-xs text-slate-400">
            {loading ? '正在加载协议模板…' : '当前分组暂无快捷配置模板'}
          </div>
        ) : (
          visibleTemplates.map((tpl) => {
            const chatCtx =
              tpl.operation === 'chat' ? readChatContextWindow(tpl.routeTemplate) : null;
            const imagePills =
              tpl.operation === 'image.generate' ? summarizeImageTemplate(tpl.routeTemplate) : [];
            const summaryLine = [tpl.vendor, tpl.driver, String(tpl.routeTemplate.submitPath ?? '')]
              .filter(Boolean)
              .join(' · ');
            return (
              <div
                key={tpl.id}
                className="rounded-xl bg-white border border-slate-200 p-4 flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      title={`${tpl.templateKey}（排序 ${tpl.sortOrder}）`}
                      className="text-sm font-semibold text-slate-900 truncate"
                    >
                      {tpl.label}
                    </span>
                    <span
                      title={tpl.operation}
                      className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[11px] text-slate-700 shrink-0"
                    >
                      {OPERATION_LABELS[tpl.operation]} ({tpl.operation})
                    </span>
                  </div>

                  {tpl.description && (
                    <p title={tpl.description} className="text-xs text-slate-600 truncate">
                      {tpl.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span title={summaryLine} className="font-mono truncate">
                      {summaryLine}
                    </span>
                    {tpl.operation === 'chat' && (
                      <span
                        className={`font-mono shrink-0 ${
                          chatCtx
                            ? 'text-slate-600'
                            : 'px-1.5 py-0.5 rounded bg-amber-50 text-amber-800'
                        }`}
                      >
                        {chatCtx ? `ctx ${formatContextWindowTokens(chatCtx)}` : '未设上下文'}
                      </span>
                    )}
                  </div>

                  {imagePills.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {imagePills.map((pill) => (
                        <span
                          key={pill}
                          className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-slate-600"
                        >
                          {pill}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setModalState({ open: true, source: tpl, copy: false })}
                    className="px-3 py-1 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    编辑
                  </button>
                  <CatalogMenu
                    label={`更多操作 ${tpl.label}`}
                    items={[
                      {
                        label: '复制',
                        onSelect: () => setModalState({ open: true, source: tpl, copy: true }),
                      },
                      {
                        label: '删除',
                        danger: true,
                        onSelect: () => void handleDelete(tpl),
                      },
                    ]}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>

      {modalState.open && (
        <TemplateFormModal
          source={modalState.source}
          mediaProtocols={mediaProtocols}
          copy={modalState.copy}
          drivers={drivers}
          onClose={() => setModalState({ open: false })}
          onSaved={async (msg) => {
            setNotice(msg);
            setModalState({ open: false });
            await loadTemplates();
          }}
        />
      )}
    </div>
  );
}
