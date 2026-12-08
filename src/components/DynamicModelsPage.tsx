import { AlertCircle, ArrowDown, ArrowUp, Check, History, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { adminApi, ApiClientError } from '../api';
import type {
  AdminDynamicSceneModelState,
  AdminDynamicSceneView,
  AdminModelItem,
  AdminPlatformDefaultItem,
  PlatformDefaultUsage,
  ProviderOperation,
} from '../types';
import { catalogErrorMessage } from './CreateModelModal';
import { PlatformDefaultsCard } from './PlatformDefaultsCard';
import { OPERATION_LABELS } from './providerOperations';

const MAX_FALLBACKS = 5;

const UNAVAILABLE_REASON_LABELS: Record<string, string> = {
  MODEL_NOT_FOUND: '模型已删除',
  MODEL_ROUTE_DISABLED: '路由已停用',
  ADAPTER_PENDING: '路由未就绪',
  MODEL_CONTEXT_WINDOW_REQUIRED: '缺少上下文窗口配置',
  MODEL_MAX_OUTPUT_TOKENS_REQUIRED: '缺少最大输出配置',
};

function readableUnavailableReason(reason: string | undefined): string {
  if (!reason) return '当前不可用';
  return UNAVAILABLE_REASON_LABELS[reason] ?? '路由未就绪';
}

interface DynamicModelsPageProps {
  onOpenRevisions?: (targetId: string) => void;
}

interface SceneDraft {
  enabled: boolean;
  primaryModelId: string | null;
  fallbackModelIds: string[];
}

function originShortLabel(origin: AdminModelItem['originSource'] | null): string {
  if (origin === 'admin-manual') return '手动';
  if (origin === 'onelink-import' || origin === 'route-import') return 'OneLink';
  return '未知';
}

function isSceneOperationCandidate(item: AdminModelItem, operation: ProviderOperation): boolean {
  if (operation === 'chat') {
    return item.chatRouteMeta?.enabled === true;
  }
  if (operation === 'image.generate') {
    return item.imageRouteMeta?.enabled === true && item.imageRouteMeta.runtimeAvailable !== false;
  }
  if (operation === 'video.generate') {
    return item.videoRouteMeta?.enabled === true && item.videoRouteMeta.runtimeAvailable !== false;
  }
  const audio = item.audioRoutes.find((route) => route.operation === operation);
  return audio?.enabled === true && audio.runtimeAvailable !== false;
}

function formatCandidateOption(item: AdminModelItem): string {
  const name =
    item.displayLabel && item.displayLabel !== item.rawModelId
      ? `${item.displayLabel} (${item.rawModelId})`
      : item.rawModelId;
  const origin = originShortLabel(item.originSource);
  const vis = item.policy.userVisible ? '公开' : '隐藏';
  return `${name} · ${origin}/${vis}`;
}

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

interface SceneBindingCardProps {
  scene: AdminDynamicSceneView;
  allModels: AdminModelItem[];
  onSaved: (updated: AdminDynamicSceneView) => void;
  onRefresh: () => Promise<void>;
  onOpenRevisions?: (targetId: string) => void;
}

function SceneBindingCard({
  scene,
  allModels,
  onSaved,
  onRefresh,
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
  }, [scene]);

  const candidates = allModels.filter((item) =>
    isSceneOperationCandidate(item, scene.requiredOperation),
  );
  const modelMap = new Map(allModels.map((item) => [item.rawModelId, item]));
  const stateMap = new Map<string, AdminDynamicSceneModelState>(
    scene.modelStates.map((st) => [st.rawModelId, st]),
  );

  const primaryOptions =
    draft.primaryModelId && !candidates.some((c) => c.rawModelId === draft.primaryModelId)
      ? [
          ...(modelMap.get(draft.primaryModelId) ? [modelMap.get(draft.primaryModelId)!] : []),
          ...candidates,
        ]
      : candidates;

  const availableForFallback = candidates.filter(
    (c) => c.rawModelId !== draft.primaryModelId && !draft.fallbackModelIds.includes(c.rawModelId),
  );

  const dirty = isDraftDirty(scene, draft);
  const missingPrimaryWhileEnabled = draft.enabled && !draft.primaryModelId;

  const getModelIssue = (
    rawModelId: string,
  ): { unavailable?: string; upstreamMissing: boolean } => {
    const model = modelMap.get(rawModelId);
    const savedState = stateMap.get(rawModelId);
    const origin = model?.originSource ?? savedState?.originSource ?? null;
    const inLatestProbe = model ? model.inLatestProbe : (savedState?.inLatestProbe ?? false);
    const ready = model
      ? isSceneOperationCandidate(model, scene.requiredOperation)
      : savedState?.status === 'ready';
    return {
      unavailable: ready ? undefined : readableUnavailableReason(savedState?.reason),
      upstreamMissing:
        origin !== 'admin-manual' && Boolean(model?.inBenchmarkCatalog) && !inLatestProbe,
    };
  };

  const handlePrimaryChange = (nextId: string) => {
    const primaryModelId = nextId || null;
    setDraft((prev) => ({
      ...prev,
      primaryModelId,
      fallbackModelIds: primaryModelId
        ? prev.fallbackModelIds.filter((id) => id !== primaryModelId)
        : [],
    }));
    setSavedNotice(false);
    setError(null);
  };

  const handleAddFallback = (modelId: string) => {
    if (!modelId || draft.fallbackModelIds.length >= MAX_FALLBACKS) return;
    if (modelId === draft.primaryModelId || draft.fallbackModelIds.includes(modelId)) return;
    setDraft((prev) => ({
      ...prev,
      fallbackModelIds: [...prev.fallbackModelIds, modelId],
    }));
    setSavedNotice(false);
  };

  const moveFallback = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.fallbackModelIds.length) return;
    setDraft((prev) => {
      const next = [...prev.fallbackModelIds];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved!);
      return { ...prev, fallbackModelIds: next };
    });
    setSavedNotice(false);
  };

  const removeFallback = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      fallbackModelIds: prev.fallbackModelIds.filter((item) => item !== id),
    }));
    setSavedNotice(false);
  };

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
      setError(catalogErrorMessage(err, '保存场景配置失败'));
    } finally {
      setSaving(false);
    }
  };

  const primaryIssue = draft.primaryModelId ? getModelIssue(draft.primaryModelId) : null;

  return (
    <article
      aria-labelledby={`scene-title-${scene.sceneKey}`}
      className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 text-xs"
    >
      {/* Card Header */}
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h3
            id={`scene-title-${scene.sceneKey}`}
            title={`${scene.sceneKey} · ${scene.requiredOperation}`}
            className="text-sm font-semibold text-slate-900"
          >
            {scene.label}
          </h3>
          <span title={scene.requiredOperation} className="text-slate-500">
            · {OPERATION_LABELS[scene.requiredOperation]}
          </span>
          {scene.consumerStatus !== 'active' && (
            <span
              title="业务调用端尚未接入该场景，可提前完成模型绑定"
              className="px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[11px]"
            >
              待业务接入
            </span>
          )}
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
              disabled={saving}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, enabled: e.target.checked }));
                setSavedNotice(false);
              }}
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
              onClick={() => void onRefresh()}
              className="px-2.5 py-1 rounded bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 font-medium cursor-pointer"
            >
              刷新最新配置
            </button>
          )}
        </div>
      )}

      {/* Primary Model Row */}
      <div className="px-4 py-3 grid grid-cols-1 md:grid-cols-[120px_1fr] gap-2 md:items-center">
        <label htmlFor={`scene-primary-${scene.sceneKey}`} className="font-medium text-slate-700">
          主模型
        </label>
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <select
              id={`scene-primary-${scene.sceneKey}`}
              aria-label={`${scene.label} 主模型`}
              value={draft.primaryModelId ?? ''}
              disabled={saving}
              onChange={(e) => handlePrimaryChange(e.target.value)}
              className="w-full max-w-xl rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-800 outline-none focus:border-indigo-500 truncate"
            >
              <option value="">
                {primaryOptions.length > 0 ? '未绑定主模型' : '暂无可用候选模型'}
              </option>
              {draft.primaryModelId &&
                !primaryOptions.some((item) => item.rawModelId === draft.primaryModelId) && (
                  <option value={draft.primaryModelId}>
                    {draft.primaryModelId} (不在当前目录)
                  </option>
                )}
              {primaryOptions.map((item) => (
                <option key={item.rawModelId} value={item.rawModelId}>
                  {formatCandidateOption(item)}
                </option>
              ))}
            </select>
            {primaryIssue?.unavailable && (
              <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 font-medium">
                {primaryIssue.unavailable}
              </span>
            )}
            {primaryIssue?.upstreamMissing && (
              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                上游已消失
              </span>
            )}
          </div>
          {missingPrimaryWhileEnabled && (
            <p role="alert" className="text-[11px] font-medium text-amber-800">
              启用场景前必须绑定一个就绪的主模型。
            </p>
          )}
        </div>
      </div>

      {/* Fallback Chain Row */}
      <div className="px-4 py-3 grid grid-cols-1 md:grid-cols-[120px_1fr] gap-2 md:items-start">
        <div className="flex items-center gap-1.5 font-medium text-slate-700 md:pt-1">
          <span>
            降级顺序{' '}
            <span className="text-slate-400 tabular-nums">
              ({draft.fallbackModelIds.length}/{MAX_FALLBACKS})
            </span>
          </span>
          <HelpTip text="主模型不可用或上游限流、服务报错时按顺序切换；超时或鉴权/参数错误不自动重试" />
        </div>

        <div className="space-y-2 min-w-0 max-w-xl">
          {draft.fallbackModelIds.length > 0 && (
            <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {draft.fallbackModelIds.map((id, index) => {
                const model = modelMap.get(id);
                const savedState = stateMap.get(id);
                const origin = originShortLabel(
                  model?.originSource ?? savedState?.originSource ?? null,
                );
                const vis = (model ? model.policy.userVisible : savedState?.userVisible)
                  ? '公开'
                  : '隐藏';
                const issue = getModelIssue(id);
                return (
                  <li
                    key={id}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-slate-50"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-mono text-slate-400 tabular-nums w-4 shrink-0">
                        {index + 1}.
                      </span>
                      <span className="font-mono text-slate-900 truncate" title={id}>
                        {id}
                      </span>
                      <span className="text-[11px] text-slate-500 shrink-0">
                        {origin} · {vis}
                      </span>
                      {issue.unavailable && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-medium shrink-0">
                          {issue.unavailable}
                        </span>
                      )}
                      {issue.upstreamMissing && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] shrink-0">
                          上游已消失
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`上移降级模型 ${id}`}
                        disabled={saving || index === 0}
                        onClick={() => moveFallback(index, -1)}
                        className="p-1 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`下移降级模型 ${id}`}
                        disabled={saving || index === draft.fallbackModelIds.length - 1}
                        onClick={() => moveFallback(index, 1)}
                        className="p-1 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`移除降级模型 ${id}`}
                        disabled={saving}
                        onClick={() => removeFallback(id)}
                        className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {draft.fallbackModelIds.length < MAX_FALLBACKS && (
            <select
              aria-label={`${scene.label} 添加降级模型`}
              value=""
              disabled={saving || !draft.primaryModelId || availableForFallback.length === 0}
              onChange={(e) => handleAddFallback(e.target.value)}
              className="w-full rounded-lg border border-dashed border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-600 disabled:bg-slate-50 disabled:text-slate-400 outline-none focus:border-indigo-500"
            >
              <option value="">
                {!draft.primaryModelId
                  ? '请先选择主模型'
                  : availableForFallback.length === 0
                    ? '暂无更多可添加的降级模型'
                    : '+ 选择模型加入降级链…'}
              </option>
              {availableForFallback.map((item) => (
                <option key={item.rawModelId} value={item.rawModelId}>
                  {formatCandidateOption(item)}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Dirty-only Save Bar */}
      {(dirty || saving) && (
        <div className="px-4 py-2.5 bg-slate-50/70 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setDraft(sceneDraftFromView(scene));
              setError(null);
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            放弃修改
          </button>
          <button
            type="button"
            disabled={saving || missingPrimaryWhileEnabled}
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

export function DynamicModelsPage({ onOpenRevisions }: DynamicModelsPageProps) {
  const [scenes, setScenes] = useState<AdminDynamicSceneView[]>([]);
  const [allModels, setAllModels] = useState<AdminModelItem[] | null>(null);
  const [platformDefaults, setPlatformDefaults] = useState<AdminPlatformDefaultItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [savingDefault, setSavingDefault] = useState(false);
  const [defaultError, setDefaultError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setCatalogError(null);
    const [scenesResult, modelsResult] = await Promise.allSettled([
      adminApi.listDynamicModels(),
      adminApi.listModels(),
    ]);
    if (scenesResult.status === 'fulfilled') {
      setScenes(scenesResult.value.items);
    } else {
      setError(catalogErrorMessage(scenesResult.reason, '加载垂直业务配置失败'));
    }
    if (modelsResult.status === 'fulfilled') {
      setAllModels(modelsResult.value.items);
      setPlatformDefaults(modelsResult.value.platformDefaults ?? null);
    } else {
      setCatalogError(catalogErrorMessage(modelsResult.reason, '加载模型目录失败'));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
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
            <HelpTip text="可绑定基础模型或手动模型（允许 C 端隐藏模型）；未启用或无可用候选时直接失败，不回退平台默认" />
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
                allModels={allModels ?? []}
                onSaved={(updated) =>
                  setScenes((prev) =>
                    prev.map((item) => (item.sceneKey === updated.sceneKey ? updated : item)),
                  )
                }
                onRefresh={loadAll}
                onOpenRevisions={onOpenRevisions}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
