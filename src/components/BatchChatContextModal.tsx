import { AlertTriangle, X } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { adminApi } from '../api';
import type { AdminModelItem } from '../types';
import {
  buildChatContextWindowRoutePatch,
  CHAT_CONTEXT_WINDOW_SHORTCUTS,
  formatContextWindowTokens,
  parseContextWindowInput,
  readChatContextWindow,
} from './chatContextWindow';

interface BatchChatContextModalProps {
  targets: AdminModelItem[];
  onClose: () => void;
  onRemoveTarget: (rawModelId: string) => void;
  onPublished: (message: string) => void;
}

export function BatchChatContextModal({
  targets,
  onClose,
  onRemoveTarget,
  onPublished,
}: BatchChatContextModalProps) {
  const [mode, setMode] = useState<'set' | 'clear'>('set');
  const [contextInput, setContextInput] = useState('');
  const [sourceKind, setSourceKind] = useState<'protocol-reference' | 'runtime-observation'>(
    'protocol-reference',
  );
  const [source, setSource] = useState('');
  const [sourceVersion, setSourceVersion] = useState('');
  const [changeSummary, setChangeSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const parsedValue = mode === 'set' ? parseContextWindowInput(contextInput) : null;
  const canSubmit = targets.length > 0 && !submitting && (mode === 'clear' || parsedValue !== null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (targets.length === 0) {
      setFormError('请至少保留 1 条已配置对话路由的模型');
      return;
    }
    if (mode === 'set' && parsedValue === null) {
      setFormError('请输入正整数上下文窗口 Token 数，或点击下方常见档位按钮');
      return;
    }

    setSubmitting(true);
    let result;
    try {
      const routes = targets.map((item) =>
        buildChatContextWindowRoutePatch(item, mode === 'clear' ? null : parsedValue, {
          sourceKind,
          source,
          sourceVersion,
        }),
      );
      const summaryText =
        changeSummary.trim() ||
        (mode === 'clear'
          ? `批量清空 ${targets.length} 条文本路由 contextWindow`
          : `批量设置 ${targets.length} 条文本路由 contextWindow=${parsedValue}`);
      result = await adminApi.publishBatchRoutes(routes, summaryText);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '批量更新文本路由上下文失败');
      return;
    } finally {
      setSubmitting(false);
    }
    const label =
      mode === 'clear'
        ? '已清空上下文窗口'
        : `上下文窗口=${formatContextWindowTokens(parsedValue!)} (${parsedValue!.toLocaleString('en-US')})`;
    onPublished(
      `批量更新文本路由完成（${label}）：更新 ${result.updated} 条，未变化 ${result.unchanged} 条`,
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4 py-6 overflow-y-auto">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4 my-auto text-xs"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              批量设置文本路由上下文窗口 (`contextWindow`)
            </h3>
            <p className="text-slate-500 mt-0.5">
              仅作用于已配置对话 (`chat`) 路由的所选模型，保留各路由原有驱动、路径与其他能力参数。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-amber-900 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            请按原厂官方文档或真实观测填写，<strong>不可高于模型真实上限</strong>
            （填大会导致漫剧分块或长对话超窗报错）。发布实质变更会递增路由版本号，并使所选路由的{' '}
            <code className="font-mono">verified</code> 状态回到待验证。
          </div>
        </div>

        {formError && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2 text-rose-700">
            {formError}
          </div>
        )}

        <div>
          <div className="font-medium text-slate-700 mb-1.5">
            本次目标文本路由（{targets.length} 条）
          </div>
          <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/70 p-2 flex flex-wrap gap-1.5">
            {targets.map((item) => {
              const current = readChatContextWindow(item.chatRoute);
              return (
                <span
                  key={item.rawModelId}
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white border border-slate-200 font-mono text-[11px] text-slate-800"
                >
                  <span>{item.rawModelId}</span>
                  <span className={current ? 'text-slate-400' : 'text-amber-600'}>
                    {current ? formatContextWindowTokens(current) : '未设'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveTarget(item.rawModelId)}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    title="从本批移除"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="font-medium text-slate-700">
              目标上下文窗口 Token 数 (`contextWindow`)
            </label>
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setMode('set')}
                className={`px-2.5 py-0.5 rounded-md font-medium cursor-pointer ${
                  mode === 'set' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                }`}
              >
                设为指定值
              </button>
              <button
                type="button"
                onClick={() => setMode('clear')}
                className={`px-2.5 py-0.5 rounded-md font-medium cursor-pointer ${
                  mode === 'clear' ? 'bg-white text-rose-700 shadow-2xs' : 'text-slate-600'
                }`}
              >
                清空为未设置
              </button>
            </div>
          </div>

          {mode === 'set' ? (
            <>
              <input
                type="number"
                min={1}
                step={1}
                value={contextInput}
                onChange={(e) => setContextInput(e.target.value)}
                placeholder="手动输入正整数，如 128000 或 1048576（默认不预填）"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono focus:border-indigo-500 outline-none"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500">常见档位快选：</span>
                {CHAT_CONTEXT_WINDOW_SHORTCUTS.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setContextInput(String(opt.tokens))}
                    title={`${opt.tokens.toLocaleString('en-US')} tokens`}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-mono transition cursor-pointer ${
                      contextInput === String(opt.tokens)
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700 font-semibold'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    {opt.label} ({opt.tokens.toLocaleString('en-US')})
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-rose-700">
              将从所选 {targets.length} 条对话路由移除{' '}
              <code className="font-mono">contextWindow</code>
              。清空后普通对话仍可用，但依赖窗口预算的漫剧分块与自动压缩将返回 409。
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1 border-t border-slate-100">
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              来源类型（填写来源时生效）
            </label>
            <select
              value={sourceKind}
              onChange={(e) =>
                setSourceKind(e.target.value as 'protocol-reference' | 'runtime-observation')
              }
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
            >
              <option value="protocol-reference">protocol-reference（官方文档）</option>
              <option value="runtime-observation">runtime-observation（实测观察）</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              更新来源依据（选填，留空沿用原值）
            </label>
            <input
              type="text"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="如原厂模型文档 URL 或说明"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              依据版本（选填，留空沿用原值）
            </label>
            <input
              type="text"
              value={sourceVersion}
              onChange={(e) => setSourceVersion(e.target.value)}
              placeholder={new Date().toISOString().slice(0, 10)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block font-medium text-slate-700 mb-1">变更审计备注（选填）</label>
          <input
            type="text"
            value={changeSummary}
            onChange={(e) => setChangeSummary(e.target.value)}
            placeholder="留空自动生成摘要"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg border border-slate-300 text-slate-700 cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-medium cursor-pointer"
          >
            {submitting
              ? '正在批量发布…'
              : mode === 'clear'
                ? `确认清空 ${targets.length} 条上下文`
                : `确认批量更新 (${targets.length} 条)`}
          </button>
        </div>
      </form>
    </div>
  );
}
