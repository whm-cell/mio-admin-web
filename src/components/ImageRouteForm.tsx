import type { MediaProtocol, RouteTemplateItem } from '../types';
import { normalizeInputFormats } from './inputMediaFormats';
import { InputMediaFormatsField } from './InputMediaFormatsField';
import type { RouteDraftPull } from './RouteDraftPullAction';
import {
  deriveMatrixBounds,
  ImageResolutionMatrixEditor,
  readResolutionMatrix,
} from './ImageResolutionMatrixEditor';
import {
  DirectSizeRatioEditor,
  IMAGE_ASYNC_LIMITS,
  ImageAdvancedProtocolDetails,
} from './ImageRouteProtocolSections';
import type { RouteDraft } from './routeFormHelpers';
import {
  deriveImageQueryPath,
  findKlingImageEndpoint,
  IMAGE_DRIVER_DEFAULTS,
  imageRouteChoices,
  isKnownImageDriver,
  KLING_IMAGE_ENDPOINTS,
  KLING_IMAGE_EXPAND_PATH,
} from './routeFormHelpers';

interface ImageRouteFormProps {
  protocol?: MediaProtocol;
  protocolTemplate?: RouteTemplateItem;
  routeDraft: RouteDraft;
  formatPull?: RouteDraftPull;
  drivers: string[];
  dynamicUiHints: {
    sizes: string[];
    ratios: string[];
  };
  onChange: (next: RouteDraft) => void;
}

const IMAGE_OUTPUT_LIMITS = { min: 1, max: 16 };

interface ImageAsyncDraft {
  operations?: string[];
  maxQueries?: number;
  maxAgeSeconds?: number;
}

export function normalizeImageRouteDraft(route: RouteDraft): RouteDraft {
  const spec = route.paramSpec as Record<string, unknown> | undefined;
  if (!spec) return route;

  const driver = String(route.driver ?? '');
  const known = isKnownImageDriver(driver);
  const nextRoute: RouteDraft = { ...route };
  const nextSpec: Record<string, unknown> = { ...spec };
  const requestDefaults = { ...(route.requestDefaults as Record<string, unknown> | undefined) };

  delete requestDefaults.sequentialImageGeneration;
  delete requestDefaults.stream;
  if (driver !== 'volcengine-ark-images') {
    delete requestDefaults.watermark;
    delete requestDefaults.responseFormat;
  } else if (requestDefaults.responseFormat === 'b64_json') {
    delete requestDefaults.responseFormat;
  }
  if (driver !== 'kling-images') {
    delete requestDefaults.referenceFormat;
  }

  if (known) {
    const defaults = IMAGE_DRIVER_DEFAULTS[driver];
    nextRoute.vendor = defaults.vendor;
    if (!String(nextRoute.submitPath ?? '').trim()) {
      nextRoute.submitPath = defaults.submitPath;
    }
  }
  const submitPath = String(nextRoute.submitPath ?? '').trim();
  const isKlingExpand = driver === 'kling-images' && submitPath === KLING_IMAGE_EXPAND_PATH;

  if (driver === 'volcengine-ark-images') {
    delete nextRoute.editPath;
    delete nextRoute.queryPathTemplate;
    nextSpec.requiresAsync = false;
    nextSpec.async = null;
    if (typeof requestDefaults.watermark !== 'boolean') {
      requestDefaults.watermark = false;
      nextSpec.allowWatermarkOverride = true;
    }
  } else if (driver === 'openai-images') {
    delete nextRoute.queryPathTemplate;
    nextSpec.requiresAsync = false;
    nextSpec.async = null;
    if (Number(nextSpec.maxReferenceImages ?? 0) > 0) {
      if (!String(nextRoute.editPath ?? '').trim()) {
        nextRoute.editPath = IMAGE_DRIVER_DEFAULTS['openai-images'].editPath;
      }
    } else {
      delete nextRoute.editPath;
    }
  } else if (driver === 'kling-images') {
    delete nextRoute.editPath;
    delete nextSpec.resolutionSizeMap;
    nextSpec.requiresAsync = true;
    if (isKlingExpand) {
      nextRoute.submitPath = submitPath;
      nextSpec.maxReferenceImages = 1;
    }
    const queryPath = deriveImageQueryPath('kling-images', submitPath);
    if (queryPath) nextRoute.queryPathTemplate = queryPath;
    else delete nextRoute.queryPathTemplate;
    const endpoint = findKlingImageEndpoint(submitPath);
    let maxRef = Number(nextSpec.maxReferenceImages ?? 0);
    if (endpoint && endpoint.maxReferenceImages === 1 && maxRef > 1) {
      maxRef = 1;
      nextSpec.maxReferenceImages = 1;
    }
    if (maxRef <= 0) {
      delete requestDefaults.referenceFormat;
    } else if (endpoint) {
      requestDefaults.referenceFormat = endpoint.referenceFormat;
    }
  } else if (driver === 'vidu-images') {
    delete nextRoute.editPath;
    delete nextSpec.resolutionSizeMap;
    nextSpec.requiresAsync = true;
    nextRoute.queryPathTemplate = IMAGE_DRIVER_DEFAULTS['vidu-images'].queryPathTemplate;
    nextSpec.maxN = 1;
    nextSpec.allowExplicitN = false;
  }

  const openAi = driver === 'openai-images';
  const hasReferences = Number(nextSpec.maxReferenceImages ?? 0) > 0;
  const sharedEdit =
    !known && Array.isArray(spec.supportedOperations) && spec.supportedOperations.includes('edit');
  const canEdit = (openAi || sharedEdit) && hasReferences;
  const primaryOperation = isKlingExpand ? 'outpaint' : 'generate';
  const supportedOperations = canEdit ? ['generate', 'edit'] : [primaryOperation];
  const asyncDraft = nextSpec.async as ImageAsyncDraft | null | undefined;
  const requiresAsync = Boolean(nextSpec.requiresAsync);
  const operations = supportedOperations.filter(
    (operation) =>
      asyncDraft?.operations?.includes(operation) ||
      (operation === primaryOperation && requiresAsync),
  );
  const matrix = readResolutionMatrix(nextSpec);
  const matrixBounds = matrix && deriveMatrixBounds(matrix);
  if (driver === 'volcengine-ark-images' && !matrix) {
    nextSpec.allowedAspectRatios = [];
  }
  if (
    matrixBounds &&
    typeof requestDefaults.defaultSize === 'string' &&
    !matrixBounds.allowedSizes.includes(requestDefaults.defaultSize)
  ) {
    delete requestDefaults.defaultSize;
  }

  return normalizeInputFormats({
    ...nextRoute,
    requestDefaults,
    paramSpec: {
      ...nextSpec,
      ...matrixBounds,
      supportedOperations,
      allowGenerateReferences: !openAi && !isKlingExpand && hasReferences,
      allowMaskPng: canEdit && nextSpec.allowMaskPng === true,
      allowOutpaintGeometry: isKlingExpand,
      async:
        requiresAsync || (!known && asyncDraft)
          ? {
              operations: operations.length ? operations : [primaryOperation],
              maxQueries: asyncDraft?.maxQueries ?? 120,
              maxAgeSeconds: asyncDraft?.maxAgeSeconds ?? 600,
            }
          : null,
    },
  });
}

