import type { MediaProtocol, RouteTemplateItem } from '../types';
import { templateAllowsAutomaticDuration, mediaModeLabel } from './mediaProtocols';
import { normalizeInputFormats } from './inputMediaFormats';
import { InputMediaFormatsField } from './InputMediaFormatsField';
import type { RouteDraftPull } from './RouteDraftPullAction';
import type { RouteDraft } from './routeFormHelpers';
import {
  createEmptyVideoParameters,
  deriveVideoQueryPath,
  parsePositiveIntCsv,
  splitCsvTokens,
  VIDEO_DRIVER_SUBMIT_PATHS,
  VIDEO_MODE_OPTIONS,
} from './routeFormHelpers';

interface VideoRouteFormProps {
  protocol?: MediaProtocol;
  protocolTemplate?: RouteTemplateItem;
  routeDraft: RouteDraft;
  formatPull?: RouteDraftPull;
  drivers: string[];
  onChange: (next: RouteDraft) => void;
}

const NUMERIC_LIMIT_FIELDS = [
  { key: 'maxPromptCodepoints', label: '提示词最大字数 (1..5000)', min: 1, max: 5000 },
  { key: 'maxInputs', label: '媒体总输入上限 (0..16)', min: 0, max: 16 },
  { key: 'maxImages', label: '参考图上限', min: 0, max: 16 },
  { key: 'maxVideos', label: '参考视频上限', min: 0, max: 16 },
  { key: 'maxAudios', label: '参考音频上限', min: 0, max: 16 },
  { key: 'maxSubjects', label: '主体上限', min: 0, max: 50 },
  { key: 'maxSubjectImages', label: '单主体图数', min: 0, max: 50 },
] as const;

