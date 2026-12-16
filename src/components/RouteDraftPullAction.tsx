import { useEffect, useRef, useState } from 'react';
import type { RouteDraft } from './routeFormHelpers';

export interface RouteDraftPull {
  rawModelId: string;
  onApply: (expected: RouteDraft, next: RouteDraft) => void;
}

interface PullResult {
  next?: RouteDraft;
  message: string;
  failed?: boolean;
}

interface Props extends RouteDraftPull {
  routeDraft: RouteDraft;
  label: string;
  pending: string;
  load: (signal: AbortSignal) => Promise<PullResult>;
  failure: (error: unknown) => string;
}

export function RouteDraftPullAction({
  rawModelId,
  routeDraft,
  onApply,
  label,
  pending,
  load,
  failure,
}: Props) {
  const request = useRef<AbortController | null>(null);
  const [pendingDraft, setPendingDraft] = useState<RouteDraft | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; failed?: boolean } | null>(null);
  const loading = pendingDraft === routeDraft;

  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [rawModelId, routeDraft],
  );

  async function pull() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPendingDraft(routeDraft);
    setFeedback(null);
    try {
      const { next, message, failed } = await load(controller.signal);
      if (controller.signal.aborted) return;
      if (next && next !== routeDraft) onApply(routeDraft, next);
      setFeedback({ message, failed });
    } catch (error) {
      if (!controller.signal.aborted) setFeedback({ message: failure(error), failed: true });
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPendingDraft(null);
      }
    }
  }

  const message = loading ? pending : feedback?.message;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <button
        type="button"
        disabled={loading}
        onClick={() => void pull()}
        className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 enabled:cursor-pointer disabled:opacity-60"
      >
        {label}
      </button>
      <span
        role="status"
        title={message}
        className={`min-w-0 truncate leading-5 ${feedback?.failed && !loading ? 'text-rose-700' : 'text-slate-600'}`}
      >
        {message}
      </span>
    </div>
  );
}
