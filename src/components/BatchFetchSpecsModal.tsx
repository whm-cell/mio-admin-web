import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { adminApi, ApiClientError, MODEL_SPECS_BATCH_LIMIT } from '../api';
import type { AdminModelItem, OneLinkAvailableSpec, OneLinkModelSpecItem } from '../types';
import {
  applyChatModelSpecs,
  chatSupportsVision,
  formatSpecRange,
  hasChatImageBudget,
  modelSpecFailure,
  modelSpecRequestError,
  readChatCapabilities,
  SPEC_WARNING_LABELS,
} from './ChatRouteForm';
import {
  parseContextWindowInput,
  readChatContextWindow,
  readChatMaxOutputTokens,
} from './chatContextWindow';
import { useCatalogDialog } from './CreateModelModal';
import type { RouteDraft } from './routeFormHelpers';
import { validateChatOutputBudget } from './routeFormHelpers';

export type BatchSpecsTarget = Pick<AdminModelItem, 'rawModelId'> & {
  chatRoute: NonNullable<AdminModelItem['chatRoute']>;
  chatRouteMeta: NonNullable<AdminModelItem['chatRouteMeta']>;
};

interface SpecRow {
  route: RouteDraft;
  declarationVersion: number;
  rawModelId: string;
  spec: OneLinkModelSpecItem;
  selected: boolean;
  context: string;
  output: string;
  vision: '' | 'image' | 'text';
}

type Preview =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; rows: SpecRow[] };

const titleId = 'batch-fetch-specs-title';
const buttonClass =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50';
const inputClass =
  'h-7 w-full rounded border border-slate-300 bg-white px-1.5 text-xs tabular-nums';
const cellClass = 'px-2 py-2 align-top';

function isDirty(spec: OneLinkAvailableSpec) {
  return (
    spec.warnings.includes('CONTEXT_UNIT_SUSPECT') ||
    spec.warnings.includes('MAX_OUTPUT_EXCEEDS_CONTEXT')
  );
}

function prepareRow(row: SpecRow): { route: RouteDraft | null; error: string | null } {
  const contextWindow = parseContextWindowInput(row.context);
  const maxOutputTokens = parseContextWindowInput(row.output);
  if (
    (row.context !== '' && contextWindow === null) ||
    (row.output !== '' && maxOutputTokens === null)
  ) {
    return { route: null, error: '上下文窗口与最大输出须为正整数。' };
  }
  const route = applyChatModelSpecs(row.route, {
    contextWindow,
    maxOutputTokens,
    supportsVision: row.vision === '' ? null : row.vision === 'image',
  });
  if (route === row.route) return { route: null, error: null };
  const error = validateChatOutputBudget(route);
  return { route: error ? null : route, error };
}

function makeRows(targets: BatchSpecsTarget[], items: OneLinkModelSpecItem[]): SpecRow[] {
  return targets.map(({ rawModelId, chatRoute, chatRouteMeta }, index) => {
    const spec = items[index];
    const available = spec.status === 'ok' ? spec : undefined;
    const row: SpecRow = {
      rawModelId,
      route: { ...chatRoute, rawModelId, operation: 'chat' },
      declarationVersion: chatRouteMeta.declarationVersion,
      spec,
      selected: false,
      context: available?.contextWindow?.toString() ?? '',
      output: available?.maxOutputTokens?.toString() ?? '',
      vision: available?.supportsVision == null ? '' : available.supportsVision ? 'image' : 'text',
    };
    row.selected = !!available && !isDirty(available) && prepareRow(row).route !== null;
    return row;
  });
}

function TokenCell({
  name,
  current,
  range,
  value,
  onChange,
}: {
  name: string;
  current: number | null;
  range: [number, number] | null;
  value: string;
  onChange: (next: string) => void;
}) {
  const previous = '原值 ' + (current?.toLocaleString('zh-CN') ?? '未填');
  const bounds = range ? '线路 ' + formatSpecRange(range) : null;
  return (
    <td className={cellClass}>
      <p className="truncate tabular-nums text-slate-500" title={previous}>
        {previous}
      </p>
      <input
        type="text"
        inputMode="numeric"
        aria-label={name}
        value={value}
        placeholder="保留原值"
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
      {bounds && (
        <p className="truncate tabular-nums text-slate-600" title={bounds}>
          {bounds}
        </p>
      )}
    </td>
  );
}

