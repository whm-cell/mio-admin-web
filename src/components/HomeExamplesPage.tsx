import { ImageOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { adminApi, ApiClientError, CODE_LABELS } from '../api';
import type { HomeExample, HomeExampleInput, HomeExamples, HomeExampleSlot } from '../types';
import { catalogErrorMessage, useCatalogDialog } from './CreateModelModal';
import { HomeExamplePickerModal } from './HomeExamplePickerModal';

type Activity =
  | { kind: 'idle'; error?: string }
  | { kind: 'poll'; jobId: string; error?: string }
  | { kind: 'refresh'; notice?: string; error?: string };

type Modal = { kind: 'picker' | 'clear'; saving?: boolean; error?: string };
type SessionProps = { onSessionExpired: () => void };

const secondaryButton =
  'cursor-pointer rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50 disabled:cursor-default disabled:opacity-50';

function ClearDialog({
  label,
  title,
  saving,
  error,
  onClose,
  onConfirm,
}: {
  label: string;
  title: string;
  saving: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const dialog = useCatalogDialog('home-example-clear-title', onClose, saving, 'max-w-sm');
  return (
    <dialog {...dialog}>
      <h2 id="home-example-clear-title" className="text-sm font-semibold text-slate-900">
        确认取消{label}？
      </h2>
      <p className="mt-3 truncate text-slate-700" title={title}>
        {title}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-rose-700">
          {error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={saving} className={secondaryButton}>
          取消
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={onConfirm}
          className="cursor-pointer rounded-lg bg-rose-600 px-3 py-2 text-white hover:bg-rose-700 disabled:opacity-50"
        >
          {saving ? '取消中…' : '确认取消'}
        </button>
      </div>
    </dialog>
  );
}

function ExamplePreview({ example }: { example: HomeExample }) {
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const author = example.sourceOwnerName ?? '作者已注销';
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100">
        {example.coverUrl && example.coverUrl !== brokenUrl ? (
          <img
            src={example.coverUrl}
            alt=""
            className="size-full object-cover"
            onError={() => setBrokenUrl(example.coverUrl)}
          />
        ) : (
          <ImageOff aria-label="暂无封面" className="size-5 text-slate-400" />
        )}
      </div>
      <div className="min-w-0">
        <p title={example.title} className="truncate font-medium text-slate-900">
          {example.title}
        </p>
        <p title={author} className="mt-1 truncate text-slate-500">
          {author}
        </p>
      </div>
    </div>
  );
}

function slotChanged(code: string) {
  return (
    code === 'HOME_EXAMPLE_REVISION_CONFLICT' ||
    code === 'HOME_EXAMPLE_NOT_CONFIGURED' ||
    code === 'HOME_EXAMPLE_PUBLISH_IN_PROGRESS'
  );
}

function ExampleCard({
  slot,
  initial,
  onSessionExpired,
}: SessionProps & { slot: HomeExampleSlot; initial: HomeExamples }) {
  const label = slot === 'canvas' ? '画布示例' : '漫剧示例';
  const [example, setExample] = useState(initial.slots[slot]);
  const [activity, setActivity] = useState<Activity>(() => {
    const job = initial.activeJobs[slot];
    return job ? { kind: 'poll', jobId: job.jobId } : { kind: 'idle' };
  });
  const [modal, setModal] = useState<Modal | null>(null);
  const pending = useRef(false);
  useEffect(
    () => () => {
      pending.current = false;
    },
    [],
  );

  // 两个槽位可以同时发布。重读时只更新发起请求的卡片，避免覆盖另一槽的后续操作。
  useEffect(() => {
    if (activity.kind === 'idle' || activity.error) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        if (activity.kind === 'refresh') {
          const { slots, activeJobs } = await adminApi.getHomeExamples();
          if (!active) return;
          setExample(slots[slot]);
          const job = activeJobs[slot];
          setActivity(
            job ? { kind: 'poll', jobId: job.jobId } : { kind: 'idle', error: activity.notice },
          );
          return;
        }
        const job = await adminApi.getHomeExampleJob(activity.jobId);
        if (!active) return;
        if (job.status === 'succeeded') {
          setActivity({ kind: 'refresh' });
        } else if (job.status === 'failed') {
          const code = job.errorCode;
          const error = code
            ? (CODE_LABELS[code] ?? `发布失败（${code}）`)
            : '发布失败，请重新指定项目';
          setActivity(
            code && slotChanged(code)
              ? { kind: 'refresh', notice: error }
              : { kind: 'idle', error },
          );
        } else {
          timer = setTimeout(read, 1500);
        }
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiClientError && error.status === 401) return onSessionExpired();
        const message = catalogErrorMessage(error, '获取发布状态失败');
        if (
          activity.kind === 'poll' &&
          error instanceof ApiClientError &&
          error.code === 'PROJECT_NOT_FOUND'
        ) {
          setActivity({ kind: 'refresh', notice: message });
        } else {
          setActivity({ ...activity, error: message });
        }
      }
    };
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [activity, slot, onSessionExpired]);

  async function submit(selection?: Omit<HomeExampleInput, 'expectedRevision'>) {
    if (!modal || pending.current) return;
    pending.current = true;
    setModal({ kind: modal.kind, saving: true });
    const expectedRevision = example?.revision ?? 0;
    try {
      if (selection) {
        const { jobId } = await adminApi.publishHomeExample(slot, {
          ...selection,
          expectedRevision,
        });
        setActivity({ kind: 'poll', jobId });
      } else {
        await adminApi.clearHomeExample(slot, expectedRevision);
        setExample(null);
        setActivity({ kind: 'idle' });
      }
      setModal(null);
    } catch (error) {
      if (!pending.current) return;
      if (error instanceof ApiClientError && error.status === 401) return onSessionExpired();
      const message = catalogErrorMessage(error, '操作失败，请重试');
      if (error instanceof ApiClientError && slotChanged(error.code)) {
        setModal(null);
        setActivity({ kind: 'refresh', notice: message });
      } else {
        setModal({ kind: modal.kind, error: message });
      }
    } finally {
      pending.current = false;
    }
  }

  const locked = activity.kind !== 'idle' || modal !== null;
  const dialogProps = {
    saving: modal?.saving === true,
    error: modal?.error,
    onClose: () => setModal(null),
  };
  return (
    <>
      <article
        aria-label={label}
        className="flex min-w-0 flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <h2 className="text-sm font-semibold text-slate-900">{label}</h2>
        {example && <ExamplePreview example={example} />}
        {activity.error ? (
          <div role="alert" className="flex items-center gap-2 text-rose-700">
            <span className="truncate" title={activity.error}>
              {activity.error}
            </span>
            {activity.kind !== 'idle' && (
              <button
                type="button"
                className="shrink-0 cursor-pointer underline"
                onClick={() => setActivity({ ...activity, error: undefined })}
              >
                重试
              </button>
            )}
          </div>
        ) : (
          activity.kind !== 'idle' && (
            <p role="status" className="text-slate-500">
              {activity.kind === 'poll' ? '发布中…' : '正在刷新…'}
            </p>
          )
        )}
        <div className="mt-auto flex items-center gap-3">
          <button
            type="button"
            className="cursor-pointer rounded-lg bg-indigo-600 px-3 py-2 text-white hover:bg-indigo-700 disabled:cursor-default disabled:opacity-50"
            disabled={locked}
            onClick={() => setModal({ kind: 'picker' })}
          >
            {example ? '更换项目' : '指定项目'}
          </button>
          {example && (
            <button
              type="button"
              disabled={locked}
              onClick={() => setModal({ kind: 'clear' })}
              className="cursor-pointer text-rose-600 hover:underline disabled:cursor-default disabled:opacity-50"
            >
              取消示例
            </button>
          )}
        </div>
      </article>
      {modal?.kind === 'picker' && (
        <HomeExamplePickerModal
          {...dialogProps}
          slot={slot}
          label={label}
          onDismissError={modal.error ? () => setModal({ kind: 'picker' }) : undefined}
          onSessionExpired={onSessionExpired}
          onConfirm={submit}
        />
      )}
      {modal?.kind === 'clear' && example && (
        <ClearDialog
          {...dialogProps}
          label={label}
          title={example.title}
          onConfirm={() => void submit()}
        />
      )}
    </>
  );
}

