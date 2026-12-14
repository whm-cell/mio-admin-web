import { Copy, RefreshCw, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { adminApi, ApiClientError, CODE_LABELS } from '../api';
import type { AdminUserDetail, AdminUserItem, AdminUsersListResponse } from '../types';
import { useCatalogDialog } from './CreateModelModal';
import { CatalogMenu } from './PlatformDefaultsCard';
import { trialFields, UserTrialModal } from './UserTrialModal';

type Status = AdminUserItem['status'];
type Query = { q: string; status: Status | undefined; page: number };
type ListState =
  | { kind: 'loading'; data: AdminUsersListResponse | null }
  | { kind: 'ready'; data: AdminUsersListResponse }
  | { kind: 'error'; data: AdminUsersListResponse | null; message: string };

type Edit =
  | { kind: 'rename'; userId: string; name: string }
  | { kind: 'disable'; userId: string; name: string; phoneNumber: string | null };
type Modal = Edit | { kind: 'detail'; userId: string } | { kind: 'trial'; userId: string } | null;
type Action = Edit | { kind: 'enable'; userId: string };
type Feedback = { kind: 'notice' | 'error'; message: string };
type Operation = Feedback | { kind: 'saving' } | null;

const statuses = { active: '正常', disabled: '已禁用', deleted: '已注销' };
const methods = { phone: '手机', email: '邮箱', wechat: '微信', onelink: '万联' };
const dateTime = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short' });

function loginMethods(values: AdminUserItem['loginMethods']) {
  return values.map((value) => methods[value]).join(' · ') || '—';
}

function userError(error: unknown) {
  const fallback = '请求失败，请稍后重试';
  if (!(error instanceof ApiClientError)) return fallback;
  if (error.code === 'QUERY_INVALID') return '请检查搜索关键词、账号状态或页码';
  if (error.code === 'BODY_INVALID') return '提交的用户信息有误，请检查后重试';
  if (error.code === 'ORIGIN_REQUIRED' || error.code === 'ORIGIN_DENIED') {
    return '当前访问地址不允许修改用户，请从管理后台重新进入';
  }
  return CODE_LABELS[error.code] ?? fallback;
}

const iconButton =
  'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-50';

function UserToolbar({
  query,
  onQuery,
  total,
  loading,
  locked,
}: {
  query: Query;
  onQuery: (next: Query) => void;
  total: number | undefined;
  loading: boolean;
  locked: boolean;
}) {
  const [draft, setDraft] = useState(query.q);
  const [composing, setComposing] = useState(false);
  const keyword = draft.trim();
  const tooLong = Array.from(keyword).length > 100;

  useEffect(() => {
    if (locked || composing || tooLong || keyword === query.q) return;
    const timer = setTimeout(() => onQuery({ ...query, q: keyword, page: 1 }), 300);
    return () => clearTimeout(timer);
  }, [keyword, query, onQuery, locked, composing, tooLong]);

  return (
    <form
      role="search"
      className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!locked && !composing && !tooLong) onQuery({ ...query, q: keyword, page: 1 });
      }}
    >
      <div className="relative min-w-0 flex-1 max-w-sm">
        <label htmlFor="users-search" className="sr-only">
          搜索用户
        </label>
        <Search aria-hidden="true" className="absolute left-2.5 top-2 size-4 text-slate-400" />
        <input
          id="users-search"
          value={draft}
          disabled={locked}
          aria-invalid={tooLong}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="搜昵称 / 手机号 / 展示 ID / 邮箱"
          className="h-8 w-full rounded-lg border border-slate-200 px-8 outline-none focus:border-indigo-500 aria-invalid:border-rose-500"
        />
        {draft && (
          <button
            type="button"
            aria-label="清空搜索"
            disabled={locked}
            className={iconButton + ' absolute top-0 right-0'}
            onClick={() => {
              setDraft('');
              onQuery({ ...query, q: '', page: 1 });
            }}
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        )}
        {tooLong && (
          <p role="alert" className="absolute z-10 mt-1 rounded-md bg-rose-50 p-2 text-rose-700">
            关键词不能超过 100 个字符
          </p>
        )}
      </div>
      <label htmlFor="users-status" className="sr-only">
        账号状态
      </label>
      <select
        id="users-status"
        value={query.status ?? ''}
        disabled={locked || tooLong}
        onChange={(event) =>
          onQuery({
            q: keyword,
            status: (event.target.value || undefined) as Status | undefined,
            page: 1,
          })
        }
        className="h-8 rounded-lg border border-slate-200 bg-white px-2 outline-none focus:border-indigo-500"
      >
        <option value="">全部</option>
        {Object.entries(statuses).map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
      <span className="ml-auto whitespace-nowrap tabular-nums text-slate-500">
        {total !== undefined && `共 ${total} 人`}
      </span>
      <button
        type="button"
        aria-label="刷新人员列表"
        title="刷新"
        className={iconButton}
        onClick={() => onQuery({ ...query })}
        disabled={loading || locked}
      >
        <RefreshCw
          aria-hidden="true"
          className={`size-4 ${loading ? 'motion-safe:animate-spin' : ''}`}
        />
      </button>
    </form>
  );
}

