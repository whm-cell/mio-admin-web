import { useState } from 'react';

export const OUTPUT_FORMAT_OPTIONS = ['png', 'jpeg', 'webp'] as const;
function toggleStringItem(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export function DirectSizeRatioEditor({
  sizeChips,
  ratioChips,
  allowedSizes,
  allowedAspectRatios,
  onSizesChange,
  onRatiosChange,
}: {
  sizeChips: string[];
  ratioChips: string[];
  allowedSizes: string[];
  allowedAspectRatios: string[];
  onSizesChange: (next: string[] | null) => void;
  onRatiosChange: (next: string[]) => void;
}) {
  const [customSizeInput, setCustomSizeInput] = useState('');
  const [customRatioInput, setCustomRatioInput] = useState('');

  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="font-medium text-slate-700">可选尺寸 / 分辨率白名单</label>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              aria-label="新增直传尺寸"
              value={customSizeInput}
              onChange={(e) => setCustomSizeInput(e.target.value)}
              placeholder="新增如 1K / 2K / 1080p"
              className="px-2 py-1 rounded border border-slate-300 font-mono text-[11px]"
            />
            <button
              type="button"
              onClick={() => {
                const v = customSizeInput.trim();
                if (!v) return;
                onSizesChange(allowedSizes.includes(v) ? allowedSizes : [...allowedSizes, v]);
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
                  aria-pressed={active}
                  onClick={() => {
                    const next = toggleStringItem(allowedSizes, sz);
                    onSizesChange(next.length > 0 ? next : null);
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
              aria-label="新增直传画幅比例"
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
                onRatiosChange(
                  allowedAspectRatios.includes(v)
                    ? allowedAspectRatios
                    : [...allowedAspectRatios, v],
                );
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
                  aria-pressed={active}
                  onClick={() => onRatiosChange(toggleStringItem(allowedAspectRatios, ratio))}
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
    </div>
  );
}

export function DriverSpecificOptions({
  driver,
  requestDefaults,
  onRequestDefaultsPatch,
}: {
  driver: string;
  requestDefaults: Record<string, unknown>;
  onRequestDefaultsPatch: (patch: Record<string, unknown>) => void;
}) {
  if (driver === 'openai-images') {
    return (
      <label className="block max-w-xs font-medium text-slate-700">
        默认返回格式
        <select
          aria-label="OpenAI 默认返回格式"
          value={String(requestDefaults.responseFormat ?? '')}
          onChange={(e) => onRequestDefaultsPatch({ responseFormat: e.target.value || undefined })}
          className="block w-full mt-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
        >
          <option value="">默认</option>
          <option value="b64_json">b64_json</option>
          <option value="url">url</option>
        </select>
      </label>
    );
  }

  if (driver === 'volcengine-ark-images') {
    const watermarkVal =
      requestDefaults.watermark === true
        ? 'true'
        : requestDefaults.watermark === false
          ? 'false'
          : '';
    return (
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="font-medium text-slate-800">火山方舟 Ark 协议参数</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block font-medium text-slate-700 mb-1">默认水印 (watermark)</label>
            <select
              aria-label="火山默认水印"
              value={watermarkVal}
              onChange={(e) =>
                onRequestDefaultsPatch({
                  watermark:
                    e.target.value === 'true'
                      ? true
                      : e.target.value === 'false'
                        ? false
                        : undefined,
                })
              }
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
            >
              <option value="">未指定</option>
              <option value="false">关闭 (false)</option>
              <option value="true">开启 (true)</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              组图策略 (sequentialImageGeneration)
            </label>
            <select
              aria-label="火山组图策略"
              value={String(requestDefaults.sequentialImageGeneration ?? '')}
              onChange={(e) =>
                onRequestDefaultsPatch({
                  sequentialImageGeneration: e.target.value || undefined,
                })
              }
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
            >
              <option value="">未指定</option>
              <option value="disabled">disabled</option>
              <option value="auto">auto</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              返回格式 (responseFormat)
            </label>
            <select
              aria-label="火山默认返回格式"
              value={String(requestDefaults.responseFormat ?? '')}
              onChange={(e) =>
                onRequestDefaultsPatch({ responseFormat: e.target.value || undefined })
              }
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
            >
              <option value="">默认</option>
              <option value="b64_json">b64_json</option>
              <option value="url">url</option>
            </select>
          </div>
        </div>
      </div>
    );
  }

  if (driver === 'kling-images') {
    return (
      <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="font-medium text-slate-800">可灵 Kling 协议参数</div>
        <div className="max-w-xs">
          <label className="block font-medium text-slate-700 mb-1">
            参考图载荷格式 (referenceFormat)
          </label>
          <select
            aria-label="可灵参考图格式"
            value={String(requestDefaults.referenceFormat ?? '')}
            onChange={(e) =>
              onRequestDefaultsPatch({ referenceFormat: e.target.value || undefined })
            }
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
          >
            <option value="">未设（无参考图时）</option>
            <option value="image">image（单参考图，maxReferenceImages ≤ 1）</option>
            <option value="image_list">image_list（单图或多图数组）</option>
          </select>
        </div>
      </div>
    );
  }

  return null;
}
