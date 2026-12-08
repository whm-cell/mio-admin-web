import { useEffect, useRef, useState } from 'react';
import { adminApi, ApiClientError } from '../api';
import type {
  OneLinkModelSpecItem,
  OneLinkModelSpecValues,
  OneLinkSpecFailure,
  OneLinkSpecWarning,
} from '../types';
import { CHAT_CONTEXT_WINDOW_SHORTCUTS, readChatContextWindow } from './chatContextWindow';
import type { RouteDraft } from './routeFormHelpers';
import { validateChatOutputBudget } from './routeFormHelpers';

export interface ChatSpecPull {
  rawModelId: string;
  onApply: (expected: RouteDraft, next: RouteDraft) => void;
}

interface ChatRouteFormProps {
  routeDraft: RouteDraft;
  drivers: string[];
  onChange: (next: RouteDraft) => void;
  specPull?: ChatSpecPull;
}

const REASONING_EFFORTS = ['low', 'medium', 'high'] as const;

const VISION_BUDGET_FIELDS = [
  { key: 'maxRequestImages', label: '单次最大图片数 (1..16)', max: 16 },
  { key: 'maxRequestImageBytes', label: '单次图片总字节 (1..20971520)', max: 20_971_520 },
  { key: 'requestImagePixelBudget', label: '像素总预算 (1..16777216)', max: 16_777_216 },
  { key: 'requestImageMaxBytes', label: '单图最大字节 (1..10485760)', max: 10_485_760 },
] as const;

const SPEC_FAILURE_LABELS: Record<OneLinkSpecFailure, string> = {
  UPSTREAM_TIMEOUT: 'OneLink 响应超时，请稍后再试。',
  UPSTREAM_RATE_LIMITED: 'OneLink 访问过于频繁，请稍后再试。',
  UPSTREAM_UNAVAILABLE: 'OneLink 暂不可用，请稍后再试。',
  UPSTREAM_RESPONSE_INVALID: 'OneLink 返回的规格有误，请核对官网。',
};

export const SPEC_WARNING_LABELS: Record<OneLinkSpecWarning, string> = {
  MAX_OUTPUT_MISSING: '未提供最大输出上限。',
  CONTEXT_UNIT_SUSPECT: '上下文窗口为正数且不超过 8 千，单位疑似有误。',
  MAX_OUTPUT_EXCEEDS_CONTEXT: '最大输出超过上下文窗口，请核对。',
  CHANNEL_LIMITS_DIVERGED: '线路额度不同，建议采用较小值。',
};

export function modelSpecFailure(item: Exclude<OneLinkModelSpecItem, { status: 'ok' }>): string {
  return item.status === 'not_found'
    ? 'OneLink 未找到该型号的公开规格。'
    : SPEC_FAILURE_LABELS[item.errorCode];
}

export function modelSpecRequestError(error: unknown, fallback: string): string {
  if (error instanceof ApiClientError) {
    if (error.status === 401) return '管理员会话已失效，请重新登录。';
    if (error.status === 403) return '当前页面无法访问此管理接口。';
    if (error.status === 429) return '请求过于频繁，请稍后再试。';
    if (error.code === 'ROUTE_INVALID') return '路由校验失败，请核对待发布的规格。';
  }
  return fallback;
}

export function readChatCapabilities(route: Record<string, unknown>): Record<string, unknown> {
  const meta = route.capabilityMetadata;
  return meta && typeof meta === 'object' && !Array.isArray(meta)
    ? (meta as Record<string, unknown>)
    : {};
}

export function hasChatImageBudget(route: Record<string, unknown>): boolean {
  const meta = readChatCapabilities(route);
  return VISION_BUDGET_FIELDS.some(({ key }) => Object.hasOwn(meta, key));
}

export function chatSupportsVision(meta: Record<string, unknown>): boolean {
  return Array.isArray(meta.inputModalities) && meta.inputModalities.includes('image');
}

function setVisionCapability(meta: Record<string, unknown>, enabled: boolean) {
  meta.inputModalities = enabled ? ['text', 'image'] : ['text'];
  if (!enabled) {
    for (const { key } of VISION_BUDGET_FIELDS) delete meta[key];
  }
}

export function applyChatModelSpecs(route: RouteDraft, specs: OneLinkModelSpecValues): RouteDraft {
  const { contextWindow, maxOutputTokens, supportsVision } = specs;
  if (contextWindow === null && maxOutputTokens === null && supportsVision === null) return route;
  const capabilityMetadata = { ...readChatCapabilities(route) };
  if (contextWindow !== null) capabilityMetadata.contextWindow = contextWindow;
  if (maxOutputTokens !== null) capabilityMetadata.maxOutputTokens = maxOutputTokens;
  if (supportsVision !== null) setVisionCapability(capabilityMetadata, supportsVision);
  return { ...route, capabilityMetadata };
}

export function formatSpecRange(range: [number, number]): string {
  return range.map((value) => value.toLocaleString('zh-CN')).join('–');
}

