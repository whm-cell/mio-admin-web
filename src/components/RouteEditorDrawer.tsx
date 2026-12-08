import {
  AlertCircle,
  BookmarkPlus,
  Code2,
  EyeOff,
  History,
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
import { readChatCapabilities } from './ChatRouteForm';
import { OPERATION_LABELS } from './providerOperations';
import { ModelMetadataSection, PublishDiffBox } from './RouteDrawerSections';
import type { RouteDraft, RouteFormDrivers } from './routeFormHelpers';
import {
  createScaffoldRoute,
  imageRouteChoices,
  validateChatOutputBudget,
} from './routeFormHelpers';
import { RouteModalityForm } from './RouteModalityForm';

interface RouteEditorDrawerProps {
  model: AdminModelItem;
  templates: RouteTemplateItem[];
  drivers: RouteFormDrivers;
  categories: Category[];
  catalogRefreshAlert: ReactNode;
  onClose: () => void;
  onSaved: () => void;
  onTemplateSaved: () => Promise<void>;
  onOpenRevisions?: (rawModelId: string) => void;
}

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

  const capabilities = readChatCapabilities(route);
  const capacityFields = ['contextWindow', 'maxOutputTokens'];
  const draftCapabilities = draft?.operation === 'chat' ? readChatCapabilities(draft) : {};
  if (!capacityFields.some((field) => Object.hasOwn(draftCapabilities, field))) {
    delete capabilities.maxOutputTokens;
    return route;
  }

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
    mode: route ? 'visual' : 'json',
    route,
    text: route ? JSON.stringify(route, null, 2) : '',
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
  onOpenRevisions,
}: RouteEditorDrawerProps) {
  const targetModelId = model.rawModelId;

  const [userVisible, setUserVisible] = useState(true);
  const [displayLabel, setDisplayLabel] = useState('');
  const [vendorLabel, setVendorLabel] = useState('');
  const [category, setCategory] = useState<string>('');
  const [description, setDescription] = useState('');
  const [callNotes, setCallNotes] = useState('');
  const [savingModel, setSavingModel] = useState(false);
  const [modelNotice, setModelNotice] = useState<string | null>(null);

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

  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [newTplKey, setNewTplKey] = useState('');
  const [newTplLabel, setNewTplLabel] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);
  const [templateRefreshFailed, setTemplateRefreshFailed] = useState(false);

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

  const applyFetchedDraft = (expected: RouteDraft, route: RouteDraft) => {
    setEditor((current) =>
      current.mode === 'visual' && current.route === expected
        ? { ...current, route, text: JSON.stringify(route, null, 2) }
        : current,
    );
    setPublishPreview(null);
  };

  const applyTemplate = (tpl: RouteTemplateItem) => {
    let draft = editor.route;
    const wasEmptyFallbackJson = editorMode === 'json' && editor.route === null && !jsonText.trim();
    if (tpl.operation === 'chat' && editorMode === 'json' && jsonText.trim()) {
      try {
        draft = parseRouteJson(jsonText);
      } catch {
        // Recover unfinished JSON using last available draft.
      }
    }
    const route = routeFromTemplate(tpl, targetModelId, draft);
    replaceEditor({
      ...editor,
      mode: wasEmptyFallbackJson ? 'visual' : editorMode,
      templateId: tpl.id,
      route,
      text: JSON.stringify(route, null, 2),
    });
  };

  const currentBaselineRoute = routeForOperation(
    model,
    publishPreview?.operation ?? activeOperation,
  );
  const matchingTemplates = useMemo(
    () => templates.filter((template) => template.operation === activeOperation),
    [templates, activeOperation],
  );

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
    return { sizes: [...sizes], ratios: [...ratios], formats: [...formats] };
  }, [matchingTemplates, selectedTemplateId, routeDraft.driver]);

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
      mode,
      route,
    });
  };

  const switchToVisual = () => {
    if (editorMode === 'visual') return;
    if (!jsonText.trim()) {
      const scaffold = createScaffoldRoute(
        activeOperation,
        {
          chat: drivers.chat,
          image: drivers.image,
          video: drivers.video ?? [],
          audio: drivers.audio ?? [],
        },
        targetModelId,
      );
      replaceEditor({
        ...editor,
        mode: 'visual',
        route: scaffold,
        text: JSON.stringify(scaffold, null, 2),
      });
      return;
    }
    const route = readEditorJson();
    if (route) applyParsedRoute(route, 'visual');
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

  const hasUpstreamInfo =
    model.originSource !== 'admin-manual' ||
    typeof model.benchmarkMetadata?.description === 'string' ||
    model.userDiscoveredCount > 0 ||
    verifiedCount > 0;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
      <div className="w-full max-w-5xl bg-white h-full shadow-2xl flex flex-col overflow-hidden border-l border-slate-200">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-mono text-base font-semibold text-slate-900 truncate">
              {targetModelId}
            </span>
            {!userVisible && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-slate-200 text-slate-700 shrink-0">
                <EyeOff className="h-3 w-3" /> C 端隐藏
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {onOpenRevisions && (
              <button
                type="button"
                onClick={() => onOpenRevisions(targetModelId)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <History className="h-3.5 w-3.5" /> 查看变更历史
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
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

        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[310px_1fr] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-y-auto">
          <div className="p-5 bg-slate-50/60 space-y-5 overflow-y-auto">
            {hasUpstreamInfo && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  上游参考与实测概况
                </h3>
                <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-2.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">来源</span>
                    <span className="font-mono font-medium text-slate-800">
                      {model.originSource}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">归属厂商</span>
                    <span className="font-medium text-slate-800">{upstreamOwnedBy}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">发现 / 实测</span>
                    <span className="font-medium text-slate-800 tabular-nums">
                      {model.userDiscoveredCount} 人发现 · {verifiedCount} 人实测
                    </span>
                  </div>
                  {typeof model.benchmarkMetadata?.description === 'string' &&
                    model.benchmarkMetadata.description && (
                      <div className="pt-2 border-t border-slate-100">
                        <div className="text-slate-500 mb-1">上游原始描述：</div>
                        <p className="text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                          {upstreamDescription}
                        </p>
                      </div>
                    )}
                </div>
              </div>
            )}

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                快捷配置模板 ({matchingTemplates.length})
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

            <ModelMetadataSection
              model={model}
              categories={categories}
              userVisible={userVisible}
              displayLabel={displayLabel}
              vendorLabel={vendorLabel}
              category={category}
              description={description}
              callNotes={callNotes}
              savingModel={savingModel}
              modelNotice={modelNotice}
              onUserVisibleChange={setUserVisible}
              onDisplayLabelChange={setDisplayLabel}
              onVendorLabelChange={setVendorLabel}
              onCategoryChange={setCategory}
              onDescriptionChange={setDescription}
              onCallNotesChange={setCallNotes}
              onSave={() => void handleSaveModelMetadata()}
            />

            <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">2. 协议路由与参数规格</h3>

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
                </div>
              </div>

              {editorMode === 'json' ? (
                <div className="space-y-2">
                  {!jsonText.trim() && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span>
                        当前操作暂无已配路由或默认模板，可点左侧快捷模板填充，或直接切到可视化表单配置。
                      </span>
                      <button
                        type="button"
                        onClick={switchToVisual}
                        className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white font-medium shrink-0 cursor-pointer"
                      >
                        进入可视化表单配置
                      </button>
                    </div>
                  )}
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
                <RouteModalityForm
                  operation={activeOperation}
                  routeDraft={routeDraft}
                  drivers={drivers}
                  dynamicUiHints={dynamicUiHints}
                  onChange={syncDraft}
                  specPull={{ rawModelId: targetModelId, onApply: applyFetchedDraft }}
                />
              )}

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
                      onClick={() => void handleSaveAsTemplate()}
                      className="px-3 py-1 rounded bg-slate-900 text-white disabled:opacity-40 cursor-pointer"
                    >
                      {savingTpl ? '保存中…' : '确认存入模板表'}
                    </button>
                  </div>
                </div>
              )}

              {publishPreview ? (
                <PublishDiffBox
                  currentBaselineRoute={currentBaselineRoute}
                  publishPreview={publishPreview}
                  changeSummary={changeSummary}
                  publishing={publishing}
                  onChangeSummary={setChangeSummary}
                  onCancel={() => setPublishPreview(null)}
                  onConfirm={() => void handleConfirmPublish()}
                />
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
                        onClick={() => void handleDeleteCurrentRoute()}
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
