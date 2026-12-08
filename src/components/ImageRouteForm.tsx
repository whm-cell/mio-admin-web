import {
  deriveMatrixBounds,
  ImageResolutionMatrixEditor,
  readResolutionMatrix,
} from './ImageResolutionMatrixEditor';
import {
  DirectSizeRatioEditor,
  DriverSpecificOptions,
  OUTPUT_FORMAT_OPTIONS,
} from './ImageRouteProtocolSections';
import type { RouteDraft } from './routeFormHelpers';
import { imageRouteChoices } from './routeFormHelpers';

interface ImageRouteFormProps {
  routeDraft: RouteDraft;
  drivers: string[];
  dynamicUiHints: {
    sizes: string[];
    ratios: string[];
  };
  onChange: (next: RouteDraft) => void;
}

const IMAGE_ASYNC_LIMITS = {
  maxQueries: { min: 1, max: 200 },
  maxAgeSeconds: { min: 1, max: 86400 },
};
const IMAGE_OUTPUT_LIMITS = { min: 1, max: 16 };

interface ImageAsyncDraft {
  operations?: string[];
  maxQueries?: number;
  maxAgeSeconds?: number;
}

export function normalizeImageRouteDraft(route: RouteDraft): RouteDraft {
  const spec = route.paramSpec as Record<string, unknown> | undefined;
  if (!spec) return route;

  const openAi = route.driver === 'openai-images';
  const hasReferences = Number(spec.maxReferenceImages) > 0;
  const canEdit = openAi && hasReferences;
  const supportedOperations = canEdit ? ['generate', 'edit'] : ['generate'];
  const async = spec.async as ImageAsyncDraft | null | undefined;
  const operations = supportedOperations.filter(
    (operation) =>
      async?.operations?.includes(operation) || (operation === 'generate' && spec.requiresAsync),
  );
  const matrix = readResolutionMatrix(spec);
  const matrixBounds = matrix && deriveMatrixBounds(matrix);
  const requestDefaults = { ...(route.requestDefaults as Record<string, unknown> | undefined) };
  if (
    matrixBounds &&
    typeof requestDefaults.defaultSize === 'string' &&
    !matrixBounds.allowedSizes.includes(requestDefaults.defaultSize)
  ) {
    delete requestDefaults.defaultSize;
  }

  return {
    ...route,
    requestDefaults,
    paramSpec: {
      ...spec,
      ...matrixBounds,
      supportedOperations,
      allowGenerateReferences: !openAi && hasReferences,
      allowMaskPng: canEdit && spec.allowMaskPng === true,
      allowOutpaintGeometry: false,
      async:
        async || spec.requiresAsync
          ? {
              operations: operations.length ? operations : ['generate'],
              maxQueries: async?.maxQueries ?? 120,
              maxAgeSeconds: async?.maxAgeSeconds ?? 600,
            }
          : null,
    },
  };
}

