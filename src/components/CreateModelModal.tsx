import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, SyntheticEvent } from 'react';
import { adminApi } from '../api';
import type { AdminModelItem, Category, MediaProtocol, RouteTemplateItem } from '../types';
import { templatesForModels } from './mediaProtocols';
import { MODEL_CATEGORY_LABELS } from './PlatformDefaultsCard';
import { OPERATION_LABELS } from './providerOperations';

export function catalogErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}

export function useCatalogDialog(
  titleId: string,
  onClose: () => void,
  submitting: boolean,
  panelStyle: string,
) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) {
        trigger.focus({ preventScroll: true });
      }
    };
  }, []);

  return {
    ref,
    role: 'dialog',
    'aria-modal': true,
    'aria-labelledby': titleId,
    onCancel(event: SyntheticEvent<HTMLDialogElement>) {
      event.preventDefault();
      if (!submitting) onClose();
    },
    className: `fixed inset-0 m-auto h-fit max-h-[calc(100dvh_-_3rem)] w-[calc(100%_-_2rem)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 text-xs backdrop:bg-slate-900/40 ${panelStyle}`,
  };
}

interface CreateModelModalProps {
  categories: Category[];
  templates?: RouteTemplateItem[];
  mediaProtocols?: MediaProtocol[];
  existingModels?: AdminModelItem[];
  initialCopyFrom?: AdminModelItem | null;
  onClose: () => void;
  onCreated: (rawModelId: string, openDrawer: boolean, notice?: string) => void;
}

const inputClass =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500';
const closeClass =
  'cursor-pointer rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-100 focus-visible:outline-indigo-500 disabled:opacity-50';
const checkboxClass = 'size-4 accent-indigo-600 focus-visible:outline-indigo-500';
const buttonClass =
  'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-50 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-50';

function collectRoutesFromModel(model: AdminModelItem, nextRawModelId: string) {
  return [
    model.chatRoute,
    model.imageRoute,
    model.videoRoute,
    ...model.audioRoutes.map((item) => item.route),
  ]
    .filter((route): route is Record<string, unknown> => route !== null)
    .map((route) => ({ ...structuredClone(route), rawModelId: nextRawModelId }));
}

