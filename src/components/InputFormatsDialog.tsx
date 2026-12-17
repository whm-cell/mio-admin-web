import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { adminApi, ApiClientError } from '../api';
import type { FormatPreviewItem, FormatPublishItem, InputFormatsPatch } from '../inputFormatTypes';
import { useCatalogDialog } from './CreateModelModal';
import { formatsSummary } from './inputMediaFormats';
import { OPERATION_LABELS } from './providerOperations';

export interface FormatRow extends Omit<FormatPreviewItem, 'status' | 'declarationVersion'> {
  status: string;
  update?: FormatPublishItem;
}

const statusLabels: Record<FormatPreviewItem['status'], string> = {
  ready_to_update: '可更新',
  unchanged: '无变化',
  skipped_not_found: '未找到路由，已跳过',
  skipped_driver_mismatch: '厂商或驱动不匹配，已跳过',
  invalid_formats: '格式无效',
};

export async function previewFormats(
  patch: InputFormatsPatch,
  signal?: AbortSignal,
): Promise<FormatRow[]> {
  const { items } = await adminApi.previewInputFormats(patch, signal);
  // Both endpoints return rows in request order. Keep the original matching keys and provenance.
  return items.map(({ status, declarationVersion, ...row }, index) => ({
    ...row,
    status: statusLabels[status],
    update:
      status === 'ready_to_update' && declarationVersion !== null
        ? { ...patch.items[index], expectedDeclarationVersion: declarationVersion }
        : undefined,
  }));
}

export const formatButton =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50';
const primaryButton =
  'rounded-md bg-indigo-600 px-3.5 py-1.5 font-medium text-white hover:bg-indigo-700 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50';

function FormatsTable({
  rows,
  excluded,
  onExclude,
  disabled,
}: {
  rows: FormatRow[];
  excluded: Set<number>;
  onExclude: (next: Set<number>) => void;
  disabled: boolean;
}) {
  return (
    <div className="overflow-auto max-h-[60vh] rounded-lg border border-slate-200">
      <table className="w-full min-w-[46rem] table-fixed text-left text-xs">
        <thead className="sticky top-0 bg-slate-50 text-slate-600">
          <tr>
            <th scope="col" className="w-9 pl-2">
              <span className="sr-only">勾选</span>
            </th>
            <th scope="col" className="w-[24%] p-2">
              模型与路由
            </th>
            <th scope="col" className="w-[26%] p-2">
              当前格式
            </th>
            <th scope="col" className="w-[26%] p-2">
              建议格式
            </th>
            <th scope="col" className="p-2">
              状态
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(
            ({ rawModelId, operation, currentFormats, nextFormats, status, update }, index) => {
              const label = OPERATION_LABELS[operation];
              return (
                <tr key={rawModelId + ':' + operation} className="align-top">
                  <td className="pl-2 py-2">
                    <input
                      type="checkbox"
                      aria-label={`发布 ${rawModelId} ${label}`}
                      disabled={disabled || !update}
                      checked={!!update && !excluded.has(index)}
                      onChange={(event) => {
                        const next = new Set(excluded);
                        if (event.target.checked) next.delete(index);
                        else next.add(index);
                        onExclude(next);
                      }}
                      className="size-4 accent-indigo-600 focus-visible:outline-indigo-500"
                    />
                  </td>
                  <th scope="row" className="p-2 font-medium">
                    <div className="truncate font-mono text-slate-900" title={rawModelId}>
                      {rawModelId}
                    </div>
                    <span className="text-slate-500">{label}</span>
                  </th>
                  <td className="p-2 break-words text-slate-600">
                    {formatsSummary(currentFormats, operation) || '—'}
                  </td>
                  <td className="p-2 break-words">
                    {formatsSummary(nextFormats, operation) || '—'}
                  </td>
                  <td className="p-2 break-words text-slate-600">{status}</td>
                </tr>
              );
            },
          )}
        </tbody>
      </table>
    </div>
  );
}

export interface FormatDialogActions {
  onClose: () => void;
  onPublished: (message: string) => void;
}

interface DialogProps extends FormatDialogActions {
  titleId: string;
  title: string;
  rows: FormatRow[] | null;
  children: ReactNode;
  busy?: boolean;
  onEdit?: () => void;
}

export function InputFormatsDialog({
  titleId,
  title,
  rows,
  children,
  busy = false,
  onClose,
  onPublished,
  onEdit,
}: DialogProps) {
  const [excluded, setExcluded] = useState<Set<number>>(() => new Set());
  const [publishing, setPublishing] = useState(false);
  const inFlight = useRef(false);
  const [failure, setFailure] = useState<{ message: string; stale: boolean } | null>(null);
  const dialogProps = useCatalogDialog(titleId, onClose, publishing || busy, 'max-w-5xl space-y-3');
  const disabled = publishing || !!failure?.stale;
  const selected =
    rows?.flatMap(({ update }, index) => (update && !excluded.has(index) ? [update] : [])) ?? [];

  async function publish(event: FormEvent) {
    event.preventDefault();
    if (disabled || inFlight.current || !selected.length) return;
    inFlight.current = true;
    setPublishing(true);
    setFailure(null);
    let result;
    try {
      result = await adminApi.publishInputFormats({ schemaVersion: 1, items: selected });
    } catch (error) {
      const stale = error instanceof ApiClientError && error.code === 'ROUTE_REVISION_CONFLICT';
      const message = stale
        ? '路由已变更，本批未发布。请刷新模型列表后重试。'
        : error instanceof ApiClientError && error.code === 'ROUTE_INVALID' && !error.detail
          ? '输入格式无效，本批未发布。请核对后重新预览。'
          : error instanceof ApiClientError
            ? error.message
            : '未收到发布结果，请刷新模型列表确认后再试。';
      setFailure({ stale, message });
      return;
    } finally {
      inFlight.current = false;
      setPublishing(false);
    }
    onPublished(`输入格式已发布，更新 ${result.updated} 条，未变化 ${result.unchanged} 条`);
  }

  return (
    <dialog {...dialogProps}>
      <header className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="text-base font-semibold text-slate-900">
          {title}
        </h2>
        <button
          type="button"
          className={formatButton}
          disabled={publishing || busy}
          onClick={onClose}
        >
          关闭
        </button>
      </header>
      {rows ? (
        <form className="space-y-3" onSubmit={(event) => void publish(event)}>
          <FormatsTable
            rows={rows}
            excluded={excluded}
            onExclude={setExcluded}
            disabled={disabled}
          />
          {failure && (
            <p role="alert" className="text-rose-700">
              {failure.message}
            </p>
          )}
          <footer className="flex items-center justify-end gap-2">
            {onEdit && (
              <button
                type="button"
                className={formatButton}
                disabled={publishing}
                onClick={() => {
                  setExcluded(new Set());
                  setFailure(null);
                  onEdit();
                }}
              >
                返回编辑
              </button>
            )}
            <button type="submit" disabled={disabled || !selected.length} className={primaryButton}>
              {publishing ? '正在发布…' : `确认发布（${selected.length} 条）`}
            </button>
          </footer>
        </form>
      ) : (
        children
      )}
    </dialog>
  );
}