function ChatModelSpecsAction({
  rawModelId,
  routeDraft,
  onApply,
}: ChatSpecPull & { routeDraft: RouteDraft }) {
  const request = useRef<AbortController | null>(null);
  const [pendingDraft, setPendingDraft] = useState<RouteDraft | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; failed?: boolean } | null>(null);
  const loading = pendingDraft === routeDraft;

  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [rawModelId, routeDraft],
  );

  async function loadSpecs() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPendingDraft(routeDraft);
    setFeedback(null);
    try {
      const {
        items: [spec],
      } = await adminApi.fetchOneLinkModelSpecs([rawModelId], controller.signal);
      if (controller.signal.aborted) return;
      if (spec.status !== 'ok') {
        setFeedback({ message: modelSpecFailure(spec), failed: true });
        return;
      }
      const next = applyChatModelSpecs(routeDraft, spec);
      if (next !== routeDraft) onApply(routeDraft, next);
      const warnings = spec.warnings.map((warning) => SPEC_WARNING_LABELS[warning]);
      const ranges = [
        spec.contextRange && `上下文 ${formatSpecRange(spec.contextRange)}`,
        spec.maxOutputRange && `最大输出 ${formatSpecRange(spec.maxOutputRange)}`,
      ].filter(Boolean);
      const outcome = next === routeDraft ? '未提供可预填的规格。' : '已将规格建议填入草稿。';
      setFeedback({ message: [...warnings, ...ranges].join(' ') || outcome });
    } catch (error) {
      if (!controller.signal.aborted) {
        setFeedback({
          message: modelSpecRequestError(error, '规格拉取失败，请稍后再试。'),
          failed: true,
        });
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPendingDraft(null);
      }
    }
  }

  const message = loading ? '正在拉取规格…' : feedback?.message;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <button
        type="button"
        disabled={loading}
        onClick={() => void loadSpecs()}
        className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 enabled:cursor-pointer disabled:opacity-60"
      >
        从 OneLink 拉取规格
      </button>
      <span
        role="status"
        title={message}
        className={`min-w-0 truncate leading-5 ${feedback?.failed && !loading ? 'text-rose-700' : 'text-slate-600'}`}
      >
        {message}
      </span>
    </div>
  );
}

