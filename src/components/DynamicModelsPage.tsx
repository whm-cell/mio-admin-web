import { AlertCircle, ArrowDown, ArrowUp, Check, History, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminApi, ApiClientError } from '../api';
import type { AdminDynamicSceneView, PlatformDefaultUsage } from '../types';
import { catalogErrorMessage } from './CreateModelModal';
import { useModelWorkspaceStore } from './modelWorkspaceStore';
import type { ModelWorkspaceStore } from './modelWorkspaceStore';
import { PlatformDefaultsCard } from './PlatformDefaultsCard';
import {
  SceneModelPicker,
  sceneModelKind,
  SceneModelLabel,
  sceneCatalog,
  sceneErrorMessage,
  useSceneModelPicker,
} from './SceneImageModelPicker';
import type { SceneCatalog, SceneDomain } from './SceneImageModelPicker';

const MAX_FALLBACKS = 5;

interface DynamicModelsPageProps {
  onOpenRevisions?: (targetId: string) => void;
  workspace?: ModelWorkspaceStore;
}

type SceneDraft = Pick<AdminDynamicSceneView, 'enabled' | 'primaryModelId' | 'fallbackModelIds'>;

function sceneDraftFromView(scene: AdminDynamicSceneView): SceneDraft {
  return {
    enabled: scene.enabled,
    primaryModelId: scene.primaryModelId,
    fallbackModelIds: [...scene.fallbackModelIds],
  };
}

function isDraftDirty(scene: AdminDynamicSceneView, draft: SceneDraft): boolean {
  if (scene.enabled !== draft.enabled) return true;
  if (scene.primaryModelId !== draft.primaryModelId) return true;
  if (scene.fallbackModelIds.length !== draft.fallbackModelIds.length) return true;
  return scene.fallbackModelIds.some((id, idx) => id !== draft.fallbackModelIds[idx]);
}

function HelpTip({ text }: { text: string }) {
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      className="inline-grid size-3.5 cursor-help place-items-center rounded-full border border-slate-300 text-[10px] leading-none text-slate-500"
    >
      ?
    </span>
  );
}

interface SceneModelFieldsProps {
  scene: Pick<AdminDynamicSceneView, 'sceneKey' | 'label' | 'modelStates'>;
  domain: SceneDomain;
  draft: SceneDraft;
  models: SceneCatalog | null;
  onLoaded: (models: SceneCatalog) => void;
  disabled: boolean;
  onChange: (draft: SceneDraft) => void;
}