type RowFields = Pick<
  AdminUserItem,
  'name' | 'displayId' | 'phoneNumber' | 'email' | 'loginMethods' | 'status' | 'createdAt'
>;
type RowAction = Action['kind'] | 'detail' | 'trial' | 'audits' | 'copy';

function UserRow({
  name,
  displayId,
  phoneNumber,
  email,
  loginMethods: logins,
  status,
  createdAt,
  busy,
  onAction,
}: RowFields & { busy: boolean; onAction: (action: RowAction) => void }) {
  const contact = phoneNumber
    ? phoneNumber.replace(/^\+86/, '')
    : (email ?? (logins.includes('wechat') ? '微信登录' : '—'));
  const deleted = status === 'deleted';
  const reason = deleted ? '账号已注销，不可修改或恢复' : undefined;
  return (
    <tr className="hover:bg-slate-50/70">
      <td className="min-w-0 px-3 py-2.5">
        <div title={name} className="truncate font-medium text-slate-900">
          {name}
        </div>
        {displayId !== null && (
          <div title={displayId} className="truncate font-mono text-[11px] text-slate-500">
            {displayId}
          </div>
        )}
      </td>
      <td className="min-w-0 px-3 py-2.5 tabular-nums">
        <div title={phoneNumber ?? email ?? undefined} className="truncate">
          {contact}
        </div>
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap">{loginMethods(logins)}</td>
      <td className="px-3 py-2.5 whitespace-nowrap">
        {status === 'active' ? (
          <span className="text-slate-500">正常</span>
        ) : (
          <span
            className={`rounded-md px-2 py-1 ${deleted ? 'bg-slate-100 text-slate-500' : 'bg-amber-100 text-amber-800'}`}
          >
            {statuses[status]}
          </span>
        )}
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
        {dateTime.format(new Date(createdAt))}
      </td>
      <td className="px-3 py-2.5">
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            title={reason}
            disabled={busy || deleted}
            className="cursor-pointer whitespace-nowrap text-indigo-600 hover:underline disabled:cursor-default disabled:text-slate-400 disabled:no-underline"
            onClick={() => onAction('rename')}
          >
            改名
          </button>
          <div
            title={reason}
            className="inline-flex [&_[role=menuitem]:last-child]:mt-1 [&_[role=menuitem]:last-child]:border-t [&_[role=menuitem]:last-child]:border-slate-200"
          >
            <CatalogMenu
              label={`${name} 的更多操作`}
              items={[
                { label: '查看详情', disabled: busy, onSelect: () => onAction('detail') },
                { label: '新用户试用', disabled: busy, onSelect: () => onAction('trial') },
                { label: '查看操作审计', disabled: busy, onSelect: () => onAction('audits') },
                { label: '复制用户 ID', disabled: busy, onSelect: () => onAction('copy') },
                status === 'active'
                  ? {
                      label: '禁用账号',
                      danger: true,
                      disabled: busy,
                      onSelect: () => onAction('disable'),
                    }
                  : {
                      label: '启用账号',
                      disabled: busy || deleted,
                      onSelect: () => onAction('enable'),
                    },
              ]}
            />
          </div>
        </div>
      </td>
    </tr>
  );
}

