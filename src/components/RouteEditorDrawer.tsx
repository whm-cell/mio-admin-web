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
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { adminApi } from '../api';
import { hasMediaInputs } from './inputMediaFormats';
import { routeForOperation, useRouteEditor } from './useRouteEditor';
import { PROVIDER_OPERATIONS } from '../types';
import type {
  AdminModelItem,
  Category,
  MediaProtocol,
  ProviderOperation,
  RouteTemplateItem,
} from '../types';
import { MediaRouteStatus, useMediaPreview } from './MediaProtocolSummary';
import { OPERATION_LABELS } from './providerOperations';
import { ModelMetadataSection, PublishDiffBox } from './RouteDrawerSections';
import type { RouteFormDrivers } from './routeFormHelpers';
import { imageRouteChoices } from './routeFormHelpers';
import { RouteModalityForm } from './RouteModalityForm';

interface RouteEditorDrawerProps {
  model: AdminModelItem;
  templates: RouteTemplateItem[];
  mediaProtocols?: MediaProtocol[];
  drivers: RouteFormDrivers;
  categories: Category[];
  catalogRefreshAlert: ReactNode;
  onClose: () => void;
  onSaved: () => void;
  onTemplateSaved: () => Promise<void>;
  onOpenRevisions?: (rawModelId: string) => void;
}

