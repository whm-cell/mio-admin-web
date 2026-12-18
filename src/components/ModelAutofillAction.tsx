import { useEffect, useRef, useState } from 'react';
import { adminApi } from '../api';
import type { ModelAutofillDraft, ModelAutofillItem } from '../modelAutofillTypes';
import { modelSpecRequestError } from './ChatRouteForm';
import { inputCapabilities, mediaKinds } from './inputMediaFormats';
import { applyModelAutofill, autofillFeedback } from './modelAutofill';
import type { RouteDraft } from './routeFormHelpers';

interface Props {
  rawModelId: string;
  routeDraft: RouteDraft;
  onApply: (expected: RouteDraft, next: RouteDraft) => void;
}

interface Feedback {
  route: RouteDraft;
  message: string;
  failed: boolean;
}

export function ModelAutofillAction({ rawModelId, routeDraft, onApply }: Props) {
  const request = useRef<AbortController | null>(null);
  const [pendingDraft, setPendingDraft] = useState<RouteDraft | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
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
    const { vendor, driver, submitPath, operation } = routeDraft;
    if (
      typeof vendor !== 'string' ||
      typeof driver !== 'string' ||
      typeof submitPath !== 'string' ||
      !vendor.trim() ||
      !driver.trim() ||
      !submitPath.trim()
    ) {
      setFeedback({
        route: routeDraft,
        failed: true,
        message: '请先填写原厂标识、协议驱动与提交路径。',
      });
      return;
    }
    const draft: ModelAutofillDraft = { vendor, driver, submitPath };
    const enabled = inputCapabilities(routeDraft, operation);
    if (operation === 'chat' || operation === 'image.generate')
      draft.acceptsReferences = enabled.image;
    if (operation === 'video.generate')
      draft.videoMediaKinds = mediaKinds.filter((kind) => enabled[kind]);

    const controller = new AbortController();
    request.current = controller;
    setPendingDraft(routeDraft);
    setFeedback(null);
    let item: ModelAutofillItem;
    try {
      const { items } = await adminApi.fetchModelAutofill(
        [{ rawModelId, operation, draft }],
        controller.signal,
      );
      item = items[0];
    } catch (error) {
      if (!controller.signal.aborted) {
        setFeedback({
          route: routeDraft,
          message: modelSpecRequestError(error, '回填失败，请手动填写或导入离线 JSON。'),
          failed: true,
        });
      }
      return;
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPendingDraft(null);
      }
    }
    if (controller.signal.aborted) return;
    const { next, applied } = applyModelAutofill(routeDraft, item);
    if (next !== routeDraft) onApply(routeDraft, next);
    setFeedback({ route: next, ...autofillFeedback(item, applied) });
  }

  const current = feedback?.route === routeDraft ? feedback : null;
  const message = loading ? '正在回填 OneLink 与官方文档…' : current?.message;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <button
        type="button"
        disabled={loading}
        onClick={() => void pull()}
        title="OneLink 优先，缺失字段再按当前草稿的路由解析官方文档"
        className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 enabled:cursor-pointer disabled:opacity-60"
      >
        一键回填官方配置
      </button>
      <span
        role="status"
        title={message}
        className={`min-w-0 truncate leading-5 ${current?.failed ? 'text-rose-700' : 'text-slate-600'}`}
      >
        {message}
      </span>
    </div>
  );
}