function UserEditDialog({
  target,
  saving,
  error,
  onClose,
  onSubmit,
}: {
  target: Edit;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (action: Edit) => void;
}) {
  const [draft, setDraft] = useState(target.name);
  const name = draft.trim();
  const disabling = target.kind === 'disable';
  const dialog = useCatalogDialog('user-edit-title', onClose, saving, 'max-w-md');
  const validation = disabling
    ? null
    : !name || Array.from(name).length > 50
      ? '昵称须为 1–50 个字符'
      : Array.from(draft).some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)
        ? '昵称不能包含控制字符'
        : null;

  return (
    <dialog {...dialog}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!saving && !validation) onSubmit(disabling ? target : { ...target, name });
        }}
      >
        <h2 id="user-edit-title" className="text-sm font-semibold text-slate-900">
          {disabling ? '禁用账号' : '改名'}
        </h2>
        {disabling ? (
          <>
            <div className="mt-4 flex items-center gap-3">
              <span className="truncate font-medium" title={target.name}>
                {target.name}
              </span>
              <span className="tabular-nums text-slate-500">
                {target.phoneNumber ?? '无手机号'}
              </span>
            </div>
            <p className="mt-3 leading-5 text-slate-600">
              禁用后该用户将立即强制退出所有在线会话，且无法重新登录；历史数据会保留。
            </p>
          </>
        ) : (
          <>
            <label htmlFor="user-name" className="mt-4 block text-slate-600">
              昵称
            </label>
            <input
              id="user-name"
              autoFocus
              value={draft}
              disabled={saving}
              aria-invalid={Boolean(validation)}
              aria-describedby={validation || error ? 'user-edit-error' : undefined}
              onChange={(event) => setDraft(event.target.value)}
              className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
            />
          </>
        )}
        {(validation || error) && (
          <p id="user-edit-error" role="alert" className="mt-2 text-rose-700">
            {validation || error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50 disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving || Boolean(validation)}
            className={`cursor-pointer rounded-lg px-3 py-2 text-white disabled:cursor-default disabled:opacity-50 ${
              disabling ? 'bg-rose-600 hover:bg-rose-700' : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {saving ? '提交中…' : disabling ? '确认禁用' : '保存'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

type DetailState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; user: AdminUserDetail };

function UserDetailDrawer({
  userId,
  onClose,
  onSessionExpired,
  onCopy,
  feedback,
}: {
  userId: string;
  onClose: () => void;
  onSessionExpired: () => void;
  onCopy: () => void;
  feedback: Feedback | null;
}) {
  const dialog = useCatalogDialog('user-detail-title', onClose, false, '');
  const [detail, setDetail] = useState<DetailState>({ kind: 'loading' });
  const expired = useRef(onSessionExpired);
  useEffect(() => {
    expired.current = onSessionExpired;
  }, [onSessionExpired]);

  useEffect(() => {
    let current = true;
    adminApi
      .getUser(userId)
      .then(({ user }) => {
        if (current) setDetail({ kind: 'ready', user });
      })
      .catch((error) => {
        if (!current) return;
        if (error instanceof ApiClientError && error.status === 401) expired.current();
        else setDetail({ kind: 'error', message: userError(error) });
      });
    return () => {
      current = false;
    };
  }, [userId]);

  const user = detail.kind === 'ready' ? detail.user : null;
  return (
    <dialog
      {...dialog}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-md overflow-y-auto bg-white text-xs text-slate-700 shadow-xl backdrop:bg-slate-900/40 motion-safe:transition-transform motion-safe:duration-200 starting:translate-x-full"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
        <h2 id="user-detail-title" className="text-sm font-semibold text-slate-900">
          用户详情
        </h2>
        <button type="button" aria-label="关闭详情" onClick={onClose} className={iconButton}>
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      {detail.kind === 'loading' && (
        <p role="status" className="p-5 text-slate-500">
          正在加载详情…
        </p>
      )}
      {detail.kind === 'error' && (
        <p role="alert" className="p-5 text-rose-700">
          {detail.message}
        </p>
      )}
      {user && (
        <dl className="divide-y divide-slate-100 px-5 tabular-nums">
          <div className="flex items-center gap-4 py-2">
            <dt className="w-24 shrink-0 text-slate-500">用户 ID</dt>
            <dd className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span className="break-all font-mono">{user.userId}</span>
                <button
                  type="button"
                  aria-label="复制用户 ID"
                  title="复制用户 ID"
                  className={iconButton}
                  onClick={onCopy}
                >
                  <Copy aria-hidden="true" className="size-4" />
                </button>
              </div>
              {feedback && (
                <span role={feedback.kind === 'error' ? 'alert' : 'status'}>
                  {feedback.message}
                </span>
              )}
            </dd>
          </div>
          {[
            ['昵称', user.name],
            ['展示 ID', user.displayId],
            ['手机号', user.phoneNumber],
            ['邮箱', user.email],
            ['微信昵称', user.wechatNickname],
            ['登录方式', loginMethods(user.loginMethods)],
            ['状态', statuses[user.status]],
            ...trialFields(user.trial),
            ...(user.disabledAt ? [['禁用时间', dateTime.format(new Date(user.disabledAt))]] : []),
            ...(user.deletedAt ? [['注销时间', dateTime.format(new Date(user.deletedAt))]] : []),
            ['活跃会话数', String(user.activeSessionCount)],
            ['最近会话时间', user.lastSessionAt && dateTime.format(new Date(user.lastSessionAt))],
            ['注册时间', dateTime.format(new Date(user.createdAt))],
            ['更新时间', dateTime.format(new Date(user.updatedAt))],
          ].map(([label, value]) => (
            <div key={label} className="flex items-center gap-4 py-3">
              <dt className="w-24 shrink-0 text-slate-500">{label}</dt>
              <dd className="min-w-0 truncate" title={value ?? undefined}>
                {value ?? '—'}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </dialog>
  );
}

interface UsersPageProps {
  onOpenRevisions: (userId: string, tab: 'audits') => void;
  onSessionExpired: () => void;
}

export function UsersPage({ onOpenRevisions, onSessionExpired }: UsersPageProps) {
  const [query, setQuery] = useState<Query>({ q: '', status: undefined, page: 1 });
  const [list, setList] = useState<ListState>({ kind: 'loading', data: null });
  const [modal, setModal] = useState<Modal>(null);
  const [operation, setOperation] = useState<Operation>(null);
  const pending = useRef(false);
  const expired = useRef(onSessionExpired);
  useEffect(() => {
    expired.current = onSessionExpired;
  }, [onSessionExpired]);

  useEffect(() => {
    let current = true;
    setList(({ data }) => ({ kind: 'loading', data }));
    adminApi
      .listUsers(query)
      .then((data) => {
        if (current) setList({ kind: 'ready', data });
      })
      .catch((error) => {
        if (!current) return;
        if (error instanceof ApiClientError && error.status === 401) expired.current();
        else setList(({ data }) => ({ kind: 'error', data, message: userError(error) }));
      });
    return () => {
      current = false;
    };
  }, [query]);

  useEffect(() => {
    if (operation?.kind !== 'notice') return;
    const timer = setTimeout(() => setOperation(null), 3500);
    return () => clearTimeout(timer);
  }, [operation]);

  function closeModal() {
    setModal(null);
    setOperation(null);
  }

  async function copyId(userId: string) {
    try {
      await navigator.clipboard.writeText(userId);
      setOperation({ kind: 'notice', message: '已复制用户 ID' });
    } catch {
      setOperation({ kind: 'error', message: '复制失败，请检查剪贴板权限' });
    }
  }

  async function submit(action: Action) {
    if (pending.current) return;
    pending.current = true;
    setOperation({ kind: 'saving' });
    try {
      const result =
        action.kind === 'rename'
          ? await adminApi.renameUser(action.userId, action.name)
          : action.kind === 'disable'
            ? await adminApi.disableUser(action.userId)
            : await adminApi.enableUser(action.userId);
      const { user } = result;
      setList((previous) => {
        if (!previous.data) return previous;
        const items = previous.data.items.map((item) =>
          item.userId === user.userId ? user : item,
        );
        return { ...previous, data: { ...previous.data, items } };
      });
      setModal(null);
      setOperation(
        action.kind === 'disable' && 'revokedSessions' in result
          ? { kind: 'notice', message: `已禁用，共下线 ${result.revokedSessions} 个会话` }
          : null,
      );
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) expired.current();
      else setOperation({ kind: 'error', message: userError(error) });
    } finally {
      pending.current = false;
    }
  }

  function handleAction(
    action: RowAction,
    { userId, name, phoneNumber }: Pick<AdminUserItem, 'userId' | 'name' | 'phoneNumber'>,
  ) {
    setOperation(null);
    switch (action) {
      case 'detail':
      case 'trial':
        return setModal({ kind: action, userId });
      case 'audits':
        return onOpenRevisions(userId, 'audits');
      case 'copy':
        return void copyId(userId);
      case 'rename':
        return setModal({ kind: action, userId, name });
      case 'disable':
        return setModal({ kind: action, userId, name, phoneNumber });
      case 'enable':
        return void submit({ kind: action, userId });
    }
  }

  const { data } = list;
  const loading = list.kind === 'loading';
  const saving = operation?.kind === 'saving';
  const feedback = saving ? null : operation;
  const dialogProps = { onClose: closeModal, onSessionExpired };
  const pageButton =
    'cursor-pointer rounded-md px-2 py-1.5 enabled:hover:bg-slate-100 disabled:cursor-default disabled:text-slate-400';
  return (
    <section
      aria-label="人员管理"
      className="rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
    >
      <UserToolbar
        query={query}
        onQuery={setQuery}
        total={data?.total}
        loading={loading}
        locked={saving || modal !== null}
      />
      {!modal && feedback && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`fixed top-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg border bg-white pl-3 tabular-nums ${
            feedback.kind === 'error'
              ? 'border-rose-200 text-rose-700'
              : 'border-slate-200 text-slate-700'
          }`}
        >
          {feedback.message}
          <button
            type="button"
            aria-label="关闭提示"
            className={iconButton}
            onClick={() => setOperation(null)}
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}
      {list.kind === 'error' && !feedback && (
        <div
          role="alert"
          className={`flex items-center gap-3 border-rose-100 bg-rose-50 px-3 py-2 text-rose-700 ${
            data ? 'fixed top-4 left-1/2 z-40 -translate-x-1/2 rounded-lg border' : 'border-b'
          }`}
        >
          {list.message}
          {data && '，仍显示上次结果'}
          <button
            type="button"
            disabled={saving}
            className="cursor-pointer underline"
            onClick={() => setQuery({ ...query })}
          >
            重试
          </button>
        </div>
      )}
      <div className="overflow-x-auto" aria-busy={loading}>
        <table className="w-full min-w-[780px] table-fixed text-left">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
            <tr className="[&>th]:px-3 [&>th]:py-2.5 [&>th]:font-medium">
              <th scope="col">用户</th>
              <th scope="col">手机号 / 邮箱</th>
              <th scope="col" className="w-44">
                登录方式
              </th>
              <th scope="col" className="w-20">
                状态
              </th>
              <th scope="col" className="w-36">
                注册时间
              </th>
              <th scope="col" className="w-28 text-right">
                操作
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data?.items.map((user) => {
              const { userId, ...row } = user;
              return (
                <UserRow
                  key={userId}
                  {...row}
                  busy={loading || saving}
                  onAction={(action) => handleAction(action, user)}
                />
              );
            })}
            {!data?.items.length && list.kind !== 'error' && (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-500">
                  {loading ? '正在加载人员列表…' : '暂无匹配用户'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {data && (
        <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-3 py-2">
          <button
            type="button"
            className={pageButton}
            disabled={loading || saving || data.page === 1}
            onClick={() => setQuery({ ...query, page: data.page - 1 })}
          >
            上一页
          </button>
          <span className="tabular-nums">第 {data.page} 页</span>
          <button
            type="button"
            className={pageButton}
            disabled={loading || saving || !data.hasMore}
            onClick={() => setQuery({ ...query, page: data.page + 1 })}
          >
            下一页
          </button>
        </div>
      )}
      {modal &&
        (modal.kind === 'detail' ? (
          <UserDetailDrawer
            {...dialogProps}
            userId={modal.userId}
            onCopy={() => void copyId(modal.userId)}
            feedback={feedback}
          />
        ) : modal.kind === 'trial' ? (
          <UserTrialModal key={modal.userId} userId={modal.userId} {...dialogProps} />
        ) : (
          <UserEditDialog
            target={modal}
            onClose={closeModal}
            onSubmit={submit}
            saving={saving}
            error={feedback?.kind === 'error' ? feedback.message : null}
          />
        ))}
    </section>
  );
}