function SceneModelFields({
  scene,
  domain,
  draft,
  models,
  onLoaded,
  disabled,
  onChange,
}: SceneModelFieldsProps) {
  const { picker, open, close } = useSceneModelPicker(domain, onLoaded);
  const { primaryModelId, fallbackModelIds } = draft;
  const primaryAction = primaryModelId ? '更换模型' : `选择${sceneModelKind[domain]}模型`;
  const triggerDisabled = disabled || picker !== null;

  function modelLabel(id: string) {
    return (
      <SceneModelLabel
        domain={domain}
        id={id}
        model={models?.get(id)}
        saved={scene.modelStates.find((state) => state.rawModelId === id)}
      />
    );
  }

  function selectPrimary(id: string | null) {
    onChange({
      ...draft,
      primaryModelId: id,
      fallbackModelIds: id ? fallbackModelIds.filter((item) => item !== id) : [],
    });
  }

  function moveFallback(index: number, delta: -1 | 1) {
    const next = [...fallbackModelIds];
    const target = index + delta;
    [next[index], next[target]] = [next[target], next[index]];
    onChange({ ...draft, fallbackModelIds: next });
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-2 px-4 py-3 md:grid-cols-[120px_minmax(0,1fr)] md:items-center">
        <label htmlFor={`scene-primary-${scene.sceneKey}`} className="font-medium text-slate-700">
          主模型
        </label>
        <div className="min-w-0 max-w-xl space-y-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              id={`scene-primary-${scene.sceneKey}`}
              aria-label={`${scene.label} ${primaryAction}`}
              aria-describedby={`scene-primary-value-${scene.sceneKey}`}
              aria-haspopup="dialog"
              disabled={triggerDisabled}
              onClick={() => void open('primary')}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-1 text-left hover:bg-slate-50 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-60"
            >
              <span
                id={`scene-primary-value-${scene.sceneKey}`}
                className="flex min-w-0 flex-1 text-slate-500"
              >
                {primaryModelId ? modelLabel(primaryModelId) : '未绑定主模型'}
              </span>
              <span className="shrink-0 font-medium text-indigo-700">{primaryAction}</span>
            </button>
            {primaryModelId && (
              <button
                type="button"
                aria-label={`清除 ${scene.label} 主模型及降级链`}
                title="清除主模型及降级链"
                disabled={disabled}
                onClick={() => selectPrimary(null)}
                className="shrink-0 rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          {draft.enabled && !primaryModelId && (
            <p role="alert" className="px-2 text-[11px] font-medium text-amber-800">
              启用场景前必须绑定主模型。
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 px-4 py-3 md:grid-cols-[120px_minmax(0,1fr)] md:items-start">
        <div className="flex items-center gap-1.5 font-medium text-slate-700 md:pt-1">
          <span>
            降级顺序{' '}
            <span className="text-slate-400 tabular-nums">
              ({fallbackModelIds.length}/{MAX_FALLBACKS})
            </span>
          </span>
          <HelpTip text="主模型不可用、上游限流或服务报错时按顺序切换。超时、鉴权或参数错误时不自动重试。" />
        </div>
        <div className="min-w-0 max-w-xl space-y-1">
          {fallbackModelIds.length > 0 && (
            <ol className="divide-y divide-slate-100">
              {fallbackModelIds.map((id, index) => (
                <li key={id} className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50">
                  <span className="w-4 shrink-0 tabular-nums text-slate-400">{index + 1}.</span>
                  {modelLabel(id)}
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      aria-label={`上移降级模型 ${id}`}
                      disabled={disabled || index === 0}
                      onClick={() => moveFallback(index, -1)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-30"
                    >
                      <ArrowUp className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`下移降级模型 ${id}`}
                      disabled={disabled || index === fallbackModelIds.length - 1}
                      onClick={() => moveFallback(index, 1)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-30"
                    >
                      <ArrowDown className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`移除降级模型 ${id}`}
                      disabled={disabled}
                      onClick={() =>
                        onChange({
                          ...draft,
                          fallbackModelIds: fallbackModelIds.filter((item) => item !== id),
                        })
                      }
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-30"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          )}
          {primaryModelId && fallbackModelIds.length < MAX_FALLBACKS && (
            <button
              type="button"
              aria-label={`${scene.label} 添加降级模型`}
              aria-haspopup="dialog"
              disabled={triggerDisabled}
              onClick={() => void open('fallback')}
              className="rounded-md px-2 py-1 font-medium text-indigo-700 hover:bg-indigo-50 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50"
            >
              + 添加降级模型
            </button>
          )}
        </div>
      </div>

      {picker && (
        <SceneModelPicker
          domain={domain}
          models={models}
          excludedIds={
            picker.target === 'fallback' && primaryModelId
              ? [primaryModelId, ...fallbackModelIds]
              : undefined
          }
          loading={picker.loading}
          error={picker.error}
          onRetry={() => void open(picker.target)}
          onClose={close}
          onSelect={(id) => {
            if (picker.target === 'primary') selectPrimary(id);
            else onChange({ ...draft, fallbackModelIds: [...fallbackModelIds, id] });
            close();
          }}
        />
      )}
    </>
  );
}

interface SceneBindingCardProps {
  scene: AdminDynamicSceneView;
  models: SceneCatalog | null;
  onLoaded: (models: SceneCatalog) => void;
  onSaved: (updated: AdminDynamicSceneView) => void;
  onRefresh: () => Promise<void>;
  refreshing: boolean;
  onOpenRevisions?: (targetId: string) => void;
}

function SceneBindingCard({
  scene,
  models,
  onLoaded,
  onSaved,
  onRefresh,
  refreshing,
  onOpenRevisions,
}: SceneBindingCardProps) {
  const [draft, setDraft] = useState<SceneDraft>(() => sceneDraftFromView(scene));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setDraft(sceneDraftFromView(scene));
    setConflict(false);
    setError(null);
  }, [scene]);

  const { domain } = scene;
  const supported = domain === 'image' || domain === 'video' || domain === 'chat';
  const dirty = isDraftDirty(scene, draft);
  const missingPrimaryWhileEnabled = draft.enabled && !draft.primaryModelId;

  function edit(next: SceneDraft) {
    setDraft(next);
    setSavedNotice(false);
    if (!conflict) setError(null);
  }

  const handleSave = async () => {
    if (saving || missingPrimaryWhileEnabled) return;
    setSaving(true);
    setError(null);
    setSavedNotice(false);
    setConflict(false);
    try {
      const res = await adminApi.updateDynamicModel(scene.sceneKey, {
        expectedRevision: scene.revision,
        enabled: draft.enabled,
        primaryModelId: draft.primaryModelId,
        fallbackModelIds: draft.fallbackModelIds,
      });
      onSaved(res.item);
      setSavedNotice(true);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'SETTINGS_CONFLICT') {
        setConflict(true);
      }
      setError(sceneErrorMessage(err, '保存场景配置失败'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <article
      aria-labelledby={`scene-title-${scene.sceneKey}`}
      className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <h3
            id={`scene-title-${scene.sceneKey}`}
            title={scene.label}
            className="truncate text-sm font-semibold text-slate-900"
          >
            {scene.label}
          </h3>
          {savedNotice && !dirty && (
            <span role="status" className="inline-flex items-center gap-1 text-emerald-700">
              <Check className="h-3.5 w-3.5" /> 已保存
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {onOpenRevisions && (
            <button
              type="button"
              onClick={() => onOpenRevisions(scene.sceneKey)}
              className="inline-flex items-center gap-1 text-slate-500 hover:text-indigo-700 cursor-pointer"
            >
              <History className="h-3.5 w-3.5" /> 变更记录
            </button>
          )}
          <label className="inline-flex items-center gap-1.5 font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              aria-label={`启用 ${scene.label}`}
              checked={draft.enabled}
              disabled={!supported || saving || refreshing}
              onChange={(event) => edit({ ...draft, enabled: event.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            {draft.enabled ? '已启用' : '未启用'}
          </label>
        </div>
      </div>

      {/* Inline Error */}
      {error && (
        <div
          role="alert"
          className="px-4 py-2.5 bg-rose-50 text-rose-700 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {error}
          </span>
          {conflict && (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void onRefresh()}
              className="px-2.5 py-1 rounded bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 font-medium cursor-pointer"
            >
              刷新最新配置
            </button>
          )}
        </div>
      )}

      {supported ? (
        <SceneModelFields
          scene={scene}
          domain={domain}
          draft={draft}
          models={models}
          onLoaded={onLoaded}
          disabled={saving || refreshing}
          onChange={edit}
        />
      ) : (
        <p className="px-4 py-3 text-slate-500">暂不支持配置此类场景。</p>
      )}

      {/* Dirty-only Save Bar */}
      {(dirty || saving) && (
        <div className="px-4 py-2.5 bg-slate-50/70 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={saving || refreshing}
            onClick={() => {
              setDraft(sceneDraftFromView(scene));
              setConflict(false);
              setError(null);
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            放弃修改
          </button>
          <button
            type="button"
            disabled={saving || refreshing || missingPrimaryWhileEnabled}
            onClick={() => void handleSave()}
            className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-medium cursor-pointer"
          >
            {saving ? '保存中…' : '保存场景配置'}
          </button>
        </div>
      )}
    </article>
  );
}

export function DynamicModelsPage({ onOpenRevisions, workspace }: DynamicModelsPageProps) {
  const fallbackWorkspace = useModelWorkspaceStore();
  const store = workspace ?? fallbackWorkspace;
  const {
    isLoaded,
    hasDynamicScenes,
    loadDynamicScenes,
    ensureModels,
    refreshModels,
    setPlatformDefaults,
    updateDynamicScene,
  } = store;
  const scenes = store.dynamicScenes;
  const allModels = store.models?.items ?? null;
  const platformDefaults = store.models?.platformDefaults ?? null;
  const [pickerCatalog, setPickerCatalog] = useState<SceneCatalog | null>(null);
  const sceneModels = useMemo(
    () => pickerCatalog ?? (allModels ? sceneCatalog(allModels) : null),
    [allModels, pickerCatalog],
  );
  const [loading, setLoading] = useState(() => !(store.dynamicScenesLoaded && store.modelsLoaded));
  const [error, setError] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [savingDefault, setSavingDefault] = useState(false);
  const [defaultError, setDefaultError] = useState<string | null>(null);

  const loadAll = useCallback(
    async (force = true) => {
      if (!force && isLoaded('dynamicScenes') && isLoaded('models')) return;
      setLoading(true);
      setError(null);
      setCatalogError(null);
      const hadScenes = hasDynamicScenes();
      const [scenesResult, modelsResult] = await Promise.allSettled([
        loadDynamicScenes({ force, deferCommit: force && hadScenes }),
        force ? refreshModels() : ensureModels(),
      ]);
      if (scenesResult.status === 'fulfilled') {
        // 首次可单独展示场景，刷新目录失败时保留原场景和对应的未保存草稿。
        if (!(modelsResult.status === 'rejected' && hadScenes)) {
          scenesResult.value.commit();
        }
      } else {
        setError(sceneErrorMessage(scenesResult.reason, '加载垂直业务配置失败'));
      }
      if (modelsResult.status === 'fulfilled') {
        setPickerCatalog(null);
      } else {
        setCatalogError(catalogErrorMessage(modelsResult.reason, '加载模型目录失败'));
      }
      setLoading(false);
    },
    [ensureModels, hasDynamicScenes, isLoaded, loadDynamicScenes, refreshModels],
  );

  const refreshAll = useCallback(() => loadAll(true), [loadAll]);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const handleDefaultChange = async (usage: PlatformDefaultUsage, rawModelId: string | null) => {
    if (savingDefault) return false;
    setSavingDefault(true);
    setDefaultError(null);
    try {
      const res = await adminApi.setPlatformDefault(usage, rawModelId);
      setPlatformDefaults(res.platformDefaults);
      return true;
    } catch (err) {
      setDefaultError(catalogErrorMessage(err, '更新平台默认模型失败'));
      return false;
    } finally {
      setSavingDefault(false);
    }
  };

  return (
    <div className="space-y-4">
      <PlatformDefaultsCard
        items={allModels}
        platformDefaults={platformDefaults}
        candidatesError={catalogError}
        saving={savingDefault}
        error={defaultError}
        onChange={handleDefaultChange}
      />

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold text-slate-900">
              垂直业务场景{' '}
              <span className="text-slate-400 font-normal tabular-nums">({scenes.length})</span>
            </h2>
            <HelpTip text="公开或隐藏模型均可选，需启用对应的图片、视频或支持图片输入的对话路由。场景未启用或没有可用模型时不会回退到平台默认模型。" />
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAll()}
            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> 刷新
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700"
          >
            {error}
          </div>
        )}

        {loading && scenes.length === 0 ? (
          <div className="rounded-xl bg-white border border-slate-200 py-10 text-center text-xs text-slate-400">
            正在加载垂直业务场景…
          </div>
        ) : scenes.length === 0 ? (
          <div className="rounded-xl bg-white border border-slate-200 py-10 text-center text-xs text-slate-400">
            当前暂无已注册的垂直业务场景
          </div>
        ) : (
          <div className="space-y-3">
            {scenes.map((scene) => (
              <SceneBindingCard
                key={scene.sceneKey}
                scene={scene}
                models={sceneModels}
                onLoaded={setPickerCatalog}
                refreshing={loading}
                onSaved={updateDynamicScene}
                onRefresh={refreshAll}
                onOpenRevisions={onOpenRevisions}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
