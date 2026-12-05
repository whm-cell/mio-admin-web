import { useMemo, useState } from 'react';
import { adminApi } from '../api';
import type { AdminModelItem } from '../types';
import { catalogErrorMessage, useCatalogDialog } from './CreateModelModal';

interface BatchRoutesJsonModalProps {
  fullItems: AdminModelItem[] | null;
  fullCatalogPending: boolean;
  fullCatalogError: string | null;
  onClose: () => void;
  onPublished: (message: string) => void;
}

function routesFromJson(text: string): unknown[] {
  const parsed: unknown = JSON.parse(text);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object' && 'routes' in parsed && Array.isArray(parsed.routes)) {
    return parsed.routes;
  }
  return [parsed];
}

export function BatchRoutesJsonModal({
  fullItems,
  fullCatalogPending,
  fullCatalogError,
  onClose,
  onPublished,
}: BatchRoutesJsonModalProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [summary, setSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogProps = useCatalogDialog(
    'batch-routes-title',
    onClose,
    submitting,
    'max-w-3xl space-y-4',
  );
  const exportItems = fullCatalogPending || fullCatalogError !== null ? null : fullItems;
  const exportError = fullCatalogPending ? null : fullCatalogError;
  const exportedRoutesJson = useMemo(() => {
    if (exportItems === null) return '';
    const routes = exportItems.flatMap((item) =>
      [
        item.chatRoute,
        item.imageRoute,
        item.videoRoute,
        ...item.audioRoutes.map(({ route }) => route),
      ].filter((route) => route !== null),
    );
    return JSON.stringify(routes, null, 2);
  }, [exportItems]);
  const json = draft ?? exportedRoutesJson;

  async function handlePublish() {
    if (submitting || !json.trim()) return;
    setSubmitting(true);
    setError(null);
    let result;
    try {
      result = await adminApi.publishBatchRoutes(
        routesFromJson(json),
        summary.trim() || 'Web 后台批量导入路由',
      );
    } catch (err) {
      setError(catalogErrorMessage(err, '批量导入失败，请核对 JSON 格式与路由字段'));
      return;
    } finally {
      setSubmitting(false);
    }
    onPublished(
      `批量发布完成：新增 ${result.inserted} 条，更新 ${result.updated} 条，未变化 ${result.unchanged} 条`,
    );
  }

  return (
    <dialog {...dialogProps}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="batch-routes-title" className="text-base font-semibold text-slate-900">
          批量导入/导出路由 JSON
        </h2>
        <button
          type="button"
          disabled={submitting}
          onClick={onClose}
          className="rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-100 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50"
        >
          关闭
        </button>
      </div>
      {exportItems === null ? (
        <p role={exportError === null ? 'status' : 'alert'} className="text-amber-800">
          {exportError === null
            ? '正在加载完整目录，暂无法导出。仍可粘贴待导入的路由。'
            : `完整目录加载失败${exportError.trim() ? `（${exportError}）` : ''}，暂无法导出。请刷新目录后重试。`}
        </p>
      ) : (
        <p className="text-slate-600">
          可复制目录中的全部路由用于备份，或粘贴路由 JSON 后校验并发布。单批最多 500 条。
        </p>
      )}
      <textarea
        aria-label="批量模型路由 JSON"
        rows={14}
        value={json}
        onChange={(event) => setDraft(event.target.value)}
        readOnly={submitting}
        className="w-full rounded-md border border-slate-300 bg-slate-50 p-3 font-mono text-slate-800 outline-none focus:border-indigo-500"
      />
      <label className="block space-y-1">
        <span className="font-medium text-slate-700">批量变更说明（选填）</span>
        <input
          type="text"
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
          disabled={submitting}
          className="w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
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
        <button
          type="button"
          disabled={submitting}
          onClick={onClose}
          className="rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-100 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50"
        >
          取消
        </button>
        <button
          type="button"
          disabled={submitting || !json.trim()}
          onClick={() => void handlePublish()}
          className="rounded-md bg-indigo-600 px-3.5 py-1.5 font-medium text-white hover:bg-indigo-700 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50"
        >
          {submitting ? '校验并导入中…' : '校验并批量发布'}
        </button>
      </div>
    </dialog>
  );
}
