import { useState } from 'react';
import type { RouteDraft } from './routeFormHelpers';

export const OUTPUT_FORMAT_OPTIONS = ['png', 'jpeg', 'webp'] as const;
export const IMAGE_ASYNC_LIMITS = {
  maxQueries: { min: 1, max: 200 },
  maxAgeSeconds: { min: 1, max: 86400 },
};
function toggleStringItem(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export function DirectSizeRatioEditor({
  sizeChips,
  ratioChips,
  allowedSizes,
  allowedAspectRatios,
  showAspectRatios = true,
  onSizesChange,
  onRatiosChange,
}: {
  sizeChips: string[];
  ratioChips: string[];
  allowedSizes: string[];
  allowedAspectRatios: string[];
  showAspectRatios?: boolean;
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

      {showAspectRatios ? (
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
      ) : (
        <p className="text-[11px] text-slate-500">
          火山方舟直传尺寸模式不支持独立画幅比例；需要画幅比例请切换到「档位 × 比例映射矩阵」。
        </p>
      )}
    </div>
  );
}

interface ImageAdvancedProtocolDetailsProps {
  fixedSubmitPath?: string;
  routeDraft: RouteDraft;
  driverValue: string;
  knownDriver: boolean;
  isAsyncActive: boolean;
  maxRefImages: number;
  fixedOutputFormat: string;
  asyncSettings: { maxQueries: number; maxAgeSeconds: number };
  onUpdateRoute: (next: RouteDraft) => void;
  onToggleAsync: (checked: boolean) => void;
  onAsyncLimitChange: (field: keyof typeof IMAGE_ASYNC_LIMITS, raw: string) => void;
}

export function ImageAdvancedProtocolDetails({
  fixedSubmitPath,
  routeDraft,
  driverValue,
  knownDriver,
  isAsyncActive,
  maxRefImages,
  fixedOutputFormat,
  asyncSettings,
  onUpdateRoute,
  onToggleAsync,
  onAsyncLimitChange,
}: ImageAdvancedProtocolDetailsProps) {
  const currentSubmitPath = String(routeDraft.submitPath ?? '');
  const isKling = driverValue === 'kling-images';
  const isVidu = driverValue === 'vidu-images';
  const summary = [
    isAsyncActive ? '异步' : '同步',
    currentSubmitPath.trim() || '未设路径',
    fixedOutputFormat ? `固定 ${fixedOutputFormat}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <details className="rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2">
      <summary className="cursor-pointer select-none flex items-center justify-between gap-2 text-xs text-slate-600">
        <span className="font-medium text-slate-700">高级协议与路径设置</span>
        <span className="font-mono text-[11px] text-slate-400 truncate">{summary}</span>
      </summary>

      <div className="space-y-3 pt-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-slate-700 mb-1">提交路径</label>
            <input
              type="text"
              aria-label="提交路径"
              readOnly={fixedSubmitPath !== undefined && currentSubmitPath === fixedSubmitPath}
              value={currentSubmitPath}
              onChange={(e) => onUpdateRoute({ ...routeDraft, submitPath: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
            />
          </div>
          {driverValue === 'openai-images' && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">编辑路径</label>
              <input
                type="text"
                aria-label="编辑路径"
                required={maxRefImages > 0}
                value={String(routeDraft.editPath ?? '')}
                onChange={(e) => {
                  const next = { ...routeDraft };
                  if (e.target.value.trim()) next.editPath = e.target.value.trim();
                  else delete next.editPath;
                  onUpdateRoute(next);
                }}
                placeholder="如 /v1/images/edits（支持参考图时必填）"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
              />
            </div>
          )}
          <div>
            <label className="block font-medium text-slate-700 mb-1">固定输出格式</label>
            <select
              aria-label="固定输出格式"
              value={fixedOutputFormat}
              onChange={(e) =>
                onUpdateRoute({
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
          {!knownDriver && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">原厂标识</label>
              <input
                type="text"
                aria-label="原厂标识"
                value={String(routeDraft.vendor ?? '')}
                onChange={(e) => onUpdateRoute({ ...routeDraft, vendor: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
              />
            </div>
          )}
        </div>

        {knownDriver ? (
          <div className="text-[11px] text-slate-500">
            执行模式：{isAsyncActive ? '异步轮询（由驱动固定）' : '同步直出（由驱动固定）'}
            {isVidu ? ' · 单次固定输出 1 张' : ''}
          </div>
        ) : (
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={isAsyncActive}
              onChange={(e) => onToggleAsync(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <span>异步模式</span>
          </label>
        )}

        {isAsyncActive && (
          <div className="grid grid-cols-2 gap-3 rounded-lg bg-white border border-slate-200 p-3">
            <div className="col-span-2">
              <label className="block font-medium text-slate-700 mb-1">
                异步查询模板（含 {'{task_id}'}）
              </label>
              <input
                type="text"
                aria-label="异步查询模板"
                value={String(routeDraft.queryPathTemplate ?? '')}
                readOnly={isKling || isVidu}
                onChange={(e) => {
                  const next = { ...routeDraft };
                  if (e.target.value.trim()) next.queryPathTemplate = e.target.value.trim();
                  else delete next.queryPathTemplate;
                  onUpdateRoute(next);
                }}
                placeholder="如 /kling/v1/images/generations/{task_id}"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono read-only:bg-slate-50 read-only:text-slate-500"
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
                onChange={(e) => onAsyncLimitChange('maxQueries', e.target.value)}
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
                onChange={(e) => onAsyncLimitChange('maxAgeSeconds', e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
              />
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
