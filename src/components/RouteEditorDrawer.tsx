import {
  AlertCircle,
  BookmarkPlus,
  Check,
  Code2,
  Eye,
  EyeOff,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { adminApi, parseRouteJson } from '../api';
import { PROVIDER_OPERATIONS } from '../types';
import type { AdminModelItem, Category, ProviderOperation, RouteTemplateItem } from '../types';
import { CHAT_CONTEXT_WINDOW_SHORTCUTS, readChatContextWindow } from './chatContextWindow';
import { OPERATION_LABELS } from './providerOperations';

interface RouteEditorDrawerProps {
  model: AdminModelItem;
  templates: RouteTemplateItem[];
  drivers: { chat: string[]; image: string[] };
  categories: Category[];
  catalogRefreshAlert: ReactNode;
  onClose: () => void;
  onSaved: () => void;
  onTemplateSaved: () => Promise<void>;
}

type RouteDraft = ReturnType<typeof parseRouteJson>;

const IMAGE_ASYNC_LIMITS = {
  maxQueries: { min: 1, max: 200 },
  maxAgeSeconds: { min: 1, max: 86400 },
};

interface EditorState {
  operation: ProviderOperation;
  templateId: string | null;
  mode: 'visual' | 'json';
  route: RouteDraft | null;
  text: string;
}

function routeForOperation(model: AdminModelItem, operation: ProviderOperation) {
  if (operation === 'chat') return model.chatRoute;
  if (operation === 'image.generate') return model.imageRoute;
  if (operation === 'video.generate') return model.videoRoute;
  return model.audioRoutes.find((item) => item.operation === operation)?.route ?? null;
}

function preferredOperation(model: AdminModelItem): ProviderOperation {
  if (model.category === 'video') return 'video.generate';
  if (model.category === 'voice') return model.audioRoutes[0]?.operation ?? 'audio.tts';
  if (model.category === 'chat' && model.chatRoute) return 'chat';
  if (model.category === 'image' && model.imageRoute) return 'image.generate';
  if (model.videoRoute) return 'video.generate';
  if (model.audioRoutes[0]) return model.audioRoutes[0].operation;
  if (model.imageRoute) return 'image.generate';
  if (model.chatRoute || model.category === 'chat') return 'chat';
  return 'image.generate';
}

function supportsVisualEditor(operation: ProviderOperation): boolean {
  return operation === 'chat' || operation === 'image.generate';
}

function validateChatOutputBudget(route: RouteDraft): string | null {
  if (route.operation !== 'chat') return null;
  const metadata = route.capabilityMetadata as Record<string, unknown> | undefined;
  const maxOutputTokens = metadata?.maxOutputTokens;
  if (maxOutputTokens === undefined) return null;
  if (
    typeof maxOutputTokens !== 'number' ||
    !Number.isSafeInteger(maxOutputTokens) ||
    maxOutputTokens < 1
  ) {
    return '最大输出 Token 必须是正整数。';
  }
  const contextWindow = readChatContextWindow(route);
  if (contextWindow !== null && maxOutputTokens > contextWindow) {
    return `最大输出 Token 不能超过上下文窗口（${contextWindow}）。`;
  }
  return null;
}

function routeFromTemplate(
  template: RouteTemplateItem,
  rawModelId: string,
  draft: RouteDraft | null = null,
): RouteDraft {
  const route: RouteDraft = {
    ...structuredClone(template.routeTemplate),
    rawModelId,
    operation: template.operation,
  };
  if (route.operation !== 'chat') return route;

  const metadata = route.capabilityMetadata;
  const capabilities =
    metadata && typeof metadata === 'object' && !Array.isArray(metadata)
      ? (metadata as Record<string, unknown>)
      : {};
  const capacityFields = ['contextWindow', 'maxOutputTokens'];
  const draftMetadata = draft?.operation === 'chat' ? draft.capabilityMetadata : undefined;
  if (
    !draftMetadata ||
    typeof draftMetadata !== 'object' ||
    Array.isArray(draftMetadata) ||
    !capacityFields.some((field) => Object.hasOwn(draftMetadata, field))
  ) {
    delete capabilities.maxOutputTokens;
    return route;
  }

  const draftCapabilities = draftMetadata as Record<string, unknown>;
  for (const field of capacityFields) {
    if (Object.hasOwn(draftCapabilities, field)) capabilities[field] = draftCapabilities[field];
    else delete capabilities[field];
  }
  route.capabilityMetadata = capabilities;
  return route;
}

function startingEditor(
  model: AdminModelItem,
  operation: ProviderOperation,
  templates: RouteTemplateItem[],
): EditorState {
  const baseline = routeForOperation(model, operation);
  const template = baseline ? undefined : templates.find((item) => item.operation === operation);
  const route = baseline
    ? { ...structuredClone(baseline), rawModelId: model.rawModelId, operation }
    : template
      ? routeFromTemplate(template, model.rawModelId)
      : null;
  return {
    operation,
    templateId: template?.id ?? null,
    mode: route && supportsVisualEditor(operation) ? 'visual' : 'json',
    route,
    text: route ? JSON.stringify(route, null, 2) : '',
  };
}

function imageRouteChoices(route: Record<string, unknown>) {
  const spec = route.paramSpec as Record<string, unknown> | undefined;
  return {
    recommendedSizes: Array.isArray(spec?.allowedSizes) ? (spec.allowedSizes as string[]) : [],
    recommendedAspectRatios: Array.isArray(spec?.allowedAspectRatios)
      ? (spec.allowedAspectRatios as string[])
      : [],
    recommendedOutputFormats: Array.isArray(spec?.allowedOutputFormats)
      ? (spec.allowedOutputFormats as string[])
      : [],
  };
}

export function RouteEditorDrawer({
  model,
  templates,
  drivers,
  categories,
  catalogRefreshAlert,
  onClose,
  onSaved,
  onTemplateSaved,
}: RouteEditorDrawerProps) {
  const targetModelId = model.rawModelId;

  // Model metadata & policy state
  const [userVisible, setUserVisible] = useState(true);
  const [displayLabel, setDisplayLabel] = useState('');
  const [vendorLabel, setVendorLabel] = useState('');
  const [category, setCategory] = useState<string>('');
  const [description, setDescription] = useState('');
  const [callNotes, setCallNotes] = useState('');
  const [savingModel, setSavingModel] = useState(false);
  const [modelNotice, setModelNotice] = useState<string | null>(null);

  // Route editor state
  const [editor, setEditor] = useState(() =>
    startingEditor(model, preferredOperation(model), model.category === 'music' ? [] : templates),
  );
  const {
    operation: activeOperation,
    templateId: selectedTemplateId,
    mode: editorMode,
    text: jsonText,
  } = editor;
  const routeDraft: RouteDraft = editor.route ?? { operation: activeOperation };
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [customSizeInput, setCustomSizeInput] = useState('');
  const [customRatioInput, setCustomRatioInput] = useState('');
  const [customFormatInput, setCustomFormatInput] = useState('');

  // Save as template inline dialog
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [newTplKey, setNewTplKey] = useState('');
  const [newTplLabel, setNewTplLabel] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);
  const [templateRefreshFailed, setTemplateRefreshFailed] = useState(false);

  // Diff & publish confirmation state
  const [publishPreview, setPublishPreview] = useState<RouteDraft | null>(null);
  const [changeSummary, setChangeSummary] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [deletingRoute, setDeletingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  useEffect(() => {
    setUserVisible(model.policy.userVisible);
    setDisplayLabel(model.displayLabel ?? '');
    setVendorLabel(model.vendorLabel ?? '');
    setCategory(model.category ?? '');
    setDescription(model.description ?? '');
    setCallNotes(model.policy.callNotes ?? '');
    setPublishPreview(null);
  }, [model]);

  const replaceEditor = (next: EditorState) => {
    setEditor(next);
    setJsonError(null);
    setPublishPreview(null);
  };

  const switchOperation = (operation: ProviderOperation) => {
    if (operation !== activeOperation) {
      replaceEditor(startingEditor(model, operation, templates));
    }
  };

  const syncDraft = (next: RouteDraft) => {
    replaceEditor({ ...editor, route: next, text: JSON.stringify(next, null, 2) });
  };

  const applyTemplate = (tpl: RouteTemplateItem) => {
    let draft = editor.route;
    if (tpl.operation === 'chat' && editorMode === 'json') {
      try {
        draft = parseRouteJson(jsonText);
      } catch {
        // Applying a template can recover unfinished JSON using the last available draft.
      }
    }
    const route = routeFromTemplate(tpl, targetModelId, draft);
    replaceEditor({ ...editor, templateId: tpl.id, route, text: JSON.stringify(route, null, 2) });
  };

  const currentBaselineRoute = routeForOperation(
    model,
    publishPreview?.operation ?? activeOperation,
  );
  const matchingTemplates = useMemo(
    () => templates.filter((template) => template.operation === activeOperation),
    [templates, activeOperation],
  );

  // Dynamically derive UI quick-pick chips from matching DB templates (zero source hardcoding!)
  const dynamicUiHints = useMemo(() => {
    const activeDriver = String(routeDraft.driver ?? '');
    const selectedTpl = matchingTemplates.find((t) => t.id === selectedTemplateId);
    const driverTemplates = selectedTpl
      ? [
          selectedTpl,
          ...matchingTemplates.filter((t) => t.driver === activeDriver && t.id !== selectedTpl.id),
        ]
      : matchingTemplates.filter((t) => t.driver === activeDriver);
    const sizes = new Set<string>();
    const ratios = new Set<string>();
    const formats = new Set<string>();
    for (const t of driverTemplates) {
      for (const s of t.uiHints.recommendedSizes ?? []) sizes.add(s);
      for (const r of t.uiHints.recommendedAspectRatios ?? []) ratios.add(r);
      for (const f of t.uiHints.recommendedOutputFormats ?? []) formats.add(f);
    }
    return {
      sizes: [...sizes],
      ratios: [...ratios],
      formats: [...formats],
    };
  }, [matchingTemplates, selectedTemplateId, routeDraft.driver]);

  const paramSpec = (routeDraft.paramSpec as Record<string, unknown> | undefined) ?? {};
  const requestDefaults = (routeDraft.requestDefaults as Record<string, unknown> | undefined) ?? {};
  const outputSpec = (routeDraft.outputSpec as Record<string, unknown> | undefined) ?? {};
  const capabilityMetadata =
    (routeDraft.capabilityMetadata as Record<string, unknown> | undefined) ?? {};
  const chatContextWindow = readChatContextWindow(routeDraft);
  const chatBudgetError = editorMode === 'visual' ? validateChatOutputBudget(routeDraft) : null;

  const updateParamSpec = (patch: Record<string, unknown>) => {
    syncDraft({ ...routeDraft, paramSpec: { ...paramSpec, ...patch } });
  };

  const updateRequestDefaults = (patch: Record<string, unknown>) => {
    const merged = { ...requestDefaults, ...patch };
    for (const [k, v] of Object.entries(merged)) {
      if (v === undefined) delete merged[k];
    }
    syncDraft({ ...routeDraft, requestDefaults: merged });
  };

  const {
    recommendedSizes: allowedSizes,
    recommendedAspectRatios: allowedAspectRatios,
    recommendedOutputFormats: allowedOutputFormats,
  } = imageRouteChoices(routeDraft);
  const supportedOps = Array.isArray(paramSpec.supportedOperations)
    ? (paramSpec.supportedOperations as string[])
    : ['generate'];
  const asyncSpec =
    (paramSpec.async as {
      operations?: string[];
      maxQueries?: number;
      maxAgeSeconds?: number;
    } | null) ?? null;
  const asyncSettings = {
    maxQueries: asyncSpec?.maxQueries ?? 120,
    maxAgeSeconds: asyncSpec?.maxAgeSeconds ?? 600,
  };

  const updateImageAsyncLimit = (field: keyof typeof IMAGE_ASYNC_LIMITS, raw: string) => {
    if (raw === '') return;
    const value = Number(raw);
    const { min, max } = IMAGE_ASYNC_LIMITS[field];
    if (!Number.isInteger(value) || value < min || value > max) return;
    updateParamSpec({
      async: {
        operations: asyncSpec?.operations ?? ['generate'],
        ...asyncSettings,
        [field]: value,
      },
    });
  };

  const handleSaveModelMetadata = async () => {
    setSavingModel(true);
    setModelNotice(null);
    setRouteError(null);
    try {
      await adminApi.updateModel({
        rawModelId: targetModelId,
        displayLabel: displayLabel.trim() || null,
        vendorLabel: vendorLabel.trim() || null,
        category: (category as Category) || null,
        description: description.trim() || null,
        userVisible,
        callNotes: callNotes.trim() || null,
      });
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : '保存模型信息失败');
      return;
    } finally {
      setSavingModel(false);
    }
    setModelNotice('模型基础信息、可见性与调用要求已保存生效');
    onSaved();
  };

  const handleDeleteCurrentRoute = async () => {
    if (!currentBaselineRoute) return;
    if (
      !window.confirm(
        `确认删除模型 ${targetModelId} 的 ${activeOperation} 平台路由吗？删除后该操作将回到 ADAPTER_PENDING 状态（可从历史版本恢复）。`,
      )
    ) {
      return;
    }
    setDeletingRoute(true);
    setRouteError(null);
    try {
      await adminApi.deleteRoute(
        targetModelId,
        activeOperation,
        `后台手动删除 ${activeOperation} 路由`,
      );
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : '删除路由失败');
      return;
    } finally {
      setDeletingRoute(false);
    }
    onClose();
    onSaved();
  };

  const readEditorJson = () => {
    try {
      return parseRouteJson(jsonText);
    } catch (err) {
      setJsonError(`JSON 解析失败：${err instanceof Error ? err.message : 'JSON 语法错误'}`);
      return null;
    }
  };

  const readRouteForWrite = () => {
    const route = editorMode === 'json' ? readEditorJson() : editor.route;
    if (!route) return null;
    const error = validateChatOutputBudget(route);
    if (error && editorMode === 'json') setJsonError(error);
    return error ? null : route;
  };

  const applyParsedRoute = (route: RouteDraft, mode: EditorState['mode']) => {
    replaceEditor({
      ...editor,
      operation: route.operation,
      templateId: route.operation === activeOperation ? selectedTemplateId : null,
      mode: supportsVisualEditor(route.operation) ? mode : 'json',
      route,
    });
  };

  const switchToVisual = () => {
    if (editorMode === 'visual') return;
    const route = readEditorJson();
    if (route) applyParsedRoute(route, 'visual');
  };

  const handleSaveAsTemplate = async () => {
    if (savingTpl) return;
    setRouteError(null);
    const route = readRouteForWrite();
    if (!route) return;
    setJsonError(null);
    setSavingTpl(true);
    try {
      const routeTemplate = { ...route };
      delete routeTemplate.rawModelId;
      await adminApi.createTemplate({
        templateKey: newTplKey.trim(),
        label: newTplLabel.trim(),
        description: `从模型 ${targetModelId} 提取的协议模板`,
        routeTemplate,
        ...(route.operation === 'image.generate' ? { uiHints: imageRouteChoices(route) } : {}),
      });
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : '另存为模板失败');
      setSavingTpl(false);
      return;
    }
    setSaveTplOpen(false);
    setModelNotice(`已将当前路由另存为动态模板「${newTplLabel.trim()}」`);
    try {
      await onTemplateSaved();
      setTemplateRefreshFailed(false);
    } catch {
      setTemplateRefreshFailed(true);
    } finally {
      setSavingTpl(false);
    }
  };

  const preparePublish = () => {
    setRouteError(null);
    const route = readRouteForWrite();
    if (!route) return;
    if (editorMode === 'json') applyParsedRoute(route, 'json');
    setPublishPreview({ ...route, rawModelId: targetModelId });
  };

  const handleConfirmPublish = async () => {
    if (!publishPreview || publishing) return;
    setPublishing(true);
    setRouteError(null);
    try {
      await adminApi.publishRoute(publishPreview, changeSummary.trim() || undefined);
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : '发布模型路由失败');
      return;
    } finally {
      setPublishing(false);
    }
    onClose();
    onSaved();
  };

  const toggleStringItem = (list: string[], value: string): string[] =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const upstreamDescription =
    typeof model.benchmarkMetadata?.description === 'string' && model.benchmarkMetadata.description
      ? model.benchmarkMetadata.description
      : '（上游未提供原始描述，或为管理员手动新建型号）';

  const upstreamOwnedBy =
    typeof model.benchmarkMetadata?.owned_by === 'string'
      ? model.benchmarkMetadata.owned_by
      : (model.vendorLabel ?? '未知 / 手动录入');
  const verifiedCount =
    model.userVerifiedChatCount +
    model.userVerifiedImageCount +
    model.userVerifiedVideoCount +
    model.audioRoutes.reduce((total, route) => total + route.verifiedUserCount, 0);

  const sizeChips = [...new Set([...dynamicUiHints.sizes, ...allowedSizes])];
  const ratioChips = [...new Set([...dynamicUiHints.ratios, ...allowedAspectRatios])];
  const formatChips = [...new Set([...dynamicUiHints.formats, ...allowedOutputFormats])];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
      <div className="w-full max-w-5xl bg-white h-full shadow-2xl flex flex-col overflow-hidden border-l border-slate-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-base font-semibold text-slate-900">
                {targetModelId}
              </span>
              {!userVisible && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-700">
                  <EyeOff className="h-3 w-3" /> 对用户隐藏
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              编辑平台模型元数据、普通用户白名单可见性，以及套用数据库动态协议模板发布路由
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {catalogRefreshAlert && <div className="px-6 pt-3">{catalogRefreshAlert}</div>}
        {templateRefreshFailed && (
          <div className="px-6 pt-3">
            <div
              role="alert"
              className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs text-amber-900"
            >
              模板已保存，但模板列表刷新失败。请关闭抽屉后点击目录的「刷新」。
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[310px_1fr] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-y-auto">
          {/* Left Column: Upstream Info + Dynamic DB Templates */}
          <div className="p-5 bg-slate-50/60 space-y-5 overflow-y-auto">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                上游参考与实测概况
              </h3>
              <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">来源类型</span>
                  <span className="font-mono font-medium text-slate-800">{model.originSource}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">归属厂商 (`owned_by`)</span>
                  <span className="font-medium text-slate-800">{upstreamOwnedBy}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">用户目录发现 / 已实测</span>
                  <span className="font-medium text-slate-800">
                    {model.userDiscoveredCount} 人发现 · {verifiedCount} 人实测
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-slate-500 mb-1">上游 `description` 原文：</div>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                    {upstreamDescription}
                  </p>
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                数据库动态快捷配置模板 ({matchingTemplates.length})
              </h3>
              {matchingTemplates.length === 0 ? (
                <div className="rounded-xl bg-white border border-slate-200 p-3 text-xs text-slate-400">
                  当前操作暂无快捷模板，可在「快捷配置模板」页新建，或从已有路由另存为模板。
                </div>
              ) : (
                <div className="space-y-2">
                  {matchingTemplates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyTemplate(tpl)}
                      className={`w-full text-left rounded-xl border p-3 transition cursor-pointer ${
                        selectedTemplateId === tpl.id
                          ? 'bg-indigo-50 border-indigo-400'
                          : 'bg-white hover:bg-indigo-50/50 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-medium text-slate-800">{tpl.label}</span>
                        <span className="font-mono text-[10px] text-slate-400">{tpl.driver}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                        {tpl.description}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Model Metadata + Route Specification */}
          <div className="p-6 space-y-6 overflow-y-auto">
            {routeError && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 flex items-start gap-2.5 text-xs text-rose-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>{routeError}</div>
              </div>
            )}

            {/* Section 1: Model Metadata & Visibility */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    1. 平台模型主表属性与白名单可见性 (`mio_provider_catalog_models`)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    修改模型名称、分类、描述、普通用户可见性及实际调用备注
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingModel}
                  onClick={handleSaveModelMetadata}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium transition cursor-pointer"
                >
                  {savingModel ? '保存中…' : '保存模型属性'}
                </button>
              </div>

              {modelNotice && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700 flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5" /> {modelNotice}
                </div>
              )}

              <div>
                <label className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 cursor-pointer hover:bg-slate-50/70">
                  <input
                    type="checkbox"
                    checked={userVisible}
                    onChange={(e) => setUserVisible(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <div className="text-xs">
                    <div className="font-medium text-slate-900 flex items-center gap-1.5">
                      {userVisible ? (
                        <Eye className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 text-rose-600" />
                      )}
                      向普通 C 端用户开放可见 (`userVisible`)
                    </div>
                    <p className="text-slate-500 mt-0.5">
                      上架前请先发布并启用该型号的路由。关闭后立即对普通用户隐藏并拦截调用。
                    </p>
                  </div>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    展示名称 (`displayLabel`)
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={displayLabel}
                    onChange={(e) => setDisplayLabel(e.target.value)}
                    placeholder="如 Seedream 5.0 专业版"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    归属厂商 (`vendorLabel`)
                  </label>
                  <input
                    type="text"
                    maxLength={64}
                    value={vendorLabel}
                    onChange={(e) => setVendorLabel(e.target.value)}
                    placeholder="如 volcengine / openai / kling"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    所属模态 (`category`)
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="">未指定</option>
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    平台展示描述 (`description`)
                  </label>
                  <input
                    type="text"
                    maxLength={1000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="覆盖上游默认英文/简略描述（留空回退上游原文）"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    实际调用要求 / 参数组合说明 (`callNotes`)
                  </label>
                  <input
                    type="text"
                    maxLength={2000}
                    value={callNotes}
                    onChange={(e) => setCallNotes(e.target.value)}
                    placeholder="例如：参考图数 + 输出张数 <= 15"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
                  />
                </div>
              </div>
            </section>

            {/* Section 2: Route & Parameter Spec */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    2. 原厂协议路由与调用参数规格 (`mio_provider_model_routes`)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    支持可视化编辑、JSON 编辑、删除当前路由或将当前配置一键另存为动态模板
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex flex-wrap gap-0.5 rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs">
                    {PROVIDER_OPERATIONS.map((operation) => (
                      <button
                        key={operation}
                        type="button"
                        onClick={() => switchOperation(operation)}
                        aria-pressed={activeOperation === operation}
                        title={operation}
                        className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                          activeOperation === operation
                            ? 'bg-white text-indigo-700 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {OPERATION_LABELS[operation]}
                      </button>
                    ))}
                  </div>

                  {supportsVisualEditor(activeOperation) && (
                    <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs">
                      <button
                        type="button"
                        onClick={switchToVisual}
                        aria-pressed={editorMode === 'visual'}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                          editorMode === 'visual'
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-500'
                        }`}
                      >
                        <Sliders className="h-3.5 w-3.5" /> 表单
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (editorMode !== 'json') replaceEditor({ ...editor, mode: 'json' });
                        }}
                        aria-pressed={editorMode === 'json'}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                          editorMode === 'json'
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-500'
                        }`}
                      >
                        <Code2 className="h-3.5 w-3.5" /> JSON
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {editorMode === 'json' ? (
                <div className="space-y-2">
                  <textarea
                    aria-label="路由 JSON"
                    rows={20}
                    value={jsonText}
                    onChange={(e) => replaceEditor({ ...editor, text: e.target.value })}
                    className="w-full font-mono text-xs p-3.5 rounded-xl bg-slate-950 text-slate-100 border border-slate-800 focus:border-indigo-500 outline-none"
                  />
                  {jsonError && (
                    <p role="alert" className="text-xs text-rose-600">
                      {jsonError}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        原厂标识 (`vendor`)
                      </label>
                      <input
                        type="text"
                        value={String(routeDraft.vendor ?? '')}
                        onChange={(e) => syncDraft({ ...routeDraft, vendor: e.target.value })}
                        placeholder="volcengine / kling / vidu / openai"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        已实现协议驱动 (`driver`)
                      </label>
                      <select
                        value={String(routeDraft.driver ?? '')}
                        onChange={(e) => syncDraft({ ...routeDraft, driver: e.target.value })}
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
                      >
                        {(activeOperation === 'image.generate' ? drivers.image : drivers.chat).map(
                          (drv) => (
                            <option key={drv} value={drv}>
                              {drv}
                            </option>
                          ),
                        )}
                      </select>
                    </div>
                    <div className="flex items-end pb-1">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={routeDraft.enabled !== false}
                          onChange={(e) => syncDraft({ ...routeDraft, enabled: e.target.checked })}
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                        />
                        <span className="font-medium text-slate-800">
                          启用该平台路由 (`enabled`)
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        提交路径 (`submitPath`)
                      </label>
                      <input
                        type="text"
                        value={String(routeDraft.submitPath ?? '')}
                        onChange={(e) => syncDraft({ ...routeDraft, submitPath: e.target.value })}
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
                      />
                    </div>
                    {activeOperation === 'image.generate' && (
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">
                          异步查询模板 (`queryPathTemplate`，含 `{'{task_id}'}`)
                        </label>
                        <input
                          type="text"
                          value={String(routeDraft.queryPathTemplate ?? '')}
                          onChange={(e) => {
                            const next = { ...routeDraft };
                            if (e.target.value.trim())
                              next.queryPathTemplate = e.target.value.trim();
                            else delete next.queryPathTemplate;
                            syncDraft(next);
                          }}
                          placeholder="同步模型留空；异步如 /kling/v1/images/generations/{task_id}"
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
                        />
                      </div>
                    )}
                  </div>

                  {activeOperation === 'image.generate' ? (
                    <div className="space-y-4 pt-3 border-t border-slate-100">
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div>
                          <label className="block font-medium text-slate-700 mb-1">
                            最大输出张数 (`maxN`)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={16}
                            value={Number(paramSpec.maxN ?? 1)}
                            onChange={(e) => updateParamSpec({ maxN: Number(e.target.value) })}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-slate-700 mb-1">
                            最大参考图张数 (`0..16`)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={16}
                            value={Number(paramSpec.maxReferenceImages ?? 0)}
                            onChange={(e) =>
                              updateParamSpec({
                                maxReferenceImages: Number(e.target.value),
                                allowGenerateReferences: Number(e.target.value) > 0,
                              })
                            }
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-slate-700 mb-1">
                            默认尺寸 (`defaultSize`)
                          </label>
                          <input
                            type="text"
                            value={String(requestDefaults.defaultSize ?? '')}
                            onChange={(e) =>
                              updateRequestDefaults({
                                defaultSize: e.target.value.trim() || undefined,
                              })
                            }
                            placeholder="如 2K 或留空"
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-slate-700 mb-1">
                            固定输出格式 (`fixedOutputFormat`)
                          </label>
                          <input
                            type="text"
                            value={String(outputSpec.fixedOutputFormat ?? '')}
                            onChange={(e) =>
                              syncDraft({
                                ...routeDraft,
                                outputSpec: {
                                  fixedOutputFormat: e.target.value.trim() || null,
                                },
                              })
                            }
                            placeholder="留空不固定，或填 jpeg / png / webp"
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-4">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(paramSpec.requiresAsync)}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              updateParamSpec({
                                requiresAsync: checked,
                                async: checked
                                  ? {
                                      operations: asyncSpec?.operations ?? supportedOps,
                                      ...asyncSettings,
                                    }
                                  : null,
                              });
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                          />
                          <span>必传异步模式 (`requiresAsync`)</span>
                        </label>

                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={paramSpec.allowExplicitN !== false}
                            onChange={(e) => updateParamSpec({ allowExplicitN: e.target.checked })}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                          />
                          <span>允许调用方显式传 `n` (`allowExplicitN`)</span>
                        </label>

                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(paramSpec.allowWatermarkOverride)}
                            onChange={(e) =>
                              updateParamSpec({ allowWatermarkOverride: e.target.checked })
                            }
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                          />
                          <span>允许用户水印偏好覆盖</span>
                        </label>
                      </div>

                      {asyncSpec && (
                        <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 border border-slate-200 p-3">
                          <div>
                            <label
                              htmlFor="route-image-max-queries"
                              className="block font-medium text-slate-700 mb-1"
                            >
                              最大轮询次数 (`async.maxQueries`)
                            </label>
                            <input
                              id="route-image-max-queries"
                              type="number"
                              {...IMAGE_ASYNC_LIMITS.maxQueries}
                              value={asyncSettings.maxQueries}
                              onChange={(e) => updateImageAsyncLimit('maxQueries', e.target.value)}
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="route-image-max-age-seconds"
                              className="block font-medium text-slate-700 mb-1"
                            >
                              最长异步等待秒数 (`async.maxAgeSeconds`)
                            </label>
                            <input
                              id="route-image-max-age-seconds"
                              type="number"
                              {...IMAGE_ASYNC_LIMITS.maxAgeSeconds}
                              value={asyncSettings.maxAgeSeconds}
                              onChange={(e) =>
                                updateImageAsyncLimit('maxAgeSeconds', e.target.value)
                              }
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                            />
                          </div>
                        </div>
                      )}

                      {/* Dynamic Allowed Sizes */}
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="font-medium text-slate-700">
                            可选尺寸白名单 (`allowedSizes`，选项来自当前数据库协议模板 `uiHints`)
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={customSizeInput}
                              onChange={(e) => setCustomSizeInput(e.target.value)}
                              placeholder="新增任意尺寸如 2048x2048"
                              className="px-2 py-1 rounded border border-slate-300 font-mono text-[11px]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const v = customSizeInput.trim();
                                if (!v) return;
                                const next = allowedSizes.includes(v)
                                  ? allowedSizes
                                  : [...allowedSizes, v];
                                updateParamSpec({ allowedSizes: next });
                                setCustomSizeInput('');
                              }}
                              className="px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[11px] cursor-pointer"
                            >
                              添加
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {sizeChips.length === 0 ? (
                            <span className="text-[11px] text-slate-400">
                              不接收 `size`（可在右上角手动输入添加，或在快捷模板中维护推荐项）
                            </span>
                          ) : (
                            sizeChips.map((sz) => {
                              const active = allowedSizes.includes(sz);
                              return (
                                <button
                                  key={sz}
                                  type="button"
                                  onClick={() => {
                                    const next = toggleStringItem(allowedSizes, sz);
                                    updateParamSpec({
                                      allowedSizes: next.length > 0 ? next : null,
                                    });
                                  }}
                                  className={`px-2.5 py-1 rounded-md font-mono text-[11px] border transition cursor-pointer ${
                                    active
                                      ? 'bg-indigo-600 text-white border-indigo-600'
                                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  {sz}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>

                      {/* Dynamic Allowed Aspect Ratios */}
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="font-medium text-slate-700">
                            可选画幅比例 (`allowedAspectRatios`)
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={customRatioInput}
                              onChange={(e) => setCustomRatioInput(e.target.value)}
                              placeholder="新增比例如 16:9"
                              className="px-2 py-1 rounded border border-slate-300 font-mono text-[11px]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const v = customRatioInput.trim();
                                if (!v) return;
                                updateParamSpec({
                                  allowedAspectRatios: allowedAspectRatios.includes(v)
                                    ? allowedAspectRatios
                                    : [...allowedAspectRatios, v],
                                });
                                setCustomRatioInput('');
                              }}
                              className="px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[11px] cursor-pointer"
                            >
                              添加
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {ratioChips.length === 0 ? (
                            <span className="text-[11px] text-slate-400">
                              不接收 `aspect_ratio`
                            </span>
                          ) : (
                            ratioChips.map((ratio) => {
                              const active = allowedAspectRatios.includes(ratio);
                              return (
                                <button
                                  key={ratio}
                                  type="button"
                                  onClick={() =>
                                    updateParamSpec({
                                      allowedAspectRatios: toggleStringItem(
                                        allowedAspectRatios,
                                        ratio,
                                      ),
                                    })
                                  }
                                  className={`px-2.5 py-1 rounded-md font-mono text-[11px] border transition cursor-pointer ${
                                    active
                                      ? 'bg-indigo-600 text-white border-indigo-600'
                                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  {ratio}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>

                      {/* Dynamic Allowed Output Formats */}
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="font-medium text-slate-700">
                            调用方可选输出格式 (`allowedOutputFormats`)
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={customFormatInput}
                              onChange={(e) => setCustomFormatInput(e.target.value)}
                              placeholder="如 png / jpeg / webp"
                              className="px-2 py-1 rounded border border-slate-300 font-mono text-[11px]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const v = customFormatInput.trim();
                                if (!v) return;
                                updateParamSpec({
                                  allowedOutputFormats: allowedOutputFormats.includes(v)
                                    ? allowedOutputFormats
                                    : [...allowedOutputFormats, v],
                                });
                                setCustomFormatInput('');
                              }}
                              className="px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[11px] cursor-pointer"
                            >
                              添加
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {formatChips.length === 0 ? (
                            <span className="text-[11px] text-slate-400">
                              不接收 `output_format`
                            </span>
                          ) : (
                            formatChips.map((fmt) => {
                              const active = allowedOutputFormats.includes(fmt);
                              return (
                                <button
                                  key={fmt}
                                  type="button"
                                  onClick={() =>
                                    updateParamSpec({
                                      allowedOutputFormats: toggleStringItem(
                                        allowedOutputFormats,
                                        fmt,
                                      ),
                                    })
                                  }
                                  className={`px-3 py-1 rounded-md font-mono text-xs border transition cursor-pointer ${
                                    active
                                      ? 'bg-indigo-600 text-white border-indigo-600'
                                      : 'bg-white text-slate-600 border-slate-200'
                                  }`}
                                >
                                  {fmt}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 pt-3 border-t border-slate-100">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div>
                          <label
                            htmlFor="route-chat-max-output-tokens"
                            className="block font-medium text-slate-700 mb-1"
                          >
                            最大输出 Token
                          </label>
                          <input
                            id="route-chat-max-output-tokens"
                            type="number"
                            min={1}
                            max={chatContextWindow ?? undefined}
                            value={String(capabilityMetadata.maxOutputTokens ?? '')}
                            placeholder="如 65536 / 393216"
                            aria-invalid={chatBudgetError ? true : undefined}
                            aria-describedby="route-chat-max-output-tokens-hint"
                            onChange={(e) => {
                              const next = { ...capabilityMetadata };
                              const value = e.target.value;
                              if (value === '') {
                                delete next.maxOutputTokens;
                              } else {
                                const tokens = Number(value);
                                if (!Number.isFinite(tokens)) return;
                                next.maxOutputTokens = tokens;
                              }
                              syncDraft({ ...routeDraft, capabilityMetadata: next });
                            }}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 tabular-nums"
                          />
                          <p
                            id="route-chat-max-output-tokens-hint"
                            role={chatBudgetError ? 'alert' : undefined}
                            className={`mt-1 min-h-8 text-[10px] leading-4 ${chatBudgetError ? 'text-rose-600' : 'text-slate-500'}`}
                          >
                            {chatBudgetError ??
                              (capabilityMetadata.maxOutputTokens === undefined
                                ? '可留空。平台默认或漫剧须按模型规格填写。'
                                : null)}
                          </p>
                        </div>
                        <div>
                          <label className="block font-medium text-slate-700 mb-1">
                            上下文窗口 (`contextWindow`，可选)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={
                              capabilityMetadata.contextWindow
                                ? Number(capabilityMetadata.contextWindow)
                                : ''
                            }
                            onChange={(e) => {
                              const next = { ...capabilityMetadata };
                              if (e.target.value) next.contextWindow = Number(e.target.value);
                              else delete next.contextWindow;
                              syncDraft({ ...routeDraft, capabilityMetadata: next });
                            }}
                            placeholder="如 128000"
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
                          />
                          <div className="flex flex-wrap items-center gap-1 mt-1.5">
                            {CHAT_CONTEXT_WINDOW_SHORTCUTS.map((opt) => {
                              const active =
                                Number(capabilityMetadata.contextWindow) === opt.tokens;
                              return (
                                <button
                                  key={opt.label}
                                  type="button"
                                  onClick={() =>
                                    syncDraft({
                                      ...routeDraft,
                                      capabilityMetadata: {
                                        ...capabilityMetadata,
                                        contextWindow: opt.tokens,
                                      },
                                    })
                                  }
                                  title={`${opt.tokens.toLocaleString('en-US')} tokens`}
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-mono transition cursor-pointer ${
                                    active
                                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 font-semibold'
                                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                            {capabilityMetadata.contextWindow !== undefined && (
                              <button
                                type="button"
                                onClick={() => {
                                  const next = { ...capabilityMetadata };
                                  delete next.contextWindow;
                                  syncDraft({ ...routeDraft, capabilityMetadata: next });
                                }}
                                className="px-1.5 py-0.5 rounded border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-600 text-[10px] text-slate-500 cursor-pointer"
                              >
                                清空
                              </button>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-500 mt-1">
                            普通对话可留空；漫剧分块与自动压缩必填，不可高于模型真实上限。
                          </p>
                        </div>
                        <div className="flex items-end pb-1">
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={
                                Array.isArray(capabilityMetadata.inputModalities) &&
                                capabilityMetadata.inputModalities.includes('image')
                              }
                              onChange={(e) =>
                                syncDraft({
                                  ...routeDraft,
                                  capabilityMetadata: {
                                    ...capabilityMetadata,
                                    inputModalities: e.target.checked
                                      ? ['text', 'image']
                                      : ['text'],
                                  },
                                })
                              }
                              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                            />
                            <span>支持视觉图片输入 (`text + image`)</span>
                          </label>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Source Provenance */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-slate-100">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        依据类型 (`sourceKind`)
                      </label>
                      <select
                        value={String(routeDraft.sourceKind ?? 'protocol-reference')}
                        onChange={(e) => syncDraft({ ...routeDraft, sourceKind: e.target.value })}
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                      >
                        <option value="protocol-reference">protocol-reference（协议文档）</option>
                        <option value="runtime-observation">runtime-observation（实测观察）</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        依据来源说明 (`source`)
                      </label>
                      <input
                        type="text"
                        value={String(routeDraft.source ?? '')}
                        onChange={(e) => syncDraft({ ...routeDraft, source: e.target.value })}
                        placeholder="如 OneLink 接入文档或实测批次"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        依据版本 (`sourceVersion`)
                      </label>
                      <input
                        type="text"
                        value={String(routeDraft.sourceVersion ?? '')}
                        onChange={(e) =>
                          syncDraft({ ...routeDraft, sourceVersion: e.target.value })
                        }
                        placeholder="如 2026-11-22"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Save as Template Inline Box */}
              {saveTplOpen && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5 text-xs">
                  <div className="font-semibold text-slate-800">
                    将当前路由配置另存为数据库动态快捷模板
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={newTplKey}
                      onChange={(e) => setNewTplKey(e.target.value)}
                      placeholder="唯一键 templateKey（如 custom-kling-v4）"
                      className="px-3 py-1.5 rounded-lg border border-slate-300 font-mono bg-white"
                    />
                    <input
                      type="text"
                      value={newTplLabel}
                      onChange={(e) => setNewTplLabel(e.target.value)}
                      placeholder="展示标题（如 可灵 v4 高清模板）"
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setSaveTplOpen(false)}
                      className="px-3 py-1 rounded border border-slate-300 bg-white text-slate-600 cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={savingTpl || !newTplKey.trim() || !newTplLabel.trim()}
                      onClick={handleSaveAsTemplate}
                      className="px-3 py-1 rounded bg-slate-900 text-white disabled:opacity-40 cursor-pointer"
                    >
                      {savingTpl ? '保存中…' : '确认存入模板表'}
                    </button>
                  </div>
                </div>
              )}

              {/* Pre-publish Diff Confirmation */}
              {publishPreview ? (
                <div className="rounded-xl bg-indigo-50/70 border border-indigo-200 p-4 space-y-3">
                  <div className="text-xs font-semibold text-indigo-950">
                    确认发布路由变更（发布前差异核对）
                    <span className="ml-2 font-mono">{publishPreview.operation}</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                    <div>
                      <div className="font-medium text-slate-600 mb-1">当前线上配置：</div>
                      <pre className="p-2.5 rounded-lg bg-white border border-slate-200 max-h-48 overflow-auto text-slate-700">
                        {currentBaselineRoute
                          ? JSON.stringify(currentBaselineRoute, null, 2)
                          : '（当前未配置此操作的路由）'}
                      </pre>
                    </div>
                    <div>
                      <div className="font-medium text-indigo-700 mb-1">待发布新配置：</div>
                      <pre className="p-2.5 rounded-lg bg-white border border-indigo-200 max-h-48 overflow-auto text-slate-900">
                        {JSON.stringify(publishPreview, null, 2)}
                      </pre>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={changeSummary}
                    onChange={(e) => setChangeSummary(e.target.value)}
                    placeholder="填写本次变更说明（记入变更审计）"
                    className="w-full px-3 py-2 text-xs rounded-lg bg-white border border-indigo-300 outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPublishPreview(null)}
                      className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700 cursor-pointer"
                    >
                      返回继续编辑
                    </button>
                    <button
                      type="button"
                      disabled={publishing}
                      onClick={handleConfirmPublish}
                      className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
                    >
                      {publishing ? '正在发布…' : '确认发布并写入版本历史'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSaveTplOpen((v) => !v)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" /> 另存为快捷模板
                    </button>
                    {currentBaselineRoute && (
                      <button
                        type="button"
                        disabled={deletingRoute}
                        onClick={handleDeleteCurrentRoute}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 text-xs text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> 删除当前路由
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      关闭
                    </button>
                    <button
                      type="button"
                      onClick={preparePublish}
                      className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium shadow-xs cursor-pointer"
                    >
                      预览差异并发布路由
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
