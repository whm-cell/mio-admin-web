import { AlertTriangle, X } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { adminApi } from '../api';
import type { AdminModelItem } from '../types';
import { catalogErrorMessage, useCatalogDialog } from './CreateModelModal';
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

interface AuditFields {
  sourceKind: 'protocol-reference' | 'runtime-observation';
  source: string;
  sourceVersion: string;
  changeSummary: string;
}

const inputClass =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 outline-none focus:border-indigo-500';
const buttonClass =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50';

function ContextAuditFields({
  values,
  disabled,
  onChange,
}: {
  values: AuditFields;
  disabled: boolean;
  onChange: (values: AuditFields) => void;
}) {
  return (
    <details className="border-t border-slate-200 pt-2">
      <summary className="cursor-pointer rounded py-1 font-medium text-slate-700 hover:text-slate-900 focus-visible:outline-indigo-500">
        补充来源与审计备注（选填）
      </summary>
      <fieldset disabled={disabled} className="mt-2 grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="font-medium text-slate-700">来源类型（填写依据时生效）</span>
          <select
            value={values.sourceKind}
            onChange={(event) =>
              onChange({ ...values, sourceKind: event.target.value as AuditFields['sourceKind'] })
            }
            className={inputClass + ' cursor-pointer'}
          >
            <option value="protocol-reference">官方文档</option>
            <option value="runtime-observation">实测观察</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-medium text-slate-700">更新依据</span>
          <input
            value={values.source}
            onChange={(event) => onChange({ ...values, source: event.target.value })}
            placeholder="留空沿用原依据"
            className={inputClass}
          />
        </label>
        <label className="space-y-1">
          <span className="font-medium text-slate-700">依据版本</span>
          <input
            value={values.sourceVersion}
            onChange={(event) => onChange({ ...values, sourceVersion: event.target.value })}
            placeholder="留空沿用原版本"
            className={inputClass}
          />
        </label>
        <label className="space-y-1">
          <span className="font-medium text-slate-700">审计备注</span>
          <input
            value={values.changeSummary}
            onChange={(event) => onChange({ ...values, changeSummary: event.target.value })}
            placeholder="留空自动生成摘要"
            className={inputClass}
          />
        </label>
      </fieldset>
    </details>
  );
}

