import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, SyntheticEvent } from 'react';
import { adminApi } from '../api';
import type { AdminModelItem, Category } from '../types';
import { MODEL_CATEGORY_LABELS } from './PlatformDefaultsCard';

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
  onClose: () => void;
  onCreated: (rawModelId: string, openDrawer: boolean) => void;
}

const inputClass =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500';
const closeClass =
  'cursor-pointer rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-100 focus-visible:outline-indigo-500 disabled:opacity-50';

export function CreateModelModal({ categories, onClose, onCreated }: CreateModelModalProps) {
  const [rawModelId, setRawModelId] = useState('');
  const [displayLabel, setDisplayLabel] = useState('');
  const [vendorLabel, setVendorLabel] = useState('');
  const [category, setCategory] = useState<Category | ''>('image');
  const [description, setDescription] = useState('');
  const [callNotes, setCallNotes] = useState('');
  const [openDrawer, setOpenDrawer] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogProps = useCatalogDialog('model-create-title', onClose, submitting, 'max-w-xl');

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting || !rawModelId.trim()) return;
    const attributes = {
      rawModelId: rawModelId.trim(),
      displayLabel: displayLabel.trim() || null,
      vendorLabel: vendorLabel.trim() || null,
      category: category || null,
      description: description.trim() || null,
    };
    const notes = callNotes.trim() || null;
    setSubmitting(true);
    setError(null);
    try {
      await adminApi.createModel({ ...attributes, callNotes: notes });
    } catch (err) {
      setError(catalogErrorMessage(err, '新建模型失败'));
      return;
    } finally {
      setSubmitting(false);
    }

    onCreated(attributes.rawModelId, openDrawer);
  }

  return (
    <dialog {...dialogProps}>
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="model-create-title" className="text-base font-semibold text-slate-900">
              新建模型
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
          <label className="space-y-1">
            <span className="font-medium text-slate-700">模型 ID</span>
            <input
              className={inputClass}
              value={rawModelId}
              onChange={(event) => setRawModelId(event.target.value)}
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
              className={inputClass}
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

const checkboxClass = 'size-4 accent-indigo-600 focus-visible:outline-indigo-500';
const buttonClass =
  'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-50 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-50';

export function DeleteModelDialog({
  item,
  onClose,
  onDeleted,
}: {
  item: AdminModelItem;
  onClose: () => void;
  onDeleted: (result: DeleteResult) => void;
}) {
  const [ignoreFutureOnDelete, setIgnoreFutureOnDelete] = useState(true);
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