export function ChatRouteForm({ routeDraft, drivers, onChange, specPull }: ChatRouteFormProps) {
  const capabilityMetadata = readChatCapabilities(routeDraft);
  const chatContextWindow = readChatContextWindow(routeDraft);
  const chatBudgetError = validateChatOutputBudget(routeDraft);
  const hasVision = chatSupportsVision(capabilityMetadata);
  const reasoning = capabilityMetadata.reasoning as
    { supported?: boolean; efforts?: string[] } | undefined;
  const reasoningSupported = reasoning?.supported === true;
  const reasoningEfforts = Array.isArray(reasoning?.efforts) ? reasoning.efforts : [];
  const driverValue = String(routeDraft.driver ?? '');
  const driverOptions =
    driverValue && !drivers.includes(driverValue) ? [driverValue, ...drivers] : drivers;

  const updateMeta = (updater: (meta: Record<string, unknown>) => void) => {
    const next = { ...capabilityMetadata };
    updater(next);
    onChange({ ...routeDraft, capabilityMetadata: next });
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
            placeholder="openai / anthropic / volcengine"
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
            placeholder="/v1/chat/completions 或 /v1/messages"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
          />
        </div>
        <div>
          <label
            htmlFor="route-chat-cache-retention"
            className="block font-medium text-slate-700 mb-1"
          >
            Prompt 缓存策略
          </label>
          <select
            id="route-chat-cache-retention"
            value={String(capabilityMetadata.cacheRetention ?? '')}
            onChange={(e) =>
              updateMeta((next) => {
                if (e.target.value) next.cacheRetention = e.target.value;
                else delete next.cacheRetention;
              })
            }
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
          >
            <option value="">未配置</option>
            <option value="none">none（不保留）</option>
            <option value="short">short（短期缓存）</option>
            <option value="long">long（长期缓存）</option>
          </select>
        </div>
      </div>

      <div className="space-y-3 pt-3 border-t border-slate-100">
        {specPull && (
          <ChatModelSpecsAction key={specPull.rawModelId} routeDraft={routeDraft} {...specPull} />
        )}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor="route-chat-max-output-tokens"
              className="block font-medium text-slate-700 mb-1"
            >
              最大输出 Token
            </label>
            <input
              id="route-chat-max-output-tokens"
              type="number"
              min={1}
              max={chatContextWindow ?? undefined}
              value={String(capabilityMetadata.maxOutputTokens ?? '')}
              placeholder="如 65536 / 393216"
              aria-invalid={chatBudgetError ? true : undefined}
              aria-describedby="route-chat-max-output-tokens-hint"
              onChange={(e) => {
                const value = e.target.value;
                updateMeta((next) => {
                  if (value === '') {
                    delete next.maxOutputTokens;
                  } else {
                    const tokens = Number(value);
                    if (!Number.isFinite(tokens)) return;
                    next.maxOutputTokens = tokens;
                  }
                });
              }}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 tabular-nums"
            />
            <p
              id="route-chat-max-output-tokens-hint"
              role={chatBudgetError ? 'alert' : undefined}
              className={`mt-1 min-h-8 text-[10px] leading-4 ${chatBudgetError ? 'text-rose-600' : 'text-slate-500'}`}
            >
              {chatBudgetError ??
                (capabilityMetadata.maxOutputTokens === undefined
                  ? '可留空。平台默认或漫剧须按模型规格填写。'
                  : null)}
            </p>
          </div>
          <div>
            <label
              htmlFor="route-chat-context-window"
              className="block font-medium text-slate-700 mb-1"
            >
              上下文窗口（可选）
            </label>
            <input
              id="route-chat-context-window"
              type="number"
              min={1}
              value={
                capabilityMetadata.contextWindow ? Number(capabilityMetadata.contextWindow) : ''
              }
              onChange={(e) =>
                updateMeta((next) => {
                  if (e.target.value) next.contextWindow = Number(e.target.value);
                  else delete next.contextWindow;
                })
              }
              placeholder="如 128000"
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
            />
            <div className="flex flex-wrap items-center gap-1 mt-1.5">
              {CHAT_CONTEXT_WINDOW_SHORTCUTS.map((opt) => {
                const active = Number(capabilityMetadata.contextWindow) === opt.tokens;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() =>
                      updateMeta((next) => {
                        next.contextWindow = opt.tokens;
                      })
                    }
                    title={`${opt.tokens.toLocaleString('en-US')} tokens`}
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-mono transition cursor-pointer ${
                      active
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700 font-semibold'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
              {capabilityMetadata.contextWindow !== undefined && (
                <button
                  type="button"
                  onClick={() =>
                    updateMeta((next) => {
                      delete next.contextWindow;
                    })
                  }
                  className="px-1.5 py-0.5 rounded border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-600 text-[10px] text-slate-500 cursor-pointer"
                >
                  清空
                </button>
              )}
            </div>
            <p className="text-[10px] text-slate-500 mt-1">
              普通对话可留空；漫剧分块与自动压缩必填，不可高于模型真实上限。
            </p>
          </div>
          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={hasVision}
                onChange={(e) => updateMeta((next) => setVisionCapability(next, e.target.checked))}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span>支持视觉图片输入</span>
            </label>
          </div>
        </div>

        {/* Reasoning configuration */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-800">
              <input
                type="checkbox"
                checked={reasoningSupported}
                onChange={(e) =>
                  updateMeta((next) => {
                    if (e.target.checked) {
                      next.reasoning = { supported: true };
                    } else {
                      delete next.reasoning;
                      delete next.streamIdleTimeoutMs;
                    }
                  })
                }
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              支持思考 / 推理模式
            </label>
            {reasoningSupported && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500">推理档位:</span>
                {REASONING_EFFORTS.map((effort) => {
                  const active = reasoningEfforts.includes(effort);
                  return (
                    <button
                      key={effort}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        updateMeta((next) => {
                          const updated = active
                            ? reasoningEfforts.filter((item) => item !== effort)
                            : [...reasoningEfforts, effort];
                          next.reasoning =
                            updated.length > 0
                              ? { supported: true, efforts: updated }
                              : { supported: true };
                        })
                      }
                      className={`px-2 py-0.5 rounded border font-mono text-[11px] cursor-pointer ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {effort}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          {reasoningSupported && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="route-chat-stream-idle-timeout"
                  className="block font-medium text-slate-700 mb-1"
                >
                  流式空闲超时（毫秒，可选）
                </label>
                <input
                  id="route-chat-stream-idle-timeout"
                  type="number"
                  min={1}
                  max={120_000}
                  value={String(capabilityMetadata.streamIdleTimeoutMs ?? '')}
                  placeholder="留空用默认，如 90000"
                  onChange={(e) =>
                    updateMeta((next) => {
                      if (!e.target.value) {
                        delete next.streamIdleTimeoutMs;
                        return;
                      }
                      const parsed = Number(e.target.value);
                      if (Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 120_000) {
                        next.streamIdleTimeoutMs = parsed;
                      }
                    })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                />
              </div>
            </div>
          )}
        </div>

        {/* Collapsible vision image budget */}
        {hasVision && (
          <details className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <summary className="cursor-pointer font-medium text-slate-700">
              视觉图片输入预算限制（选填，留空走平台默认预算）
            </summary>
            <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {VISION_BUDGET_FIELDS.map(({ key, label, max }) => (
                <div key={key}>
                  <label className="block font-medium text-slate-700 mb-1">{label}</label>
                  <input
                    type="number"
                    min={1}
                    max={max}
                    value={String(capabilityMetadata[key] ?? '')}
                    placeholder="留空走默认"
                    onChange={(e) =>
                      updateMeta((next) => {
                        if (!e.target.value) {
                          delete next[key];
                          return;
                        }
                        const parsed = Number(e.target.value);
                        if (Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= max) {
                          next[key] = parsed;
                        }
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                  />
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