export function CreateModelModal({
  categories,
  templates: allTemplates = [],
  mediaProtocols,
  existingModels = [],
  initialCopyFrom = null,
  onClose,
  onCreated,
}: CreateModelModalProps) {
  const [copySourceId, setCopySourceId] = useState(initialCopyFrom?.rawModelId ?? '');
  const [rawModelId, setRawModelId] = useState('');
  const [displayLabel, setDisplayLabel] = useState(
    initialCopyFrom?.displayLabel ? `${initialCopyFrom.displayLabel} (副本)` : '',
  );
  const [vendorLabel, setVendorLabel] = useState(initialCopyFrom?.vendorLabel ?? '');
  const [category, setCategory] = useState<Category | ''>(initialCopyFrom?.category ?? 'image');
  const [description, setDescription] = useState(initialCopyFrom?.description ?? '');
  const [callNotes, setCallNotes] = useState(initialCopyFrom?.policy.callNotes ?? '');
  const [templateId, setTemplateId] = useState('');
  const [openDrawer, setOpenDrawer] = useState(!initialCopyFrom);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogProps = useCatalogDialog('model-create-title', onClose, submitting, 'max-w-xl');

  const copySource = existingModels.find((m) => m.rawModelId === copySourceId) ?? initialCopyFrom;
  const templates = templatesForModels(allTemplates, mediaProtocols, [
    { rawModelId: rawModelId.trim() },
  ]);
  const tpl = templates.find((item) => item.id === templateId);

  function handleSelectCopySource(sourceId: string) {
    setCopySourceId(sourceId);
    if (!sourceId) return;
    setTemplateId('');
    const source = existingModels.find((m) => m.rawModelId === sourceId);
    if (!source) return;
    setDisplayLabel(source.displayLabel ? `${source.displayLabel} (副本)` : '');
    setVendorLabel(source.vendorLabel ?? '');
    setCategory(source.category ?? '');
    setDescription(source.description ?? '');
    setCallNotes(source.policy.callNotes ?? '');
    setOpenDrawer(false);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting || !rawModelId.trim()) return;
    const trimmedId = rawModelId.trim();
    const attributes = {
      rawModelId: trimmedId,
      displayLabel: displayLabel.trim() || null,
      vendorLabel: vendorLabel.trim() || null,
      category: category || null,
      description: description.trim() || null,
      callNotes: callNotes.trim() || null,
    };
    setSubmitting(true);
    setError(null);
    try {
      await adminApi.createModel(attributes);
    } catch (err) {
      setError(catalogErrorMessage(err, '新建模型失败'));
      setSubmitting(false);
      return;
    }

    let secondaryNotice: string | undefined;
    try {
      if (copySourceId && copySource) {
        const routes = collectRoutesFromModel(copySource, trimmedId);
        if (routes.length > 0) {
          await adminApi.publishBatchRoutes(routes, `从已有模型 ${copySource.rawModelId} 复制路由`);
          secondaryNotice = `已新建手动模型 ${trimmedId} 并复制 ${routes.length} 条路由（默认隐藏，请核对后上架）`;
        } else {
          secondaryNotice = `已新建手动模型 ${trimmedId}（源模型 ${copySource.rawModelId} 暂无可复制路由）`;
        }
      } else if (tpl) {
        const route = { ...structuredClone(tpl.routeTemplate), rawModelId: trimmedId };
        await adminApi.publishRoute(route, `新建手动模型并套用模板 ${tpl.templateKey}`);
        secondaryNotice = `已新建手动模型 ${trimmedId} 并套用模板「${tpl.label}」发布路由（默认隐藏）`;
      }
    } catch (err) {
      secondaryNotice = `模型 ${trimmedId} 已创建，但第二步路由写入失败（${catalogErrorMessage(err, '路由参数校验未通过')}），请在列表打开路由抽屉补配`;
    } finally {
      setSubmitting(false);
    }

    onCreated(trimmedId, openDrawer && !secondaryNotice?.includes('失败'), secondaryNotice);
  }

  return (
    <dialog {...dialogProps}>
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="model-create-title" className="text-base font-semibold text-slate-900">
              {initialCopyFrom
                ? `复制新建手动模型（源：${initialCopyFrom.rawModelId}）`
                : '新建模型'}
            </h2>
            <p className="mt-1 text-slate-600">新建模型默认隐藏。请先发布并启用路由，再上架。</p>
          </div>
          <button
            type="button"
            aria-label="关闭"
            disabled={submitting}
            onClick={onClose}
            className={closeClass}
          >
            <X className="size-4" />
          </button>
        </div>

        <fieldset disabled={submitting} className="grid gap-3 sm:grid-cols-2">
          {existingModels.length > 0 && (
            <label className="space-y-1 sm:col-span-2">
              <span className="font-medium text-slate-700">从已有模型复制元数据与路由（可选）</span>
              <select
                className={inputClass + ' cursor-pointer font-mono'}
                value={copySourceId}
                onChange={(event) => handleSelectCopySource(event.target.value)}
              >
                <option value="">不复制（空白新建）</option>
                {existingModels.map((item) => (
                  <option key={item.rawModelId} value={item.rawModelId}>
                    {item.rawModelId}
                    {item.displayLabel ? ` · ${item.displayLabel}` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="space-y-1">
            <span className="font-medium text-slate-700">模型 ID</span>
            <input
              className={inputClass + ' font-mono'}
              value={rawModelId}
              onChange={(event) => setRawModelId(event.target.value)}
              placeholder="如 s-gpt-5.6-terra-c 或自定义线路 ID"
              required
              autoFocus
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-700">模型名称</span>
            <input
              className={inputClass}
              value={displayLabel}
              onChange={(event) => setDisplayLabel(event.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-700">供应商</span>
            <input
              className={inputClass + ' font-mono'}
              value={vendorLabel}
              onChange={(event) => setVendorLabel(event.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-700">模型分类</span>
            <select
              className={inputClass + ' cursor-pointer'}
              value={category}
              onChange={(event) => setCategory(event.target.value as Category | '')}
            >
              <option value="">未分类</option>
              {categories.map((value) => (
                <option key={value} value={value}>
                  {MODEL_CATEGORY_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          {templates.length > 0 && !copySourceId && (
            <label className="space-y-1 sm:col-span-2">
              <span className="font-medium text-slate-700">
                创建时顺带套用快捷配置模板发布路由（可选）
              </span>
              <select
                className={inputClass + ' cursor-pointer'}
                value={tpl?.id ?? ''}
                onChange={(event) => {
                  setTemplateId(event.target.value);
                  if (event.target.value) setOpenDrawer(false);
                }}
              >
                <option value="">暂不套用模板</option>
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    [{OPERATION_LABELS[tpl.operation]}] {tpl.label} ({tpl.driver})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="space-y-1 sm:col-span-2">
            <span className="font-medium text-slate-700">模型描述</span>
            <textarea
              className={inputClass}
              rows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="font-medium text-slate-700">调用备注</span>
            <textarea
              className={inputClass}
              rows={2}
              value={callNotes}
              onChange={(event) => setCallNotes(event.target.value)}
            />
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-slate-700 sm:col-span-2">
            <input
              type="checkbox"
              checked={openDrawer}
              onChange={(event) => setOpenDrawer(event.target.checked)}
              className={checkboxClass}
            />
            创建后立即打开路由抽屉
          </label>
        </fieldset>

        {error && (
          <p
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700"
          >
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={submitting} onClick={onClose} className={closeClass}>
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || !rawModelId.trim()}
            className="rounded-md bg-indigo-600 px-3.5 py-1.5 font-medium text-white hover:bg-indigo-700 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50"
          >
            {submitting ? '正在创建…' : '确认创建模型'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

type DeleteResult = Awaited<ReturnType<typeof adminApi.deleteModel>>;

export function DeleteModelDialog({
  item,
  onClose,
  onDeleted,
}: {
  item: AdminModelItem;
  onClose: () => void;
  onDeleted: (result: DeleteResult) => void;
}) {
  const [ignoreFutureOnDelete, setIgnoreFutureOnDelete] = useState(
    item.originSource !== 'admin-manual',
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogProps = useCatalogDialog(
    'model-delete-title',
    onClose,
    submitting,
    'max-w-md space-y-4',
  );

  async function confirmDelete() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    let result;
    try {
      result = await adminApi.deleteModel(
        item.rawModelId,
        ignoreFutureOnDelete,
        `Web 后台删除模型 ${item.rawModelId}`,
      );
    } catch (err) {
      setError(catalogErrorMessage(err, '删除模型失败'));
      return;
    } finally {
      setSubmitting(false);
    }
    onDeleted(result);
  }

  return (
    <dialog {...dialogProps}>
      <h2 id="model-delete-title" className="text-base font-semibold text-slate-900">
        确认删除模型
      </h2>
      <p title={item.rawModelId} className="truncate font-mono font-semibold text-slate-900">
        {item.rawModelId}
      </p>
      <p className="leading-relaxed text-slate-600">
        删除模型也会删除其关联路由，历史版本会保留。删除后，用户将无法看见或调用此模型。
      </p>
      <label className="flex cursor-pointer items-start gap-2 text-slate-700">
        <input
          type="checkbox"
          checked={ignoreFutureOnDelete}
          disabled={submitting}
          onChange={(event) => setIgnoreFutureOnDelete(event.target.checked)}
          className={checkboxClass}
        />
        今后在 OneLink 候选中默认忽略此模型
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
          type="button"
          disabled={submitting}
          onClick={() => void confirmDelete()}
          className="rounded-md bg-rose-700 px-3.5 py-1.5 font-medium text-white hover:bg-rose-800 focus-visible:outline-rose-500 enabled:cursor-pointer disabled:opacity-50"
        >
          {submitting ? '正在删除…' : '确认删除'}
        </button>
      </div>
    </dialog>
  );
}
