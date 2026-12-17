import { X } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { adminApi } from '../api';
import type { AdminModelItem, MediaProtocol, RouteTemplateItem } from '../types';
import { templatesForModels } from './mediaProtocols';
import { catalogErrorMessage, useCatalogDialog } from './CreateModelModal';
import { OPERATION_LABELS } from './providerOperations';

interface BatchApplyTemplateModalProps {
  targets: AdminModelItem[];
  templates: RouteTemplateItem[];
  mediaProtocols?: MediaProtocol[];
  onClose: () => void;
  onPublished: (message: string) => void;
}

const inputClass =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500';
const buttonClass =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50';

export function BatchApplyTemplateModal({
  targets,
  templates: allTemplates,
  mediaProtocols,
  onClose,
  onPublished,
}: BatchApplyTemplateModalProps) {
  const templates = templatesForModels(allTemplates, mediaProtocols, targets);
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? '');
  const [summary, setSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogProps = useCatalogDialog(
    'batch-apply-template-title',
    onClose,
    submitting,
    'max-w-xl',
  );

  const selectedTemplate = templates.find((tpl) => tpl.id === templateId);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting || !selectedTemplate || targets.length === 0) return;
    setSubmitting(true);
    setError(null);
    let result;
    try {
      const routes = targets.map((model) => ({
        ...structuredClone(selectedTemplate.routeTemplate),
        rawModelId: model.rawModelId,
      }));
      result = await adminApi.publishBatchRoutes(
        routes,
        summary.trim() ||
          `批量套用快捷模板 ${selectedTemplate.templateKey}（${targets.length} 个模型）`,
      );
    } catch (err) {
      setError(catalogErrorMessage(err, '批量套用快捷模板失败'));
      return;
    } finally {
      setSubmitting(false);
    }
    onPublished(
      `已为 ${targets.length} 个模型批量套用模板「${selectedTemplate.label}」：新增 ${result.inserted} 条，更新 ${result.updated} 条，未变化 ${result.unchanged} 条`,
    );
  }

  return (
    <dialog {...dialogProps}>
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="batch-apply-template-title" className="text-base font-semibold text-slate-900">
              批量套用快捷配置模板 ({targets.length} 个模型)
            </h2>
            <p className="mt-1 text-slate-600">
              将选定数据库模板的协议路由批量发布到所选模型（同名 operation 路由将被覆盖更新）。
            </p>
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

        <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
          {targets.map((model) => (
            <span
              key={model.rawModelId}
              className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-800"
            >
              {model.rawModelId}
            </span>
          ))}
        </div>

        <label className="block space-y-1">
          <span className="font-medium text-slate-700">选择快捷配置模板</span>
          <select
            className={inputClass + ' enabled:cursor-pointer disabled:bg-slate-50'}
            value={templateId}
            disabled={submitting || templates.length === 0}
            onChange={(event) => setTemplateId(event.target.value)}
          >
            {templates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                [{OPERATION_LABELS[tpl.operation]}] {tpl.label} ({tpl.driver})
              </option>
            ))}
          </select>
        </label>

        {templates.length === 0 && (
          <p className="text-slate-600">
            所选模型无共同适用的快捷模板，请按型号或协议分组后再批量套用。
          </p>
        )}

        {selectedTemplate && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600 space-y-1">
            <div>
              操作：<span className="font-mono text-slate-900">{selectedTemplate.operation}</span> ·
              驱动：<span className="font-mono text-slate-900">{selectedTemplate.driver}</span>
            </div>
            <div>{selectedTemplate.description}</div>
          </div>
        )}

        <label className="block space-y-1">
          <span className="font-medium text-slate-700">变更说明（选填）</span>
          <input
            type="text"
            value={summary}
            disabled={submitting}
            onChange={(event) => setSummary(event.target.value)}
            placeholder="留空自动生成批量套用摘要"
            className={inputClass}
          />
        </label>

        {error && (
          <p
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700"
          >
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" disabled={submitting} onClick={onClose} className={buttonClass}>
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || !selectedTemplate || targets.length === 0}
            className="rounded-md bg-indigo-600 px-3.5 py-1.5 font-medium text-white hover:bg-indigo-700 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50"
          >
            {submitting ? '正在批量发布…' : `确认批量套用 (${targets.length})`}
          </button>
        </div>
      </form>
    </dialog>
  );
}