export function RouteEditorDrawer({
  model,
  templates,
  mediaProtocols,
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

  const [templateRefreshFailed, setTemplateRefreshFailed] = useState(false);

  const [routeError, setRouteError] = useState<string | null>(null);

  useEffect(() => {
    setUserVisible(model.policy.userVisible);
    setDisplayLabel(model.displayLabel ?? '');
    setVendorLabel(model.vendorLabel ?? '');
    setCategory(model.category ?? '');
    setDescription(model.description ?? '');
    setCallNotes(model.policy.callNotes ?? '');
  }, [model]);

  const state = useRouteEditor(model, templates, drivers, mediaProtocols);
  const { matchingTemplates, selectedTemplateId, applyTemplate } = state;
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

  const upstreamDescription =
    typeof model.benchmarkMetadata?.description === 'string' &&
    model.benchmarkMetadata.description.trim()
      ? model.benchmarkMetadata.description.trim()
      : null;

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
            {upstreamDescription && (
              <div>
                <h3 className="text-xs font-semibold tracking-wider text-slate-500 mb-2">
                  上游原始描述
                </h3>
                <div className="rounded-xl bg-white border border-slate-200 p-3.5 text-xs">
                  <p className="text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                    {upstreamDescription}
                  </p>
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
              <RouteDraftFields state={state} drivers={drivers} model={model} />
              <RouteEditorActions
                state={state}
                onClose={onClose}
                onSaved={onSaved}
                targetModelId={targetModelId}
                onTemplateSaved={onTemplateSaved}
                setTemplateRefreshFailed={setTemplateRefreshFailed}
                setRouteError={setRouteError}
                setModelNotice={setModelNotice}
              />
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

type Editor = ReturnType<typeof useRouteEditor>;

function RouteDraftFields({
  state,
  drivers,
  model,
}: Pick<RouteEditorDrawerProps, 'model' | 'drivers'> & { state: Editor }) {
  const {
    editor,
    activeOperation,
    switchOperation,
    switchToVisual,
    replaceEditor,
    jsonError,
    routeDraft,
    dynamicUiHints,
    syncDraft,
    applyFetchedDraft,
    currentBaselineRoute,
  } = state;
  const { mode: editorMode, text: jsonText } = editor;
  const pull = { rawModelId: model.rawModelId, onApply: applyFetchedDraft };
  // The endpoint selects the document from the persisted protocol, never the unsaved draft.
  const canFetchFormats =
    model.rawModelId &&
    currentBaselineRoute &&
    currentBaselineRoute.vendor === routeDraft.vendor &&
    currentBaselineRoute.driver === routeDraft.driver &&
    currentBaselineRoute.submitPath === routeDraft.submitPath &&
    hasMediaInputs(currentBaselineRoute, activeOperation);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-slate-900">2. 协议路由与参数规格</h3>
          <select
            aria-label="切换路由操作"
            value={activeOperation}
            onChange={(e) => switchOperation(e.target.value as ProviderOperation)}
            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-indigo-700 cursor-pointer"
          >
            {PROVIDER_OPERATIONS.map((operation) => (
              <option key={operation} value={operation}>
                {OPERATION_LABELS[operation]}
                {routeForOperation(model, operation) ? '（已配置）' : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs">
            <button
              type="button"
              onClick={switchToVisual}
              aria-pressed={editorMode === 'visual'}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                editorMode === 'visual' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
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
                editorMode === 'json' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" /> JSON
            </button>
          </div>
        </div>
      </div>
      {state.supportsPreview && (
        <MediaRouteStatus
          model={model}
          operation={activeOperation}
          protocol={state.protocol}
          missingTemplate={!!state.protocol && !state.protocolTemplate}
          draft={routeDraft}
        />
      )}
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
          protocol={state.protocol}
          protocolTemplate={state.protocolTemplate}
          routeDraft={routeDraft}
          drivers={drivers}
          dynamicUiHints={dynamicUiHints}
          onChange={syncDraft}
          specPull={pull}
          formatPull={canFetchFormats ? pull : undefined}
        />
      )}
    </>
  );
}

function RouteEditorActions({
  state,
  onClose,
  onSaved,
  targetModelId,
  onTemplateSaved,
  setTemplateRefreshFailed,
  setRouteError,
  setModelNotice,
}: Pick<RouteEditorDrawerProps, 'onClose' | 'onSaved' | 'onTemplateSaved'> & {
  targetModelId: string;
  state: Editor;
  setTemplateRefreshFailed: (failed: boolean) => void;
  setRouteError: (error: string | null) => void;
  setModelNotice: (notice: string) => void;
}) {
  const {
    activeOperation,
    currentBaselineRoute,
    publishPreview,
    setPublishPreview,
    preparePublish,
    readRouteForWrite,
  } = state;
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [newTplKey, setNewTplKey] = useState('');
  const [newTplLabel, setNewTplLabel] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);
  const [changeSummary, setChangeSummary] = useState('');
  const [publishing, setPublishing] = useState(false);
  const preflight = useMediaPreview(publishPreview, state.supportsPreview);
  const [deletingRoute, setDeletingRoute] = useState(false);
  const handleDeleteCurrentRoute = async () => {
    if (!currentBaselineRoute) return;
    if (
      !window.confirm(
        `确认删除模型 ${targetModelId} 的 ${activeOperation} 路由吗？删除后该能力将变为未就绪状态（可从历史版本恢复）。`,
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
    setModelNotice(`已将当前路由另存为快捷模板「${newTplLabel.trim()}」`);
    try {
      await onTemplateSaved();
      setTemplateRefreshFailed(false);
    } catch {
      setTemplateRefreshFailed(true);
    } finally {
      setSavingTpl(false);
    }
  };

  const handleConfirmPublish = async () => {
    if (!publishPreview || publishing || preflight.blocked) return;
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

  return (
    <>
      {saveTplOpen && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5 text-xs">
          <div className="font-semibold text-slate-800">另存为快捷配置模板</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <input
              type="text"
              aria-label="模板标识"
              value={newTplKey}
              onChange={(e) => setNewTplKey(e.target.value)}
              placeholder="模板标识（如 custom-kling-v4）"
              className="px-3 py-1.5 rounded-lg border border-slate-300 font-mono bg-white"
            />
            <input
              type="text"
              aria-label="模板名称"
              value={newTplLabel}
              onChange={(e) => setNewTplLabel(e.target.value)}
              placeholder="模板名称（如 可灵 v4 高清模板）"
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
              {savingTpl ? '保存中…' : '保存模板'}
            </button>
          </div>
        </div>
      )}
      {publishPreview ? (
        <PublishDiffBox
          currentBaselineRoute={currentBaselineRoute}
          publishPreview={publishPreview}
          preflight={preflight}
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
              onClick={() => {
                setRouteError(null);
                preparePublish();
              }}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium shadow-xs cursor-pointer"
            >
              预览差异并发布路由
            </button>
          </div>
        </div>
      )}
    </>
  );
}