export function BatchChatContextModal({
  targets,
  onClose,
  onRemoveTarget,
  onPublished,
}: BatchChatContextModalProps) {
  const [mode, setMode] = useState<'set' | 'clear'>('set');
  const [contextInput, setContextInput] = useState('');
  const [audit, setAudit] = useState<AuditFields>({
    sourceKind: 'protocol-reference',
    source: '',
    sourceVersion: '',
    changeSummary: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const dialogProps = useCatalogDialog(
    'batch-chat-context-title',
    onClose,
    submitting,
    'max-w-2xl',
  );
  const parsedValue = mode === 'set' ? parseContextWindowInput(contextInput) : null;
  const canSubmit = targets.length > 0 && !submitting && (mode === 'clear' || parsedValue !== null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    if (targets.length === 0) {
      setFormError('请至少保留 1 条已配置对话路由的模型');
      return;
    }
    if (mode === 'set' && parsedValue === null) {
      setFormError('请输入正整数，或选择下方的常用档位');
      return;
    }

    setFormError(null);
    setSubmitting(true);
    let result;
    try {
      const routes = targets.map((item) =>
        buildChatContextWindowRoutePatch(item, parsedValue, audit),
      );
      const summaryText =
        audit.changeSummary.trim() ||
        (parsedValue === null
          ? `批量清空 ${targets.length} 条文本路由 contextWindow`
          : `批量设置 ${targets.length} 条文本路由 contextWindow=${parsedValue}`);
      result = await adminApi.publishBatchRoutes(routes, summaryText);
    } catch (err) {
      setFormError(catalogErrorMessage(err, '批量更新对话路由上下文失败'));
      return;
    } finally {
      setSubmitting(false);
    }
    const label =
      parsedValue === null
        ? '已清空上下文窗口'
        : `上下文窗口 ${formatContextWindowTokens(parsedValue)}（${parsedValue.toLocaleString('en-US')}）`;
    onPublished(
      `批量更新文本路由完成（${label}），更新 ${result.updated} 条，未变化 ${result.unchanged} 条`,
    );
  }

  return (
    <dialog {...dialogProps}>
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="batch-chat-context-title" className="text-base font-semibold text-slate-900">
              批量设置上下文窗口
            </h2>
            <p className="mt-1 text-slate-600">更新所选模型的对话路由。</p>
          </div>
          <button
            type="button"
            aria-label="关闭"
            disabled={submitting}
            onClick={onClose}
            className={buttonClass}
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p className="leading-relaxed">
            请以官方文档或实测为准。<strong>填写值不能高于模型真实上限</strong>
            ，否则漫剧分块和长对话可能报错。发布变更会增加路由版本，并将实测状态恢复为待验证。
          </p>
        </div>
        {formError && (
          <p
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700"
          >
            {formError}
          </p>
        )}
        <div className="space-y-1.5">
          <p className="font-medium text-slate-700">所选对话路由（{targets.length} 条）</p>
          <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
            {targets.map((item) => {
              const current = readChatContextWindow(item.chatRoute);
              return (
                <span
                  key={item.rawModelId}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-slate-200 px-2 py-1 font-mono text-slate-800"
                >
                  <span className="truncate" title={item.rawModelId}>
                    {item.rawModelId}
                  </span>
                  <span className="shrink-0 text-slate-500">
                    {current ? formatContextWindowTokens(current) : '未设'}
                  </span>
                  <button
                    type="button"
                    aria-label={`移除 ${item.rawModelId}`}
                    disabled={submitting}
                    onClick={() => onRemoveTarget(item.rawModelId)}
                    className="shrink-0 rounded text-slate-500 hover:text-slate-900 focus-visible:outline-indigo-500 enabled:cursor-pointer"
                  >
                    <X className="size-3.5" />
                  </button>
                </span>
              );
            })}
          </div>
        </div>
        <fieldset disabled={submitting} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={mode === 'set'}
              onClick={() => setMode('set')}
              className={
                buttonClass +
                (mode === 'set' ? ' border-indigo-200 bg-indigo-50 text-indigo-700' : '')
              }
            >
              设为指定值
            </button>
            <button
              type="button"
              aria-pressed={mode === 'clear'}
              onClick={() => setMode('clear')}
              className={
                buttonClass +
                (mode === 'clear' ? ' border-indigo-200 bg-indigo-50 text-indigo-700' : '')
              }
            >
              清空为未设置
            </button>
          </div>
          {mode === 'set' ? (
            <>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">上下文窗口大小（Token）</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={contextInput}
                  onChange={(event) => setContextInput(event.target.value)}
                  placeholder="输入正整数"
                  className={inputClass + ' font-mono'}
                />
              </label>
              <div className="flex flex-wrap gap-1.5">
                {CHAT_CONTEXT_WINDOW_SHORTCUTS.map(({ label, tokens }) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={contextInput === String(tokens)}
                    onClick={() => setContextInput(String(tokens))}
                    className={
                      buttonClass +
                      (contextInput === String(tokens)
                        ? ' border-indigo-200 bg-indigo-50 text-indigo-700'
                        : '')
                    }
                    title={`${tokens.toLocaleString('en-US')} tokens`}
                  >
                    {label} ({tokens.toLocaleString('en-US')})
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
              清空所选对话路由的上下文窗口后，仍可普通对话。漫剧分块与自动压缩需重新设置窗口后才能使用。
            </p>
          )}
        </fieldset>
        <ContextAuditFields values={audit} disabled={submitting} onChange={setAudit} />
        <div className="flex justify-end gap-2">
          <button type="button" disabled={submitting} onClick={onClose} className={buttonClass}>
            取消
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="rounded-md bg-indigo-600 px-3.5 py-1.5 font-medium text-white hover:bg-indigo-700 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50"
          >
            {submitting
              ? '正在批量发布…'
              : mode === 'clear'
                ? `确认清空 ${targets.length} 条上下文`
                : `确认批量更新 (${targets.length} 条)`}
          </button>
        </div>
      </form>
    </dialog>
  );
}