function SpecTableRow({
  row,
  error,
  onChange,
}: {
  row: SpecRow;
  error: string | null;
  onChange: (update: Partial<Pick<SpecRow, 'selected' | 'context' | 'output' | 'vision'>>) => void;
}) {
  const { rawModelId, spec, route } = row;
  const available = spec.status === 'ok' ? spec : undefined;
  const capabilities = readChatCapabilities(route);
  const previousVision = Array.isArray(capabilities.inputModalities)
    ? chatSupportsVision(capabilities)
      ? '支持图片'
      : '仅文本'
    : '未声明';
  const notes =
    spec.status === 'ok'
      ? spec.warnings.map((warning) => SPEC_WARNING_LABELS[warning])
      : [modelSpecFailure(spec)];
  if (row.vision === 'text' && hasChatImageBudget(route))
    notes.push('关闭视觉会移除现有图片预算。');
  if (error) notes.push(error);

  return (
    <tr className="border-t border-slate-100">
      <td className="py-2 pl-2 align-middle">
        <input
          type="checkbox"
          aria-label={`发布 ${rawModelId}`}
          checked={row.selected}
          onChange={(event) => onChange({ selected: event.target.checked })}
          className="size-4 accent-indigo-600"
        />
      </td>
      <th scope="row" className={cellClass + ' font-medium text-slate-800'}>
        <p className="truncate font-mono" title={rawModelId}>
          {rawModelId}
        </p>
      </th>
      <TokenCell
        name={`${rawModelId} 上下文窗口`}
        current={readChatContextWindow(route)}
        range={available?.contextRange ?? null}
        value={row.context}
        onChange={(context) => onChange({ context })}
      />
      <TokenCell
        name={`${rawModelId} 最大输出`}
        current={readChatMaxOutputTokens(route)}
        range={available?.maxOutputRange ?? null}
        value={row.output}
        onChange={(output) => onChange({ output })}
      />
      <td className={cellClass}>
        <p className="truncate text-slate-500">原值 {previousVision}</p>
        <select
          value={row.vision}
          aria-label={`${rawModelId} 视觉输入`}
          onChange={(event) => onChange({ vision: event.target.value as SpecRow['vision'] })}
          className={inputClass}
        >
          <option value="">保留原值</option>
          <option value="image">支持图片</option>
          <option value="text">仅文本</option>
        </select>
      </td>
      <td className={cellClass + ' space-y-0.5 text-amber-800'}>
        {notes.map((note) => (
          <p key={note} className="truncate" title={note}>
            {note}
          </p>
        ))}
      </td>
    </tr>
  );
}

