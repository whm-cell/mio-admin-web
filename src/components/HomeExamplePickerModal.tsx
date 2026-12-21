import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { adminApi, ApiClientError } from '../api';
import type {
  AdminUserItem,
  AdminUsersListResponse,
  HomeExampleCandidates,
  HomeExampleInput,
  HomeExampleSlot,
} from '../types';
import { catalogErrorMessage, useCatalogDialog } from './CreateModelModal';

type UserQuery = { q: string; page: number };
type ProjectQuery = { q: string; user: AdminUserItem; back: UserQuery; cursors: string[] };
type Query = UserQuery | ProjectQuery;
type Result =
  | { users: AdminUsersListResponse; query: UserQuery }
  | { projects: HomeExampleCandidates; query: ProjectQuery }
  | { error: string };

interface PickerProps {
  slot: HomeExampleSlot;
  label: string;
  saving: boolean;
  error?: string;
  onDismissError?: () => void;
  onClose: () => void;
  onSessionExpired: () => void;
  onConfirm: (input: Omit<HomeExampleInput, 'expectedRevision'>) => void;
}

const button =
  'cursor-pointer rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50 disabled:cursor-default disabled:opacity-50';
const input =
  'min-w-0 rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-indigo-500 aria-invalid:border-rose-500';
const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' });

function ResultList({
  result,
  selected,
  saving,
  onQuery,
  onSelect,
}: {
  result: Exclude<Result, { error: string }>;
  selected?: string;
  saving: boolean;
  onQuery: (query: Query) => void;
  onSelect: (projectId: string) => void;
}) {
  let previous: Query | null;
  let next: Query | null;
  let rows: ReactElement[];
  if ('users' in result) {
    const { users, query } = result;
    previous = query.page > 1 ? { ...query, page: query.page - 1 } : null;
    next = users.hasMore ? { ...query, page: query.page + 1 } : null;
    rows = users.items.map((user) => {
      const deleted = user.status === 'deleted';
      const identity = user.displayId ?? user.phoneNumber ?? user.email;
      return (
        <button
          key={user.userId}
          type="button"
          aria-label={`选择 ${user.name}`}
          disabled={deleted}
          className="flex w-full cursor-pointer items-center gap-3 px-2 py-3 text-left hover:bg-slate-50 disabled:cursor-default disabled:opacity-50"
          onClick={() => onQuery({ user, back: query, cursors: [], q: '' })}
        >
          <span title={user.name} className="min-w-0 flex-1 truncate font-medium">
            {user.name}
          </span>
          {deleted ? (
            <span>已注销</span>
          ) : (
            identity && (
              <span title={identity} className="max-w-1/2 truncate text-slate-500">
                {identity}
              </span>
            )
          )}
        </button>
      );
    });
  } else {
    const { projects, query } = result;
    const { cursors } = query;
    previous = cursors.length ? { ...query, cursors: cursors.slice(0, -1) } : null;
    next =
      projects.nextCursor === null
        ? null
        : { ...query, cursors: [...cursors, projects.nextCursor] };
    rows = projects.items.map((project) => (
      <label
        key={project.projectId}
        className="flex cursor-pointer items-center gap-2 px-2 py-3 hover:bg-slate-50"
      >
        <input
          type="radio"
          name="home-example-project"
          className="shrink-0 accent-indigo-600"
          value={project.projectId}
          checked={selected === project.projectId}
          disabled={saving}
          onChange={() => onSelect(project.projectId)}
        />
        <span title={project.name} className="min-w-0 flex-1 truncate font-medium">
          {project.name}
        </span>
        {project.isCurrentSourceExample && (
          <span className="shrink-0 text-slate-500">当前示例</span>
        )}
        <time dateTime={project.updatedAt} className="shrink-0 text-slate-500 tabular-nums">
          {dateTime.format(new Date(project.updatedAt))}
        </time>
      </label>
    ));
  }
  return (
    <>
      <div className="max-h-[42dvh] divide-y divide-slate-100 overflow-y-auto">
        {rows.length ? (
          rows
        ) : (
          <p className="py-6 text-center text-slate-500">
            {'users' in result ? '暂无匹配用户' : '暂无匹配项目'}
          </p>
        )}
      </div>
      {(previous || next) && (
        <div className="mt-2 flex justify-end gap-2">
          <button
            type="button"
            className={button}
            disabled={!previous || saving}
            onClick={() => previous && onQuery(previous)}
          >
            上一页
          </button>
          <button
            type="button"
            className={button}
            disabled={!next || saving}
            onClick={() => next && onQuery(next)}
          >
            下一页
          </button>
        </div>
      )}
    </>
  );
}

