import { InputMediaFormatsField } from './InputMediaFormatsField';
import type { RouteDraftPull } from './RouteDraftPullAction';
import type { ProviderOperation } from '../types';
import type { RouteDraft } from './routeFormHelpers';
import {
  AUDIO_FORMAT_OPTIONS,
  AUDIO_OPERATION_PROTOCOLS,
  createDefaultAudioParamSpec,
} from './routeFormHelpers';

interface AudioRouteFormProps {
  operation: Extract<ProviderOperation, `audio.${string}`>;
  routeDraft: RouteDraft;
  formatPull?: RouteDraftPull;
  drivers: string[];
  onChange: (next: RouteDraft) => void;
}

interface RangeVal {
  min: number;
  max: number;
  default: number;
}

function readRange(spec: Record<string, unknown>, key: string, fallback: RangeVal): RangeVal {
  const raw = spec[key] as Partial<RangeVal> | undefined;
  return {
    min: typeof raw?.min === 'number' ? raw.min : fallback.min,
    max: typeof raw?.max === 'number' ? raw.max : fallback.max,
    default: typeof raw?.default === 'number' ? raw.default : fallback.default,
  };
}

export function AudioRouteForm({
  operation,
  routeDraft,
  drivers,
  formatPull,
  onChange,
}: AudioRouteFormProps) {
  const protocol = AUDIO_OPERATION_PROTOCOLS[operation];
  const driverValue = String(routeDraft.driver ?? protocol.driver);
  const driverOptions =
    driverValue && !drivers.includes(driverValue) ? [driverValue, ...drivers] : drivers;
  const isVoicesList = operation === 'audio.voices.list';
  const rawSpec = (routeDraft.paramSpec as Record<string, unknown> | undefined) ?? {};
  const spec =
    !isVoicesList && Object.keys(rawSpec).length === 0
      ? createDefaultAudioParamSpec(operation)
      : rawSpec;

  const speed = readRange(spec, 'speed', { min: 0.5, max: 2, default: 1 });
  const volume = readRange(spec, 'volume', { min: 0.01, max: 10, default: 1 });
  const pitch = readRange(spec, 'pitch', { min: -12, max: 12, default: 0 });
  const formats = Array.isArray(spec.formats) ? (spec.formats as string[]) : ['mp3'];
  const defaultFormat = String(spec.defaultFormat ?? formats[0] ?? 'mp3');

  const updateSpec = (patch: Record<string, unknown>) => {
    onChange({
      ...routeDraft,
      classification: 'voice',
      requestDefaults: {},
      outputSpec: {},
      capabilityMetadata: {},
      paramSpec: { ...spec, ...patch },
    });
  };

  const updateRange = (
    key: 'speed' | 'volume' | 'pitch',
    current: RangeVal,
    field: keyof RangeVal,
    rawValue: string,
  ) => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;
    updateSpec({ [key]: { ...current, [field]: parsed } });
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block font-medium text-slate-700 mb-1">原厂标识</label>
          <input
            type="text"
            value={String(routeDraft.vendor ?? protocol.vendor)}
            onChange={(e) => onChange({ ...routeDraft, vendor: e.target.value })}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">语音协议驱动</label>
          <select
            value={driverValue}
            onChange={(e) => onChange({ ...routeDraft, driver: e.target.value })}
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
              onChange={(e) => onChange({ ...routeDraft, enabled: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <span className="font-medium text-slate-800">启用该平台路由</span>
          </label>
        </div>
      </div>

      <div>
        <label className="block font-medium text-slate-700 mb-1">提交路径</label>
        <input
          type="text"
          value={String(routeDraft.submitPath ?? protocol.submitPath)}
          onChange={(e) => onChange({ ...routeDraft, submitPath: e.target.value })}
          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
        />
      </div>

      {isVoicesList ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-600">
          音色目录查询无额外运行参数，确认提交路径与来源信息后即可发布。
        </div>
      ) : (
        <div className="space-y-3 pt-3 border-t border-slate-100">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                { key: 'speed', label: '语速 (0.5..2)', value: speed, step: 0.1 },
                { key: 'volume', label: '音量 (0.01..10)', value: volume, step: 0.1 },
                { key: 'pitch', label: '音调 (-12..12 整数)', value: pitch, step: 1 },
              ] as const
            ).map(({ key, label, value, step }) => (
              <div
                key={key}
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2"
              >
                <div className="font-medium text-slate-700">{label}</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['min', 'default', 'max'] as const).map((field) => (
                    <label key={field} className="space-y-0.5">
                      <span className="block text-[10px] text-slate-500">{field}</span>
                      <input
                        type="number"
                        step={step}
                        value={value[field]}
                        onChange={(e) => updateRange(key, value, field, e.target.value)}
                        className="w-full px-2 py-1 rounded border border-slate-300 bg-white tabular-nums"
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <div className="font-medium text-slate-700 mb-1.5">允许输出格式</div>
              <div className="flex flex-wrap gap-2">
                {AUDIO_FORMAT_OPTIONS.map((fmt) => {
                  const active = formats.includes(fmt);
                  return (
                    <button
                      key={fmt}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        const nextFormats = active
                          ? formats.filter((item) => item !== fmt)
                          : [...formats, fmt];
                        if (nextFormats.length === 0) return;
                        updateSpec({
                          formats: nextFormats,
                          defaultFormat: nextFormats.includes(defaultFormat)
                            ? defaultFormat
                            : nextFormats[0],
                        });
                      }}
                      className={`px-3 py-1 rounded-md border font-mono text-xs cursor-pointer ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {fmt}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">默认输出格式</label>
              <select
                value={defaultFormat}
                onChange={(e) => updateSpec({ defaultFormat: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
              >
                {formats.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {operation === 'audio.clone' && (
            <InputMediaFormatsField routeDraft={routeDraft} onChange={onChange} pull={formatPull} />
          )}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {(
              [
                { key: 'textMaxCodePoints', label: '文本最大字数', min: 1, max: 10000 },
                { key: 'textMaxBytes', label: '文本最大字节', min: 1, max: 81920 },
                { key: 'sampleMaxBytes', label: '样本最大字节', min: 1, max: 20_971_520 },
                { key: 'sampleMinSeconds', label: '样本最短(秒)', min: 10, max: 300 },
                { key: 'sampleMaxSeconds', label: '样本最长(秒)', min: 10, max: 300 },
              ] as const
            ).map(({ key, label, min, max }) => (
              <div key={key}>
                <label className="block font-medium text-slate-700 mb-1">{label}</label>
                <input
                  type="number"
                  min={min}
                  max={max}
                  value={Number(spec[key] ?? min)}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (Number.isFinite(parsed)) updateSpec({ [key]: parsed });
                  }}
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