function BatchSpecsDialog({
  preview,
  onChange,
  onClose,
  onPublished,
  onRefreshCatalog,
}: {
  preview: Preview;
  onChange: (rows: SpecRow[]) => void;
  onClose: () => void;
  onPublished: (message: string) => void;
  onRefreshCatalog: () => Promise<void>;
}) {
  const inFlight = useRef(false);
  const [publishing, setPublishing] = useState(false);
  const [submitError, setSubmitError] = useState<{ message: string; stale: boolean } | null>(null);
  const stale = submitError?.stale === true;
  const close = () => {
    if (inFlight.current) return;
    onClose();
    if (stale) void onRefreshCatalog();
  };
  const dialogProps = useCatalogDialog(titleId, close, publishing, 'max-w-5xl');
  const rows = preview.status === 'ready' ? preview.rows : [];
  const entries = rows.map((row) => ({ row, ...prepareRow(row) }));
  const selected = entries.filter(({ row }) => row.selected);
  const routes = selected.flatMap(({ route }) => (route ? [route] : []));
  const canPublish = !stale && routes.length > 0 && routes.length === selected.length;

  async function publish(event: FormEvent) {
    event.preventDefault();
    if (!canPublish || inFlight.current) return;
    inFlight.current = true;
    setPublishing(true);
    setSubmitError(null);
    try {
      const result = await adminApi.publishBatchRoutes(
        routes,
        `批量发布 ${routes.length} 条 OneLink 规格`,
        selected.map(({ row }) => row.declarationVersion),
      );
      onPublished(
        `已发布 OneLink 规格，更新 ${result.updated} 条，未变化 ${result.unchanged} 条。`,
      );
    } catch (error) {
      const conflict = error instanceof ApiClientError && error.code === 'ROUTE_REVISION_CONFLICT';
      setSubmitError({
        stale: conflict,
        message: conflict
          ? '预览期间模型路由已变更，本批未发布。请关闭并刷新模型，再重新拉取规格。'
          : modelSpecRequestError(error, '批量发布失败，请核对规格后重试。'),
      });
    } finally {
      inFlight.current = false;
      setPublishing(false);
    }
  }

  return (
    <dialog {...dialogProps}>
      <form onSubmit={(event) => void publish(event)} className="space-y-3">
        <header className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-base font-semibold text-slate-900">
            批量拉取 OneLink 规格
          </h2>
          <button
            type="button"
            aria-label="关闭"
            disabled={publishing}
            onClick={close}
            className={buttonClass}
          >
            <X className="size-4" />
          </button>
        </header>
        {preview.status === 'loading' && (
          <p role="status" className="py-3 text-slate-600">
            正在拉取所选模型的规格…
          </p>
        )}
        {preview.status === 'failed' && (
          <p role="alert" className="text-rose-700">
            {preview.message}
          </p>
        )}
        {preview.status === 'ready' && (
          <fieldset
            disabled={publishing || stale}
            className="overflow-x-auto rounded-lg border border-slate-200"
          >
            <table className="w-full min-w-[48rem] table-fixed text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th scope="col" className="w-9 pl-2">
                    <span className="sr-only">发布</span>
                  </th>
                  <th scope="col" className="w-[23%] px-2 py-2">
                    模型
                  </th>
                  <th scope="col" className="w-[18%] px-2 py-2">
                    上下文窗口
                  </th>
                  <th scope="col" className="w-[17%] px-2 py-2">
                    最大输出
                  </th>
                  <th scope="col" className="w-[14%] px-2 py-2">
                    视觉输入
                  </th>
                  <th scope="col" className="px-2 py-2">
                    提示
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map(({ row, route, error }, index) => (
                  <SpecTableRow
                    key={row.rawModelId}
                    row={row}
                    error={
                      error ?? (row.selected && !route ? '请填写至少一项要发布的规格。' : null)
                    }
                    onChange={(patch) =>
                      onChange(
                        rows.map((item, rowIndex) =>
                          rowIndex === index ? { ...item, ...patch } : item,
                        ),
                      )
                    }
                  />
                ))}
              </tbody>
            </table>
          </fieldset>
        )}
        {submitError && (
          <p role="alert" className="text-rose-700">
            {submitError.message}
          </p>
        )}
        <footer className="flex justify-end gap-2">
          <button type="button" disabled={publishing} onClick={close} className={buttonClass}>
            {stale ? '关闭并刷新模型' : '取消'}
          </button>
          {preview.status === 'ready' && (
            <button
              type="submit"
              disabled={publishing || !canPublish}
              className="rounded-md bg-indigo-600 px-3.5 py-1.5 font-medium text-white hover:bg-indigo-700 focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50"
            >
              {publishing ? '正在发布…' : `确认发布（${selected.length} 条）`}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}

export function BatchFetchSpecsModal({
  targets,
  disabled,
  onPublished,
  onRefreshCatalog,
}: {
  targets: BatchSpecsTarget[];
  disabled: boolean;
  onPublished: (message: string) => void;
  onRefreshCatalog: () => Promise<void>;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const request = useRef<AbortController | null>(null);
  const overLimit = targets.length > MODEL_SPECS_BATCH_LIMIT;
  useEffect(() => () => request.current?.abort(), []);

  const close = () => {
    request.current?.abort();
    request.current = null;
    setPreview(null);
  };

  async function fetchSpecs() {
    if (disabled || overLimit || targets.length === 0 || request.current || preview) return;
    const controller = new AbortController();
    request.current = controller;
    setPreview({ status: 'loading' });
    try {
      const rawModelIds = targets.map(({ rawModelId }) => rawModelId);
      const { items } = await adminApi.fetchOneLinkModelSpecs(rawModelIds, controller.signal);
      if (!controller.signal.aborted)
        setPreview({ status: 'ready', rows: makeRows(targets, items) });
    } catch (error) {
      if (!controller.signal.aborted) {
        setPreview({
          status: 'failed',
          message: modelSpecRequestError(error, '规格拉取失败，请稍后再试。'),
        });
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled || overLimit || !!preview}
        onClick={() => void fetchSpecs()}
        className={buttonClass}
      >
        拉取 OneLink 规格
      </button>
      {overLimit && (
        <span className="text-indigo-900">
          单次最多拉取 {MODEL_SPECS_BATCH_LIMIT} 个对话模型，请减少勾选。
        </span>
      )}
      {preview && (
        <BatchSpecsDialog
          preview={preview}
          onClose={close}
          onRefreshCatalog={onRefreshCatalog}
          onChange={(rows) => setPreview({ status: 'ready', rows })}
          onPublished={(message) => {
            close();
            onPublished(message);
          }}
        />
      )}
    </>
  );
}