export function HomeExamplePickerModal({
  slot,
  label,
  saving,
  error,
  onDismissError,
  onClose,
  onSessionExpired,
  onConfirm,
}: PickerProps) {
  const dialog = useCatalogDialog('home-example-picker-title', onClose, saving, 'max-w-lg');
  const [query, setQuery] = useState<Query>({ q: '', page: 1 });
  const [draft, setDraft] = useState('');
  const [composing, setComposing] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [selection, setSelection] = useState<{ projectId: string; title: string } | null>(null);

  const projects = 'user' in query;
  const keyword = draft.trim();
  const tooLong = Array.from(keyword).length > 100;
  const editing = composing || keyword !== query.q;
  const title = selection?.title.trim() ?? '';
  const titleTooLong = Array.from(title).length > 100;
  const searchLabel = projects ? '搜索项目' : '搜索用户';

  const changeQuery = useCallback(
    (next: Query) => {
      onDismissError?.();
      setResult(null);
      setSelection(null);
      setDraft(next.q);
      setQuery(next);
    },
    [onDismissError],
  );

  const search = useCallback(() => {
    if (saving || composing || tooLong) return;
    changeQuery('user' in query ? { ...query, q: keyword, cursors: [] } : { q: keyword, page: 1 });
  }, [changeQuery, composing, keyword, query, saving, tooLong]);

  useEffect(() => {
    if (composing || tooLong || query.q === keyword) return;
    const timer = setTimeout(search, 300);
    return () => clearTimeout(timer);
  }, [composing, keyword, query, search, tooLong]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        if ('user' in query) {
          const projects = await adminApi.listExampleCandidates(query.user.userId, {
            kind: slot,
            q: query.q,
            cursor: query.cursors.at(-1),
          });
          if (active) setResult({ projects, query });
        } else {
          const users = await adminApi.listUsers(query);
          if (active) setResult({ users, query });
        }
      } catch (cause) {
        if (!active) return;
        if (cause instanceof ApiClientError && cause.status === 401) return onSessionExpired();
        setResult({ error: catalogErrorMessage(cause, '加载失败，请重试') });
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [query, slot, onSessionExpired]);

  return (
    <dialog {...dialog}>
      <div className="flex items-center gap-3">
        <h2
          id="home-example-picker-title"
          className="shrink-0 text-sm font-semibold text-slate-900"
        >
          {label} · {projects ? '选择项目' : '选择用户'}
        </h2>
        {projects && (
          <>
            <span title={query.user.name} className="ml-auto truncate text-slate-500">
              {query.user.name}
            </span>
            <button
              type="button"
              disabled={saving}
              className="shrink-0 cursor-pointer text-indigo-600 hover:underline disabled:opacity-50"
              onClick={() => changeQuery(query.back)}
            >
              重新选人
            </button>
          </>
        )}
      </div>
      <form
        role="search"
        className="mt-4 mb-2 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          search();
        }}
      >
        <input
          key={searchLabel}
          autoFocus
          type="search"
          aria-label={searchLabel}
          aria-invalid={tooLong}
          placeholder={projects ? '搜索项目名称' : '搜昵称 / 手机号 / 展示 ID / 邮箱'}
          value={draft}
          disabled={saving}
          onChange={(event) => setDraft(event.target.value)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          className={input + ' flex-1'}
        />
        <button type="submit" className={button} disabled={saving || composing || tooLong}>
          搜索
        </button>
      </form>
      {tooLong ? (
        <p role="alert" className="text-rose-700">
          关键词不能超过 100 个字符
        </p>
      ) : editing || !result ? (
        <p role="status" className="py-6 text-center text-slate-500">
          正在加载…
        </p>
      ) : 'error' in result ? (
        <div role="alert" className="flex items-center gap-2 py-3 text-rose-700">
          <span className="truncate" title={result.error}>
            {result.error}
          </span>
          <button
            type="button"
            className="shrink-0 cursor-pointer underline"
            onClick={() => changeQuery({ ...query })}
          >
            重试
          </button>
        </div>
      ) : (
        <ResultList
          result={result}
          saving={saving}
          selected={selection?.projectId}
          onSelect={(projectId) => {
            onDismissError?.();
            setSelection({ projectId, title: '' });
          }}
          onQuery={changeQuery}
        />
      )}
      {projects && (
        <input
          aria-label="示例标题"
          className={input + ' mt-3 w-full'}
          placeholder="示例标题（留空使用项目名）"
          value={selection?.title ?? ''}
          disabled={!selection || editing || saving}
          aria-invalid={titleTooLong}
          onChange={(event) =>
            selection && setSelection({ ...selection, title: event.target.value })
          }
        />
      )}
      {(titleTooLong || error) && (
        <p role="alert" className="mt-2 text-rose-700">
          {titleTooLong ? '示例标题不能超过 100 个字符' : error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className={button} onClick={onClose} disabled={saving}>
          取消
        </button>
        {projects && (
          <button
            type="button"
            disabled={!selection || editing || titleTooLong || saving}
            onClick={() => {
              if (selection && !editing && !titleTooLong && !saving) {
                onConfirm({
                  userId: query.user.userId,
                  projectId: selection.projectId,
                  ...(title ? { title } : {}),
                });
              }
            }}
            className="cursor-pointer rounded-lg bg-indigo-600 px-3 py-2 text-white hover:bg-indigo-700 disabled:cursor-default disabled:opacity-50"
          >
            {saving ? '提交中…' : '确定'}
          </button>
        )}
      </div>
    </dialog>
  );
}
