import { useState } from 'react';
import type { RouteDraft } from './routeFormHelpers';
import { imageRouteChoices } from './routeFormHelpers';

interface ImageRouteFormProps {
  routeDraft: RouteDraft;
  drivers: string[];
  dynamicUiHints: {
    sizes: string[];
    ratios: string[];
    formats: string[];
  };
  onChange: (next: RouteDraft) => void;
}

const IMAGE_ASYNC_LIMITS = {
  maxQueries: { min: 1, max: 200 },
  maxAgeSeconds: { min: 1, max: 86400 },
};

function toggleStringItem(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export function ImageRouteForm({
  routeDraft,
  drivers,
  dynamicUiHints,
  onChange,
}: ImageRouteFormProps) {
  const [customSizeInput, setCustomSizeInput] = useState('');
  const [customRatioInput, setCustomRatioInput] = useState('');
  const [customFormatInput, setCustomFormatInput] = useState('');

  const paramSpec = (routeDraft.paramSpec as Record<string, unknown> | undefined) ?? {};
  const requestDefaults = (routeDraft.requestDefaults as Record<string, unknown> | undefined) ?? {};
  const outputSpec = (routeDraft.outputSpec as Record<string, unknown> | undefined) ?? {};
  const driverValue = String(routeDraft.driver ?? '');
  const driverOptions =
    driverValue && !drivers.includes(driverValue) ? [driverValue, ...drivers] : drivers;

  const updateParamSpec = (patch: Record<string, unknown>) => {
    onChange({ ...routeDraft, paramSpec: { ...paramSpec, ...patch } });
  };

  const updateRequestDefaults = (patch: Record<string, unknown>) => {
    const merged = { ...requestDefaults, ...patch };
    for (const [k, v] of Object.entries(merged)) {
      if (v === undefined) delete merged[k];
    }
    onChange({ ...routeDraft, requestDefaults: merged });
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

  const sizeChips = [...new Set([...dynamicUiHints.sizes, ...allowedSizes])];
  const ratioChips = [...new Set([...dynamicUiHints.ratios, ...allowedAspectRatios])];
  const formatChips = [...new Set([...dynamicUiHints.formats, ...allowedOutputFormats])];

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block font-medium text-slate-700 mb-1">原厂标识</label>
          <input
            type="text"
            value={String(routeDraft.vendor ?? '')}
            onChange={(e) => onChange({ ...routeDraft, vendor: e.target.value })}
            placeholder="volcengine / kling / vidu / openai"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">协议驱动</label>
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

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block font-medium text-slate-700 mb-1">提交路径</label>
          <input
            type="text"
            value={String(routeDraft.submitPath ?? '')}
            onChange={(e) => onChange({ ...routeDraft, submitPath: e.target.value })}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">
            异步查询模板（含 {'{task_id}'}）
          </label>
          <input
            type="text"
            value={String(routeDraft.queryPathTemplate ?? '')}
            onChange={(e) => {
              const next = { ...routeDraft };
              if (e.target.value.trim()) next.queryPathTemplate = e.target.value.trim();
              else delete next.queryPathTemplate;
              onChange(next);
            }}
            placeholder="同步模型留空；异步如 /kling/v1/images/generations/{task_id}"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
          />
        </div>
      </div>

      <div className="space-y-4 pt-3 border-t border-slate-100">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div>
            <label className="block font-medium text-slate-700 mb-1">最大输出张数</label>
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
            <label className="block font-medium text-slate-700 mb-1">最大参考图张数 (0..16)</label>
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
            <label className="block font-medium text-slate-700 mb-1">默认尺寸</label>
            <input
              type="text"
              value={String(requestDefaults.defaultSize ?? '')}
              onChange={(e) =>
                updateRequestDefaults({ defaultSize: e.target.value.trim() || undefined })
              }
              placeholder="如 2K 或留空"
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">固定输出格式</label>
            <input
              type="text"
              value={String(outputSpec.fixedOutputFormat ?? '')}
              onChange={(e) =>
                onChange({
                  ...routeDraft,
                  outputSpec: { fixedOutputFormat: e.target.value.trim() || null },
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
                    ? { operations: asyncSpec?.operations ?? supportedOps, ...asyncSettings }
                    : null,
                });
              }}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <span>必传异步模式</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={paramSpec.allowExplicitN !== false}
              onChange={(e) => updateParamSpec({ allowExplicitN: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <span>允许调用方指定输出张数</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(paramSpec.allowWatermarkOverride)}
              onChange={(e) => updateParamSpec({ allowWatermarkOverride: e.target.checked })}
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

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="font-medium text-slate-700">可选尺寸白名单</label>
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
                  updateParamSpec({
                    allowedSizes: allowedSizes.includes(v) ? allowedSizes : [...allowedSizes, v],
                  });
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
                暂未配置尺寸白名单（可在右上角手动添加或通过快捷模板带入）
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
                      updateParamSpec({ allowedSizes: next.length > 0 ? next : null });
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

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="font-medium text-slate-700">可选画幅比例</label>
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
              <span className="text-[11px] text-slate-400">暂未配置画幅比例</span>
            ) : (
              ratioChips.map((ratio) => {
                const active = allowedAspectRatios.includes(ratio);
                return (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() =>
                      updateParamSpec({
                        allowedAspectRatios: toggleStringItem(allowedAspectRatios, ratio),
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

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="font-medium text-slate-700">可选输出格式</label>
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
              <span className="text-[11px] text-slate-400">暂未配置输出格式</span>
            ) : (
              formatChips.map((fmt) => {
                const active = allowedOutputFormats.includes(fmt);
                return (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() =>
                      updateParamSpec({
                        allowedOutputFormats: toggleStringItem(allowedOutputFormats, fmt),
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
    </div>
  );
}