export function ImageRouteForm({
  routeDraft,
  drivers,
  dynamicUiHints,
  onChange,
}: ImageRouteFormProps) {
  const paramSpec = (routeDraft.paramSpec as Record<string, unknown> | undefined) ?? {};
  const requestDefaults = (routeDraft.requestDefaults as Record<string, unknown> | undefined) ?? {};
  const outputSpec = (routeDraft.outputSpec as Record<string, unknown> | undefined) ?? {};
  const driverValue = String(routeDraft.driver ?? '');
  const driverOptions =
    driverValue && !drivers.includes(driverValue) ? [driverValue, ...drivers] : drivers;
  const supportsMatrix = driverValue === 'openai-images' || driverValue === 'volcengine-ark-images';
  const resolutionMatrix = readResolutionMatrix(paramSpec);
  const updateRoute = (next: RouteDraft) => onChange(normalizeImageRouteDraft(next));

  const updateParamSpec = (patch: Record<string, unknown>) => {
    const mergedSpec = { ...paramSpec, ...patch };
    for (const [k, v] of Object.entries(mergedSpec)) {
      if (v === undefined) delete mergedSpec[k];
    }
    updateRoute({ ...routeDraft, paramSpec: mergedSpec });
  };

  const updateRequestDefaults = (patch: Record<string, unknown>) => {
    const merged = { ...requestDefaults, ...patch };
    for (const [k, v] of Object.entries(merged)) {
      if (v === undefined) delete merged[k];
    }
    updateRoute({ ...routeDraft, requestDefaults: merged });
  };

  const choices = imageRouteChoices(routeDraft);
  const { allowedSizes, allowedAspectRatios } = resolutionMatrix
    ? deriveMatrixBounds(resolutionMatrix)
    : {
        allowedSizes: choices.recommendedSizes,
        allowedAspectRatios: choices.recommendedAspectRatios,
      };
  const asyncSpec = (paramSpec.async as ImageAsyncDraft | null) ?? null;
  const asyncSettings = {
    maxQueries: asyncSpec?.maxQueries ?? 120,
    maxAgeSeconds: asyncSpec?.maxAgeSeconds ?? 600,
  };

  const handleDriverChange = (nextDriver: string) => {
    const nextSpec: Record<string, unknown> = { ...paramSpec };
    const nextDefaults: Record<string, unknown> = { ...requestDefaults };
    if (nextDriver !== 'openai-images' && nextDriver !== 'volcengine-ark-images') {
      delete nextSpec.resolutionSizeMap;
    }
    if (nextDriver !== 'kling-images') {
      delete nextDefaults.referenceFormat;
    }
    if (nextDriver !== 'volcengine-ark-images') {
      delete nextDefaults.watermark;
      delete nextDefaults.sequentialImageGeneration;
    }
    const nextDraft: RouteDraft = {
      ...routeDraft,
      driver: nextDriver,
      paramSpec: nextSpec,
      requestDefaults: nextDefaults,
    };
    if (nextDriver !== 'openai-images') delete nextDraft.editPath;
    updateRoute(nextDraft);
  };

  const updateDirectSizes = (next: string[] | null) => {
    const nextDefaults = { ...requestDefaults };
    if (typeof nextDefaults.defaultSize === 'string' && !next?.includes(nextDefaults.defaultSize)) {
      delete nextDefaults.defaultSize;
    }
    updateRoute({
      ...routeDraft,
      paramSpec: { ...paramSpec, allowedSizes: next },
      requestDefaults: nextDefaults,
    });
  };

  const toggleMatrixMode = (enable: boolean) => {
    if (enable === (resolutionMatrix !== null)) return;
    updateParamSpec({ resolutionSizeMap: enable ? {} : undefined });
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

  const sizeChips = [...new Set([...dynamicUiHints.sizes, ...allowedSizes])];
  const ratioChips = [...new Set([...dynamicUiHints.ratios, ...allowedAspectRatios])];
  const maxRefImages = Number(paramSpec.maxReferenceImages ?? 0);
  const currentDefaultSize = String(requestDefaults.defaultSize ?? '');

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block font-medium text-slate-700 mb-1">原厂标识</label>
          <input
            type="text"
            aria-label="原厂标识"
            value={String(routeDraft.vendor ?? '')}
            onChange={(e) => updateRoute({ ...routeDraft, vendor: e.target.value })}
            placeholder="volcengine / kling / vidu / openai"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">协议驱动</label>
          <select
            aria-label="协议驱动"
            value={driverValue}
            onChange={(e) => handleDriverChange(e.target.value)}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
          >
            {driverOptions.map((drv) => (
              <option key={drv} value={drv}>
                {drv}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-end pb-1">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={routeDraft.enabled !== false}
              onChange={(e) => updateRoute({ ...routeDraft, enabled: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <span className="font-medium text-slate-800">启用该平台路由</span>
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block font-medium text-slate-700 mb-1">提交路径</label>
          <input
            type="text"
            aria-label="提交路径"
            value={String(routeDraft.submitPath ?? '')}
            onChange={(e) => updateRoute({ ...routeDraft, submitPath: e.target.value })}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
          />
        </div>
        {driverValue === 'openai-images' && (
          <div>
            <label className="block font-medium text-slate-700 mb-1">编辑路径 (editPath)</label>
            <input
              type="text"
              aria-label="编辑路径"
              required={maxRefImages > 0}
              value={String(routeDraft.editPath ?? '')}
              onChange={(e) => {
                const next = { ...routeDraft };
                if (e.target.value.trim()) next.editPath = e.target.value.trim();
                else delete next.editPath;
                updateRoute(next);
              }}
              placeholder="如 /v1/images/edits（支持编辑时必填）"
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>
        )}
      </div>

      <div className="space-y-4 pt-3 border-t border-slate-100">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div>
            <label className="block font-medium text-slate-700 mb-1">最大输出张数</label>
            <input
              type="number"
              {...IMAGE_OUTPUT_LIMITS}
              aria-label="最大输出张数"
              value={Number(paramSpec.maxN ?? 1)}
              onChange={(e) => {
                const maxN = Number(e.target.value);
                if (
                  !Number.isInteger(maxN) ||
                  maxN < IMAGE_OUTPUT_LIMITS.min ||
                  maxN > IMAGE_OUTPUT_LIMITS.max
                )
                  return;
                updateParamSpec({
                  maxN,
                  allowExplicitN: maxN > 1 ? true : (paramSpec.allowExplicitN ?? true),
                });
              }}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">最大参考图张数 (0..16)</label>
            <input
              type="number"
              aria-label="最大参考图张数"
              min={0}
              max={16}
              value={maxRefImages}
              onChange={(e) => updateParamSpec({ maxReferenceImages: Number(e.target.value) })}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">默认尺寸 / 档位</label>
            {allowedSizes.length > 0 ? (
              <select
                aria-label="默认尺寸"
                value={currentDefaultSize}
                onChange={(e) =>
                  updateRequestDefaults({ defaultSize: e.target.value || undefined })
                }
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
              >
                <option value="">不指定</option>
                {currentDefaultSize && !allowedSizes.includes(currentDefaultSize) && (
                  <option value={currentDefaultSize}>{currentDefaultSize}</option>
                )}
                {allowedSizes.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                aria-label="默认尺寸"
                value={currentDefaultSize}
                onChange={(e) =>
                  updateRequestDefaults({ defaultSize: e.target.value.trim() || undefined })
                }
                placeholder="如 2K 或留空"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
              />
            )}
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">固定输出格式</label>
            <select
              aria-label="固定输出格式"
              value={String(outputSpec.fixedOutputFormat ?? '')}
              onChange={(e) =>
                updateRoute({
                  ...routeDraft,
                  outputSpec: { fixedOutputFormat: e.target.value || null },
                })
              }
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
            >
              <option value="">不固定</option>
              {OUTPUT_FORMAT_OPTIONS.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {fmt}
                </option>
              ))}
            </select>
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
                  async: checked ? { ...asyncSettings, operations: asyncSpec?.operations } : null,
                });
              }}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <span>异步模式</span>
          </label>
        </div>

        {asyncSpec && (
          <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 border border-slate-200 p-3">
            <div className="col-span-2">
              <label className="block font-medium text-slate-700 mb-1">
                异步查询模板（含 {'{task_id}'}）
              </label>
              <input
                type="text"
                aria-label="异步查询模板"
                value={String(routeDraft.queryPathTemplate ?? '')}
                onChange={(e) => {
                  const next = { ...routeDraft };
                  if (e.target.value.trim()) next.queryPathTemplate = e.target.value.trim();
                  else delete next.queryPathTemplate;
                  updateRoute(next);
                }}
                placeholder="如 /kling/v1/images/generations/{task_id}"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label
                htmlFor="route-image-max-queries"
                className="block font-medium text-slate-700 mb-1"
              >
                最大轮询次数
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
                最长异步等待秒数
              </label>
              <input
                id="route-image-max-age-seconds"
                type="number"
                {...IMAGE_ASYNC_LIMITS.maxAgeSeconds}
                value={asyncSettings.maxAgeSeconds}
                onChange={(e) => updateImageAsyncLimit('maxAgeSeconds', e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
              />
            </div>
          </div>
        )}

        {supportsMatrix && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="font-medium text-slate-700">分辨率与画幅配置方式</span>
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-100">
              <button
                type="button"
                aria-pressed={resolutionMatrix !== null}
                onClick={() => toggleMatrixMode(true)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                  resolutionMatrix !== null
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500'
                }`}
              >
                档位 × 比例映射矩阵
              </button>
              <button
                type="button"
                aria-pressed={resolutionMatrix === null}
                onClick={() => toggleMatrixMode(false)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                  resolutionMatrix === null
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500'
                }`}
              >
                直传尺寸与比例
              </button>
            </div>
          </div>
        )}

        {resolutionMatrix !== null ? (
          <ImageResolutionMatrixEditor
            matrix={resolutionMatrix}
            onChange={(resolutionSizeMap) => updateParamSpec({ resolutionSizeMap })}
          />
        ) : (
          <DirectSizeRatioEditor
            sizeChips={sizeChips}
            ratioChips={ratioChips}
            allowedSizes={allowedSizes}
            allowedAspectRatios={allowedAspectRatios}
            onSizesChange={updateDirectSizes}
            onRatiosChange={(next) => updateParamSpec({ allowedAspectRatios: next })}
          />
        )}

        <DriverSpecificOptions
          driver={driverValue}
          requestDefaults={requestDefaults}
          onRequestDefaultsPatch={updateRequestDefaults}
        />
      </div>
    </div>
  );
}