export function VideoRouteForm({
  routeDraft,
  drivers,
  formatPull,
  onChange,
  protocol,
  protocolTemplate,
}: VideoRouteFormProps) {
  const driverValue = String(routeDraft.driver ?? '');
  const driverOptions =
    driverValue && !drivers.includes(driverValue) ? [driverValue, ...drivers] : drivers;
  const knownPaths = protocol
    ? [protocol.submitPath]
    : (VIDEO_DRIVER_SUBMIT_PATHS[driverValue] ?? []);
  const submitPathValue = String(routeDraft.submitPath ?? '');
  const paramSpec = (routeDraft.paramSpec as Record<string, unknown> | undefined) ?? {};
  const supportedModes = Array.isArray(paramSpec.supportedModes)
    ? (paramSpec.supportedModes as string[])
    : [];
  const parameters =
    paramSpec.parameters &&
    typeof paramSpec.parameters === 'object' &&
    !Array.isArray(paramSpec.parameters)
      ? (paramSpec.parameters as Record<string, unknown>)
      : null;

  const updateVideoSpec = (nextParamSpec: Record<string, unknown>, nextModes?: string[]) => {
    const modes = nextModes ?? supportedModes;
    onChange(
      normalizeInputFormats({
        ...routeDraft,
        classification: 'video',
        requestDefaults: {},
        outputSpec: {},
        paramSpec: nextParamSpec,
        capabilityMetadata: {
          video: { modes, cancellation: { supported: false } },
        },
      }),
    );
  };

  const handleDriverChange = (nextDriver: string) => {
    if (protocol) {
      handleSubmitPathChange(protocol.submitPath);
      return;
    }
    const paths = VIDEO_DRIVER_SUBMIT_PATHS[nextDriver] ?? [];
    const nextSubmit = paths.includes(submitPathValue) ? submitPathValue : (paths[0] ?? '');
    const nextQuery = deriveVideoQueryPath(nextDriver, nextSubmit);
    onChange({
      ...routeDraft,
      classification: 'video',
      driver: nextDriver,
      submitPath: nextSubmit,
      queryPathTemplate: nextQuery || undefined,
    });
  };

  const handleSubmitPathChange = (nextSubmit: string) => {
    const nextQuery = protocol?.queryPathTemplate ?? deriveVideoQueryPath(driverValue, nextSubmit);
    onChange({
      ...routeDraft,
      driver: protocol?.driver ?? driverValue,
      submitPath: nextSubmit,
      ...(nextQuery ? { queryPathTemplate: nextQuery } : {}),
    });
  };

  const toggleMode = (mode: string) => {
    const selected = protocol
      ? supportedModes.filter((item) => protocol.supportedModes.includes(item))
      : supportedModes;
    const nextModes = selected.includes(mode)
      ? selected.filter((item) => item !== mode)
      : [...selected, mode];
    if (protocol && nextModes.length === 0) return;
    updateVideoSpec({ ...paramSpec, supportedModes: nextModes }, nextModes);
  };

  const updateParams = (patch: Record<string, unknown>) => {
    if (!parameters) return;
    updateVideoSpec({
      ...paramSpec,
      parameters: { ...parameters, ...patch },
    });
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block font-medium text-slate-700 mb-1">原厂标识</label>
          <input
            type="text"
            value={String(routeDraft.vendor ?? '')}
            onChange={(e) => onChange({ ...routeDraft, vendor: e.target.value })}
            placeholder="volcengine / kling / vidu / happyhorse"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">视频协议驱动</label>
          <select
            aria-label="视频协议驱动"
            value={driverValue}
            onChange={(e) => handleDriverChange(e.target.value)}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
          >
            {driverOptions.length === 0 && <option value="">未返回可用视频驱动</option>}
            {driverOptions.map((drv) => (
              <option key={drv} value={drv} disabled={!!protocol && drv !== protocol.driver}>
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
              onChange={(e) => onChange({ ...routeDraft, enabled: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <span className="font-medium text-slate-800">启用该平台路由</span>
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block font-medium text-slate-700 mb-1">提交路径</label>
          {knownPaths.length > 0 ? (
            <select
              aria-label="提交路径"
              value={submitPathValue}
              onChange={(e) => handleSubmitPathChange(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
            >
              {!knownPaths.includes(submitPathValue) && submitPathValue && (
                <option value={submitPathValue} disabled={!!protocol}>
                  {submitPathValue}
                </option>
              )}
              {knownPaths.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={submitPathValue}
              onChange={(e) => handleSubmitPathChange(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
            />
          )}
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">
            异步查询模板（按驱动自动派生）
          </label>
          <input
            type="text"
            value={String(routeDraft.queryPathTemplate ?? '')}
            readOnly={knownPaths.length > 0}
            onChange={(e) => onChange({ ...routeDraft, queryPathTemplate: e.target.value })}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 font-mono text-slate-600"
          />
        </div>
      </div>

      {/* Supported Modes */}
      <div className="space-y-1.5 pt-3 border-t border-slate-100">
        <div className="font-medium text-slate-700">支持视频模式</div>
        <div className="flex flex-wrap gap-2">
          {(protocol?.supportedModes ?? VIDEO_MODE_OPTIONS.map((m) => m.value)).map((mode) => {
            const active = supportedModes.includes(mode);
            const onlySelection =
              active &&
              protocol?.supportedModes.filter((m) => supportedModes.includes(m)).length === 1;
            return (
              <button
                key={mode}
                type="button"
                title={mode}
                disabled={onlySelection}
                aria-pressed={active}
                onClick={() => toggleMode(mode)}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium enabled:cursor-pointer transition ${
                  active
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {mediaModeLabel(mode)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3">
        <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-800">
          <input
            type="checkbox"
            checked={parameters !== null}
            onChange={(e) => {
              if (e.target.checked) {
                updateVideoSpec({ ...paramSpec, parameters: createEmptyVideoParameters() });
              } else {
                const nextSpec = { ...paramSpec };
                delete nextSpec.parameters;
                updateVideoSpec(nextSpec);
              }
            }}
            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
          />
          声明完整运行参数规格（未声明时运行时不可调用）
        </label>

        {parameters && (
          <div className="space-y-3 pt-2 border-t border-slate-200/80">
            <VideoParameterFields
              protocolTemplate={protocolTemplate}
              parameters={parameters}
              updateParams={updateParams}
              routeDraft={routeDraft}
              onChange={onChange}
              formatPull={formatPull}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function VideoParameterFields({
  parameters,
  protocolTemplate,
  updateParams,
  routeDraft,
  onChange,
  formatPull,
}: Omit<VideoRouteFormProps, 'drivers'> & {
  parameters: Record<string, unknown>;
  updateParams: (patch: Record<string, unknown>) => void;
}) {
  const durations = Array.isArray(parameters.durations) ? parameters.durations : [];
  const referenceDurations = Array.isArray(parameters.referenceDurations)
    ? parameters.referenceDurations
    : [];
  const hasAutomatic = durations.includes(-1);
  const hasRefAutomatic = referenceDurations.includes(-1);
  const supportsAutomatic =
    hasAutomatic || hasRefAutomatic || templateAllowsAutomaticDuration(protocolTemplate);
  const fixedDurations = hasAutomatic ? durations.filter((value) => value !== -1) : durations;
  const fixedRefDurations = hasRefAutomatic
    ? referenceDurations.filter((value) => value !== -1)
    : referenceDurations;
  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block font-medium text-slate-700 mb-1">允许画幅比例（逗号分隔）</label>
          <input
            type="text"
            value={Array.isArray(parameters.ratios) ? parameters.ratios.join(', ') : ''}
            onChange={(e) => updateParams({ ratios: splitCsvTokens(e.target.value) })}
            placeholder="如 16:9, 9:16, 1:1"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">允许分辨率（逗号分隔）</label>
          <input
            type="text"
            value={Array.isArray(parameters.resolutions) ? parameters.resolutions.join(', ') : ''}
            onChange={(e) => updateParams({ resolutions: splitCsvTokens(e.target.value) })}
            placeholder="如 720p, 1080p"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">允许时长（秒，逗号分隔）</label>
          <input
            type="text"
            aria-label="允许时长"
            value={fixedDurations.join(', ')}
            onChange={(e) => {
              const values = parsePositiveIntCsv(e.target.value);
              updateParams({ durations: hasAutomatic ? [-1, ...values] : values });
            }}
            placeholder="如 5, 10"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
          />
          {supportsAutomatic && (
            <label className="mt-2 flex items-center gap-1.5 text-slate-700">
              <input
                type="checkbox"
                checked={hasAutomatic}
                onChange={(e) =>
                  updateParams({
                    durations: e.target.checked ? [-1, ...fixedDurations] : fixedDurations,
                  })
                }
              />
              允许智能时长
            </label>
          )}
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">
            参考模式专属时长（可留空）
          </label>
          <input
            type="text"
            aria-label="参考模式专属时长"
            value={fixedRefDurations.join(', ')}
            onChange={(e) => {
              const values = parsePositiveIntCsv(e.target.value);
              updateParams({ referenceDurations: hasRefAutomatic ? [-1, ...values] : values });
            }}
            placeholder={hasRefAutomatic ? '留空仅使用智能时长' : '留空复用允许时长'}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
          />
          {supportsAutomatic && (
            <label className="mt-2 flex items-center gap-1.5 text-slate-700">
              <input
                type="checkbox"
                checked={hasRefAutomatic}
                onChange={(e) =>
                  updateParams({
                    referenceDurations: e.target.checked
                      ? [-1, ...fixedRefDurations]
                      : fixedRefDurations,
                  })
                }
              />
              参考模式允许智能时长
            </label>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {NUMERIC_LIMIT_FIELDS.map(({ key, label, min, max }) => (
          <div key={key}>
            <label className="block font-medium text-slate-700 mb-1">{label}</label>
            <input
              type="number"
              aria-label={label}
              min={min}
              max={max}
              value={Number(parameters[key] ?? 0)}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (Number.isSafeInteger(val) && val >= min && val <= max) {
                  const mediaLimit =
                    key === 'maxImages' || key === 'maxVideos' || key === 'maxAudios';
                  updateParams({
                    [key]: val,
                    ...(mediaLimit && val > Number(parameters.maxInputs ?? 0)
                      ? { maxInputs: val }
                      : {}),
                  });
                }
              }}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
            />
          </div>
        ))}
        <div>
          <label className="block font-medium text-slate-700 mb-1">音频预设</label>
          <input
            type="text"
            value={
              Array.isArray(parameters.audioSettings) ? parameters.audioSettings.join(', ') : ''
            }
            onChange={(e) => updateParams({ audioSettings: splitCsvTokens(e.target.value) })}
            placeholder="留空或逗号分隔"
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
          />
        </div>
      </div>
      <InputMediaFormatsField routeDraft={routeDraft} onChange={onChange} pull={formatPull} />
      <div className="flex flex-wrap gap-4 pt-1">
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(parameters.generateAudio)}
            onChange={(e) =>
              updateParams({
                generateAudio: e.target.checked,
                ...(e.target.checked ? {} : { offPeak: false }),
              })
            }
            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
          />
          <span>支持同步生成音频</span>
        </label>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(parameters.watermark)}
            onChange={(e) => updateParams({ watermark: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
          />
          <span>支持水印开关</span>
        </label>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            disabled={!parameters.generateAudio}
            checked={Boolean(parameters.offPeak)}
            onChange={(e) => updateParams({ offPeak: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-indigo-600 disabled:opacity-40"
          />
          <span>支持错峰队列（需开启音频）</span>
        </label>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(parameters.requiresResolution)}
            onChange={(e) => updateParams({ requiresResolution: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
          />
          <span>调用必传分辨率</span>
        </label>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(parameters.referenceAudioRequiresVisual)}
            onChange={(e) => updateParams({ referenceAudioRequiresVisual: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
          />
          <span>参考音频需配合视觉素材</span>
        </label>
      </div>
    </>
  );
}
