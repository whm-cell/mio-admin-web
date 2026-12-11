import { Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { adminApi, ApiClientError } from '../api';
import type { AdminAnnouncement, AdminAnnouncementsListResponse } from '../types';
import { AnnouncementFormModal } from './AnnouncementFormModal';

type ListState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: AdminAnnouncementsListResponse };
type Action = 'publish' | 'unpublish' | 'delete';
type OperationState =
  { kind: 'idle' } | { kind: 'failed'; action: Action; source: AdminAnnouncement; message: string };

type Modal =
  | { kind: 'form'; source: AdminAnnouncement | null }
  | { kind: 'delete'; source: AdminAnnouncement }
  | null;

function time(value: string | null, fallback: string) {
  return value ? new Date(value).toLocaleString() : fallback;
}

interface DeleteDialogProps {
  source: AdminAnnouncement;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

function AnnouncementDeleteDialog({ source, busy, error, onCancel, onConfirm }: DeleteDialogProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="announcement-delete-title"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl text-xs"
      >
        <h2 id="announcement-delete-title" className="font-semibold text-slate-900">
          删除通知
        </h2>
        <p className="mt-3 text-slate-600">确定删除「{source.title}」？此操作不可恢复。</p>
        {error && (
          <p role="alert" className="mt-3 text-rose-600">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="rounded-lg bg-rose-600 px-3 py-2 text-white disabled:opacity-50"
          >
            {busy ? '删除中…' : error ? '重试' : '确认删除'}
          </button>
        </div>
      </section>
    </div>
  );
}

interface AnnouncementsTableProps {
  data: AdminAnnouncementsListResponse;
  busy: boolean;
  onOperate: (action: 'publish' | 'unpublish', source: AdminAnnouncement) => void;
  onEdit: (source: AdminAnnouncement) => void;
  onDelete: (source: AdminAnnouncement) => void;
  changePage: (page: number) => void;
}

function AnnouncementsTable({
  data,
  busy,
  onOperate,
  onEdit,
  onDelete,
  changePage,
}: AnnouncementsTableProps) {
  return (
    <>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs text-slate-700">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              {['标题', '状态', '弹窗', '生效时间', '发布时间', '操作'].map((label) => (
                <th key={label} className="px-4 py-3 font-medium">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.items.map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-3">
                  <span className="block max-w-64 truncate" title={item.title}>
                    {item.title}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-md px-2 py-1 ${item.status === 'published' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}
                  >
                    {item.status === 'published' ? '已发布' : '草稿'}
                  </span>
                  {!item.enabled && <span className="ml-2 text-slate-400">已停用</span>}
                </td>
                <td className="px-4 py-3">{item.popup ? '是' : '否'}</td>
                <td className="px-4 py-3">{time(item.effectiveAt, '立即生效')}</td>
                <td className="px-4 py-3">{time(item.publishedAt, '—')}</td>
                <td className="px-4 py-3">
                  <div className="flex gap-3 whitespace-nowrap">
                    <button
                      type="button"
                      disabled={busy}
                      className="text-indigo-600 disabled:opacity-50"
                      onClick={() => {
                        onOperate(item.status === 'draft' ? 'publish' : 'unpublish', item);
                      }}
                    >
                      {item.status === 'draft' ? '发布' : '撤回'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className="text-slate-600 disabled:opacity-50"
                      onClick={() => {
                        onEdit(item);
                      }}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className="text-rose-600 disabled:opacity-50"
                      onClick={() => {
                        onDelete(item);
                      }}
                    >
                      删除
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {data.items.length === 0 && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-400">
                  暂无系统通知
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-end gap-4 text-xs text-slate-600">
        <button
          type="button"
          disabled={busy || data.page <= 1}
          onClick={() => changePage(data.page - 1)}
          className="disabled:opacity-40"
        >
          上一页
        </button>
        <span>第 {data.page} 页</span>
        <button
          type="button"
          disabled={busy || !data.hasMore}
          onClick={() => changePage(data.page + 1)}
          className="disabled:opacity-40"
        >
          下一页
        </button>
      </div>
    </>
  );
}

export function AnnouncementsPage({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [state, setState] = useState<ListState>({ kind: 'loading' });
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [modal, setModal] = useState<Modal>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [operation, setOperation] = useState<OperationState>({ kind: 'idle' });
  const expired = useRef(onSessionExpired);
  useEffect(() => {
    expired.current = onSessionExpired;
  }, [onSessionExpired]);
  useEffect(() => {
    let active = true;
    adminApi
      .listAnnouncements(page)
      .then((data) => {
        if (active) setState({ kind: 'ready', data });
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) expired.current();
        setState({
          kind: 'error',
          message: err instanceof Error ? err.message : '加载系统通知失败，请重试',
        });
      });
    return () => {
      active = false;
    };
  }, [page, revision]);

  const reload = useCallback(() => {
    setState({ kind: 'loading' });
    setRevision((value) => value + 1);
  }, []);

  async function operate(action: Action, source: AdminAnnouncement) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setOperation({ kind: 'idle' });
    try {
      if (action === 'delete') {
        await adminApi.deleteAnnouncement(source.id);
        setState((current) =>
          current.kind === 'ready'
            ? {
                kind: 'ready',
                data: {
                  ...current.data,
                  items: current.data.items.filter((item) => item.id !== source.id),
                },
              }
            : current,
        );
        setModal(null);
      } else {
        const { announcement } = await (action === 'publish'
          ? adminApi.publishAnnouncement(source.id)
          : adminApi.unpublishAnnouncement(source.id));
        setState((current) =>
          current.kind === 'ready'
            ? {
                kind: 'ready',
                data: {
                  ...current.data,
                  items: current.data.items.map((item) =>
                    item.id === source.id ? announcement : item,
                  ),
                },
              }
            : current,
        );
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) onSessionExpired();
      setOperation({
        kind: 'failed',
        action,
        source,
        message: err instanceof Error ? err.message : '操作系统通知失败，请重试',
      });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function changePage(next: number) {
    setState({ kind: 'loading' });
    setOperation({ kind: 'idle' });
    setPage(next);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs text-slate-500">
          管理纯文本系统通知；新建后保存为草稿，发布后对用户生效。
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setOperation({ kind: 'idle' });
            setModal({ kind: 'form', source: null });
          }}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          新建通知
        </button>
      </div>
      {operation.kind === 'failed' && operation.action !== 'delete' && (
        <div role="alert" className="text-xs text-rose-600">
          <p>{operation.message}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void operate(operation.action, operation.source)}
            className="mt-2 disabled:opacity-50"
          >
            重试
          </button>
        </div>
      )}
      {state.kind === 'loading' && (
        <p role="status" className="text-xs text-slate-500">
          正在加载系统通知…
        </p>
      )}
      {state.kind === 'error' && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700"
        >
          <p>{state.message}</p>
          <button type="button" onClick={reload} className="mt-3 inline-flex items-center gap-2">
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </button>
        </div>
      )}
      {state.kind === 'ready' && (
        <AnnouncementsTable
          data={state.data}
          busy={busy}
          onOperate={(action, source) => void operate(action, source)}
          onEdit={(source) => {
            setOperation({ kind: 'idle' });
            setModal({ kind: 'form', source });
          }}
          onDelete={(source) => {
            setOperation({ kind: 'idle' });
            setModal({ kind: 'delete', source });
          }}
          changePage={changePage}
        />
      )}
      {modal?.kind === 'form' && (
        <AnnouncementFormModal
          source={modal.source}
          onClose={() => setModal(null)}
          onSessionExpired={onSessionExpired}
          onSaved={() => {
            setModal(null);
            reload();
          }}
        />
      )}
      {modal?.kind === 'delete' && (
        <AnnouncementDeleteDialog
          source={modal.source}
          busy={busy}
          error={
            operation.kind === 'failed' && operation.action === 'delete' ? operation.message : null
          }
          onCancel={() => {
            setModal(null);
            setOperation({ kind: 'idle' });
          }}
          onConfirm={() => {
            void operate('delete', modal.source);
          }}
        />
      )}
    </div>
  );
}
