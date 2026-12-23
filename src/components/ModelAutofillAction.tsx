import { useEffect, useRef, useState } from 'react';
import { adminApi } from '../api';
import type { ModelAutofillDraft, ModelAutofillItem } from '../modelAutofillTypes';
import { modelSpecRequestError } from './ChatRouteForm';
import { inputCapabilities, mediaKinds } from './inputMediaFormats';
import { buildAutofillPreview } from './modelAutofill';
import type { AutofillDiffRow, AutofillRowId } from './modelAutofill';
import type { RouteDraft } from './routeFormHelpers';

interface Props {
  rawModelId: string;
  routeDraft: RouteDraft;
  onApply: (expected: RouteDraft, next: RouteDraft) => void;
}

type Feedback =
  | { route: RouteDraft; message: string; failed?: boolean }
  | { route: RouteDraft; item: ModelAutofillItem; selectedIds: ReadonlySet<AutofillRowId> };

function selectionFor(rows: AutofillDiffRow[], checked = true, id?: AutofillRowId) {
  const ids = new Set<AutofillRowId>();
  for (const row of rows) {
    if (row.autoLinked) continue;
    // Keep dependent rows unchecked when the operator re-enables their parent individually.
    const selected = id === undefined || row.id === id ? checked : row.checked;
    if (selected) ids.add(row.id);
  }
  return ids;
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
    const preview = buildAutofillPreview(routeDraft, item);
    setFeedback(
      preview.rows.length
        ? { route: routeDraft, item, selectedIds: selectionFor(preview.rows) }
        : { route: routeDraft, message: preview.message, failed: item.status === 'failed' },
    );
  }

  const current = feedback?.route === routeDraft ? feedback : null;
  const notice = current && 'message' in current ? current : null;
  const selection = current && 'item' in current ? current : null;
  const preview = selection
    ? buildAutofillPreview(routeDraft, selection.item, selection.selectedIds)
    : null;
  const message = loading ? '正在回填 OneLink 与官方文档…' : notice?.message;
  return (
    <>
      <button
        type="button"
        disabled={loading || !!preview}
        onClick={() => void pull()}
        title="OneLink 优先，缺失字段再按当前草稿的路由解析官方文档"
        className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 enabled:cursor-pointer disabled:opacity-60"
      >
        一键回填官方配置
      </button>
      {message && (
        <span
          role="status"
          title={message}
          className={`order-last min-w-0 basis-full text-xs leading-5 break-words ${notice?.failed ? 'text-rose-700' : 'text-slate-600'}`}
        >
          {message}
        </span>
      )}
      {selection && preview && (
        <ModelAutofillPreview
          preview={preview}
          onSelectionChange={(selectedIds) => setFeedback({ ...selection, selectedIds })}
          onCancel={() => setFeedback(null)}
          onConfirm={() => {
            const { selectedCount, totalCount } = preview;
            if (!selectedCount) return;
            const skipped = totalCount - selectedCount;
            onApply(routeDraft, preview.next);
            setFeedback({
              route: preview.next,
              message: `已写入 ${selectedCount} 项变更${skipped ? `（跳过 ${skipped} 项）` : ''}，请核对后发布`,
            });
          }}
        />
      )}
    </>
  );
}

function ModelAutofillPreview({
  preview,
  onSelectionChange,
  onCancel,
  onConfirm,
}: {
  preview: ReturnType<typeof buildAutofillPreview>;
  onSelectionChange: (ids: ReadonlySet<AutofillRowId>) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { rows, message, selectedCount, totalCount } = preview;
  const allSelected = selectedCount === totalCount;
  return (
    <div className="order-last min-w-0 basis-full rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700 tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <span role="status" className="font-medium text-slate-900">
          预写入预览 · 已选 {selectedCount} / {totalCount} 项变更（尚未写入草稿）
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="cursor-pointer rounded-md border border-slate-300 bg-white px-2.5 py-1 hover:bg-slate-100"
          >
            取消
          </button>
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={onConfirm}
            className="rounded-md bg-indigo-600 px-2.5 py-1 font-medium text-white enabled:cursor-pointer enabled:hover:bg-indigo-700 disabled:opacity-60"
          >
            确认写入草稿（{selectedCount} 项）
          </button>
        </div>
      </div>
      {message && (
        <p role="status" title={message} className="px-3 pb-2 leading-5 break-words text-slate-600">
          {message}
        </p>
      )}
      <table aria-label="预写入变更" className="w-full table-fixed text-left">
        <thead className="border-y border-slate-200 text-slate-500">
          <tr>
            <th scope="col" className="w-8 py-1.5 pl-3">
              <input
                type="checkbox"
                aria-label="全选预写入变更"
                className="size-4 accent-indigo-600"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = selectedCount > 0 && !allSelected;
                }}
                onChange={(event) => onSelectionChange(selectionFor(rows, event.target.checked))}
              />
            </th>
            <th scope="col" className="w-1/5 px-3 py-1.5 font-medium">
              字段
            </th>
            <th scope="col" className="px-2 py-1.5 font-medium">
              当前草稿
            </th>
            <th scope="col" className="px-2 py-1.5 font-medium">
              预写入
            </th>
            <th scope="col" className="w-20 px-2 py-1.5 font-medium">
              来源
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="py-1.5 pl-3">
                <input
                  type="checkbox"
                  aria-label={`写入 ${row.label}`}
                  className="size-4 accent-indigo-600"
                  checked={row.checked}
                  disabled={row.disabled}
                  title={row.disabledReason}
                  onChange={(event) =>
                    onSelectionChange(selectionFor(rows, event.target.checked, row.id))
                  }
                />
              </td>
              <th scope="row" className="truncate px-3 py-1.5 font-medium" title={row.label}>
                {row.label}
              </th>
              <td className="truncate px-2 py-1.5" title={row.before}>
                {row.before}
              </td>
              <td className="truncate px-2 py-1.5 font-medium text-slate-900" title={row.after}>
                {row.after}
              </td>
              <td className="px-2 py-1.5 text-slate-600">{row.source}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
