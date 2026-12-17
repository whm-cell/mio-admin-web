import { Check, Eye, EyeOff } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AdminModelItem, Category } from '../types';
import { OPERATION_LABELS } from './providerOperations';
import type { RouteDraft } from './routeFormHelpers';
import { imageRouteChoices } from './routeFormHelpers';

interface ModelMetadataSectionProps {
  model: AdminModelItem;
  categories: Category[];
  userVisible: boolean;
  displayLabel: string;
  vendorLabel: string;
  category: string;
  description: string;
  callNotes: string;
  savingModel: boolean;
  modelNotice: string | null;
  onUserVisibleChange: (value: boolean) => void;
  onDisplayLabelChange: (value: string) => void;
  onVendorLabelChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onCallNotesChange: (value: string) => void;
  onSave: () => void;
}

export function ModelMetadataSection({
  model,
  categories,
  userVisible,
  displayLabel,
  vendorLabel,
  category,
  description,
  callNotes,
  savingModel,
  modelNotice,
  onUserVisibleChange,
  onDisplayLabelChange,
  onVendorLabelChange,
  onCategoryChange,
  onDescriptionChange,
  onCallNotesChange,
  onSave,
}: ModelMetadataSectionProps) {
  const sceneBindings = model.sceneBindings ?? [];
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">1. 模型属性与 C 端可见性</h3>
        <button
          type="button"
          disabled={savingModel}
          onClick={onSave}
          className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium transition cursor-pointer"
        >
          {savingModel ? '保存中…' : '保存模型属性'}
        </button>
      </div>

      {modelNotice && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700 flex items-center gap-1.5">
          <Check className="h-3.5 w-3.5" /> {modelNotice}
        </div>
      )}

      {sceneBindings.length > 0 && (
        <div className="rounded-lg bg-indigo-50/70 border border-indigo-200 px-3 py-2 text-xs text-indigo-900">
          已绑定垂直业务场景：
          {sceneBindings
            .map((b) => `${b.label}（${b.role === 'primary' ? '主模型' : `降级 #${b.priority}`}）`)
            .join('、')}
          。可随时关闭 C 端可见（不影响垂直业务），删除或停用已启用场景路由前请先解绑。
        </div>
      )}

      <div>
        <label className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 cursor-pointer hover:bg-slate-50/70">
          <input
            type="checkbox"
            checked={userVisible}
            onChange={(e) => onUserVisibleChange(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          <div className="text-xs">
            <div className="font-medium text-slate-900 flex items-center gap-1.5">
              {userVisible ? (
                <Eye className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <EyeOff className="h-3.5 w-3.5 text-rose-600" />
              )}
              向 C 端用户开放可见
            </div>
            <p className="text-slate-500 mt-0.5">
              上架前需先启用路由；关闭后仅对 C 端隐藏，不影响垂直业务绑定。
            </p>
          </div>
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div>
          <label className="block font-medium text-slate-700 mb-1">展示名称</label>
          <input
            type="text"
            maxLength={100}
            value={displayLabel}
            onChange={(e) => onDisplayLabelChange(e.target.value)}
            placeholder="如 Seedream 5.0 专业版"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">归属厂商</label>
          <input
            type="text"
            maxLength={64}
            value={vendorLabel}
            onChange={(e) => onVendorLabelChange(e.target.value)}
            placeholder="如 volcengine / openai / kling"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">所属模态</label>
          <select
            value={category}
            onChange={(e) => onCategoryChange(e.target.value)}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
          >
            <option value="">未指定</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <div>
          <label className="block font-medium text-slate-700 mb-1">平台展示描述</label>
          <input
            type="text"
            maxLength={1000}
            value={description}
            onChange={(e) => onDescriptionChange(e.target.value)}
            placeholder="留空时回退上游原文"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">调用说明备注</label>
          <input
            type="text"
            maxLength={2000}
            value={callNotes}
            onChange={(e) => onCallNotesChange(e.target.value)}
            placeholder="例如：参考图数 + 输出张数 <= 15"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
          />
        </div>
      </div>
    </section>
  );
}

interface PublishDiffBoxProps {
  preflight: { blocked: boolean; feedback: ReactNode };
  currentBaselineRoute: Record<string, unknown> | null;
  publishPreview: RouteDraft;
  changeSummary: string;
  publishing: boolean;
  onChangeSummary: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

function summarizeRoutePublishDiff(
  baseline: Record<string, unknown> | null,
  next: RouteDraft,
): string {
  const driver = String(next.driver ?? '');
  if (!baseline) {
    const parts = [driver ? `驱动 ${driver}` : '', next.enabled === false ? '停用状态' : '启用'];
    if (next.operation === 'image.generate') {
      const choices = imageRouteChoices(next);
      if (choices.recommendedSizes.length > 0) {
        parts.push(`尺寸 ${choices.recommendedSizes.join('/')}`);
      }
      if (choices.recommendedAspectRatios.length > 0) {
        parts.push(`${choices.recommendedAspectRatios.length} 种比例`);
      }
    }
    return `新增配置：${parts.filter(Boolean).join(' · ')}`;
  }

  if (JSON.stringify(baseline) === JSON.stringify(next)) {
    return '与当前线上配置一致，无字段变更';
  }

  const changes: string[] = [];
  if (baseline.enabled !== next.enabled) {
    changes.push(next.enabled === false ? '已停用' : '已启用');
  }
  if (baseline.driver !== next.driver) {
    changes.push(`驱动 ${String(baseline.driver ?? '未设')} → ${driver || '未设'}`);
  }
  if (
    baseline.submitPath !== next.submitPath ||
    baseline.editPath !== next.editPath ||
    baseline.queryPathTemplate !== next.queryPathTemplate
  ) {
    changes.push('接口路径已调整');
  }
  if (next.operation === 'image.generate') {
    const prevChoices = imageRouteChoices(baseline);
    const nextChoices = imageRouteChoices(next);
    if (
      JSON.stringify(prevChoices.recommendedSizes) !== JSON.stringify(nextChoices.recommendedSizes)
    ) {
      changes.push(
        `尺寸 ${nextChoices.recommendedSizes.length ? nextChoices.recommendedSizes.join('/') : '不限'}`,
      );
    }
    if (
      JSON.stringify(prevChoices.recommendedAspectRatios) !==
      JSON.stringify(nextChoices.recommendedAspectRatios)
    ) {
      changes.push(`比例 ${nextChoices.recommendedAspectRatios.length} 种`);
    }
    const prevSpec = (baseline.paramSpec as Record<string, unknown> | undefined) ?? {};
    const nextSpec = (next.paramSpec as Record<string, unknown> | undefined) ?? {};
    if (prevSpec.maxN !== nextSpec.maxN) {
      changes.push(`最多 ${String(nextSpec.maxN ?? 1)} 张`);
    }
    if (prevSpec.maxReferenceImages !== nextSpec.maxReferenceImages) {
      changes.push(`参考图 ≤${String(nextSpec.maxReferenceImages ?? 0)}`);
    }
    if (JSON.stringify(baseline.requestDefaults) !== JSON.stringify(next.requestDefaults)) {
      changes.push('默认请求参数已更新');
    }
  }
  if (changes.length === 0) {
    changes.push('能力参数或来源配置已更新');
  }
  return changes.join(' · ');
}

export function PublishDiffBox({
  preflight,
  currentBaselineRoute,
  publishPreview,
  changeSummary,
  publishing,
  onChangeSummary,
  onCancel,
  onConfirm,
}: PublishDiffBoxProps) {
  const diffSummary = summarizeRoutePublishDiff(currentBaselineRoute, publishPreview);
  return (
    <div className="rounded-xl bg-indigo-50/70 border border-indigo-200 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-indigo-950">
          确认发布{OPERATION_LABELS[publishPreview.operation]}路由
        </span>
        <span className="text-indigo-800">{diffSummary}</span>
      </div>

      {preflight.feedback}
      <details className="rounded-lg border border-indigo-200/80 bg-white/80 px-3 py-2 text-[11px]">
        <summary className="cursor-pointer select-none font-medium text-slate-600">
          查看前后 JSON 差异
        </summary>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2.5">
          <div>
            <div className="font-medium text-slate-600 mb-1">当前线上配置：</div>
            <pre className="p-2.5 rounded-lg bg-white border border-slate-200 max-h-48 overflow-auto text-slate-700">
              {currentBaselineRoute
                ? JSON.stringify(currentBaselineRoute, null, 2)
                : '（当前未配置此操作的路由）'}
            </pre>
          </div>
          <div>
            <div className="font-medium text-indigo-700 mb-1">待发布新配置：</div>
            <pre className="p-2.5 rounded-lg bg-white border border-indigo-200 max-h-48 overflow-auto text-slate-900">
              {JSON.stringify(publishPreview, null, 2)}
            </pre>
          </div>
        </div>
      </details>

      <input
        type="text"
        value={changeSummary}
        onChange={(e) => onChangeSummary(e.target.value)}
        placeholder="填写本次变更说明（可选，记入版本历史）"
        className="w-full px-3 py-2 text-xs rounded-lg bg-white border border-indigo-300 outline-none"
      />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700 cursor-pointer"
        >
          返回继续编辑
        </button>
        <button
          type="button"
          disabled={publishing || preflight.blocked}
          onClick={onConfirm}
          className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
        >
          {publishing ? '正在发布…' : '确认发布并写入版本历史'}
        </button>
      </div>
    </div>
  );
}