export function HomeExamplesPage({ onSessionExpired }: SessionProps) {
  const [data, setData] = useState<HomeExamples | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const expired = useRef(onSessionExpired);
  useEffect(() => {
    expired.current = onSessionExpired;
  }, [onSessionExpired]);
  const expire = useCallback(() => expired.current(), []);

  useEffect(() => {
    let active = true;
    adminApi.getHomeExamples().then(
      (result) => {
        if (active) setData(result);
      },
      (cause) => {
        if (!active) return;
        if (cause instanceof ApiClientError && cause.status === 401) return expire();
        setError(catalogErrorMessage(cause, '加载首页示例失败'));
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, expire]);

  if (error) {
    return (
      <div role="alert" className="flex gap-2 text-xs text-rose-700">
        {error}
        <button
          type="button"
          className="cursor-pointer underline"
          onClick={() => {
            setError(null);
            setAttempt((n) => n + 1);
          }}
        >
          重试
        </button>
      </div>
    );
  }
  if (!data)
    return (
      <p role="status" className="text-xs text-slate-500">
        正在加载首页示例…
      </p>
    );
  return (
    <section aria-label="首页示例" className="grid gap-4 text-xs text-slate-700 lg:grid-cols-2">
      <ExampleCard slot="canvas" initial={data} onSessionExpired={expire} />
      <ExampleCard slot="drama" initial={data} onSessionExpired={expire} />
    </section>
  );
}