export function ImageRouteForm({
  routeDraft,
  protocol,
  protocolTemplate,
  drivers,
  dynamicUiHints,
  formatPull,
  onChange,
}: ImageRouteFormProps) {
  const paramSpec = (routeDraft.paramSpec as Record<string, unknown> | undefined) ?? {};
  const requestDefaults = (routeDraft.requestDefaults as Record<string, unknown> | undefined) ?? {};
  const outputSpec = (routeDraft.outputSpec as Record<string, unknown> | undefined) ?? {};
  const driverValue = String(routeDraft.driver ?? '');
  const knownDriver = isKnownImageDriver(driverValue) || protocolTemplate?.driver === driverValue;
  const supportsMatrix = driverValue === 'openai-images' || driverValue === 'volcengine-ark-images';
  const isVidu = driverValue === 'vidu-images';
  const isKling = driverValue === 'kling-images';
  const currentSubmitPath = String(routeDraft.submitPath ?? '');
  const klingEndpoint = isKling ? findKlingImageEndpoint(currentSubmitPath) : null;
  const isKlingExpand = klingEndpoint?.submitPath === KLING_IMAGE_EXPAND_PATH;
  const templateSpec = protocolTemplate?.routeTemplate.paramSpec as
    Record<string, unknown> | undefined;
  const maxRefLimit =
    typeof templateSpec?.maxReferenceImages === 'number'
      ? templateSpec.maxReferenceImages
      : (klingEndpoint?.maxReferenceImages ?? 16);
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

  const templateChoices = imageRouteChoices(protocolTemplate?.routeTemplate ?? {});
  const sizeChips = [
    ...new Set([...dynamicUiHints.sizes, ...templateChoices.recommendedSizes, ...allowedSizes]),
  ];
  const ratioChips = [
    ...new Set([
      ...dynamicUiHints.ratios,
      ...templateChoices.recommendedAspectRatios,
      ...allowedAspectRatios,
    ]),
  ];
  const maxRefImages = Number(paramSpec.maxReferenceImages ?? 0);
  const currentDefaultSize = String(requestDefaults.defaultSize ?? '');
  const isAsyncActive = Boolean(paramSpec.requiresAsync) || Boolean(asyncSpec);

  return (
    <div className="space-y-4 text-xs">
      <ImageDriverFields
        routeDraft={routeDraft}
        drivers={drivers}
        updateRoute={updateRoute}
        protocol={protocol}
      />
      <div className="space-y-4 pt-3 border-t border-slate-100">
        <div className={`grid grid-cols-2 gap-3 ${isVidu ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}>
          {!isVidu && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">最大输出张数</label>
              <input
                type="number"
                {...IMAGE_OUTPUT_LIMITS}
                aria-label="最大输出张数"
                readOnly={templateSpec?.maxN === 1}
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
          )}
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              最大参考图张数 ({isKlingExpand ? '1' : `0..${maxRefLimit}`})
            </label>
            <input
              type="number"
              aria-label="最大参考图张数"
              min={isKlingExpand ? 1 : 0}
              max={maxRefLimit}
              value={isKlingExpand ? 1 : maxRefImages}
              readOnly={isKlingExpand}
              onChange={(e) => {
                const maxReferenceImages = Number(e.target.value);
                updateParamSpec({
                  maxReferenceImages,
                  ...(protocol && !maxRefImages && maxReferenceImages
                    ? { supportedOperations: protocol.supportedModes }
                    : {}),
                });
              }}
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
        </div>

        <InputMediaFormatsField routeDraft={routeDraft} onChange={onChange} pull={formatPull} />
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
            showAspectRatios={driverValue !== 'volcengine-ark-images'}
            onSizesChange={updateDirectSizes}
            onRatiosChange={(next) => updateParamSpec({ allowedAspectRatios: next })}
          />
        )}

        <ImageAdvancedProtocolDetails
          routeDraft={routeDraft}
          driverValue={driverValue}
          knownDriver={knownDriver}
          fixedSubmitPath={protocol?.submitPath}
          isAsyncActive={isAsyncActive}
          maxRefImages={maxRefImages}
          fixedOutputFormat={String(outputSpec.fixedOutputFormat ?? '')}
          asyncSettings={asyncSettings}
          onUpdateRoute={updateRoute}
          onToggleAsync={(checked) =>
            updateParamSpec({
              requiresAsync: checked,
              async: checked ? { ...asyncSettings, operations: asyncSpec?.operations } : null,
            })
          }
          onAsyncLimitChange={updateImageAsyncLimit}
        />
      </div>
    </div>
  );
}

function ImageDriverFields({
  routeDraft,
  protocol,
  drivers,
  updateRoute,
}: Pick<ImageRouteFormProps, 'routeDraft' | 'drivers' | 'protocol'> & {
  updateRoute: (next: RouteDraft) => void;
}) {
  const driverValue = String(routeDraft.driver ?? '');
  const isKling = driverValue === 'kling-images';
  const currentSubmitPath = String(routeDraft.submitPath ?? '');
  const klingEndpoint = isKling ? findKlingImageEndpoint(currentSubmitPath) : null;
  const paramSpec = routeDraft.paramSpec as Record<string, unknown> | undefined;
  const requestDefaults = routeDraft.requestDefaults as Record<string, unknown> | undefined;
  const driverOptions =
    driverValue && !drivers.includes(driverValue) ? [driverValue, ...drivers] : drivers;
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
    }
    delete nextDefaults.sequentialImageGeneration;
    delete nextDefaults.stream;
    delete nextDefaults.responseFormat;

    const nextDraft: RouteDraft = {
      ...routeDraft,
      driver: nextDriver,
      paramSpec: nextSpec,
      requestDefaults: nextDefaults,
    };
    if (isKnownImageDriver(nextDriver)) {
      nextDraft.submitPath = IMAGE_DRIVER_DEFAULTS[nextDriver].submitPath;
    }
    if (protocol) nextDraft.submitPath = protocol.submitPath;
    if (nextDriver !== 'openai-images') delete nextDraft.editPath;
    if (nextDriver === 'volcengine-ark-images' || nextDriver === 'openai-images') {
      delete nextDraft.queryPathTemplate;
    }
    updateRoute(nextDraft);
  };

  return (
    <div className={`grid grid-cols-1 gap-3 ${isKling ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
      <div>
        <label className="block font-medium text-slate-700 mb-1">协议驱动</label>
        <select
          aria-label="协议驱动"
          value={driverValue}
          onChange={(e) => handleDriverChange(e.target.value)}
          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
        >
          {driverOptions.map((drv) => (
            <option key={drv} value={drv} disabled={!!protocol && drv !== protocol.driver}>
              {drv}
            </option>
          ))}
        </select>
      </div>
      {isKling && (
        <div>
          <label className="block font-medium text-slate-700 mb-1">可灵接口模式</label>
          <select
            aria-label="可灵接口端点"
            value={currentSubmitPath}
            onChange={(e) => updateRoute({ ...routeDraft, submitPath: e.target.value })}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
          >
            {KLING_IMAGE_ENDPOINTS.map((ep) => (
              <option key={ep.submitPath} value={ep.submitPath}>
                {ep.label}
              </option>
            ))}
            {currentSubmitPath && !klingEndpoint && (
              <option value={currentSubmitPath}>自定义路径 ({currentSubmitPath})</option>
            )}
          </select>
        </div>
      )}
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
  );
}
