import { useEffect, useRef, useState } from 'react';
import { adminApi, ApiClientError } from '../api';
import type { FormatPatchItem, InputFormatTarget } from '../inputFormatTypes';
import type { AdminModelItem, ProviderOperation } from '../types';
import { declaredFormats, fetchFeedback, hasMediaInputs } from './inputMediaFormats';
import { formatButton, InputFormatsDialog, previewFormats } from './InputFormatsDialog';
import type { FormatRow } from './InputFormatsDialog';

function mediaRoutes(model: AdminModelItem) {
  const result: FormatPatchItem[] = [];
  function add(operation: ProviderOperation, route: Record<string, unknown> | null) {
    if (!route || !hasMediaInputs(route, operation)) return;
    result.push({
      rawModelId: model.rawModelId,
      operation,
      vendor: String(route.vendor),
      driver: String(route.driver),
      inputFormats: declaredFormats(route, operation),
    });
  }
  add('chat', model.chatRoute);
  add('image.generate', model.imageRoute);
  add('video.generate', model.videoRoute);
  for (const { operation, route } of model.audioRoutes) add(operation, route);
  return result;
}

async function fetchRows(routes: FormatPatchItem[], signal: AbortSignal): Promise<FormatRow[]> {
  const targets: InputFormatTarget[] = routes.map(({ rawModelId, operation }) => ({
    rawModelId,
    operation,
  }));
  const { items } = await adminApi.fetchInputFormats(targets, signal);
  if (signal.aborted) return [];
  const suggestions = items.flatMap((item, index) =>
    item.status === 'ok'
      ? [
          {
            ...routes[index],
            inputFormats: item.suggestedFormats,
            source: item.source,
            sourceVersion: item.sourceVersion,
          },
        ]
      : [],
  );
  // Only the server can tell if a suggestion (including provenance) changes the declaration.
  const ready = suggestions.length
    ? await previewFormats({ schemaVersion: 1, items: suggestions }, signal)
    : [];
  let next = 0;
  return items.map((item, index) => {
    const feedback = fetchFeedback(item);
    if (item.status !== 'ok')
      return {
        ...targets[index],
        currentFormats: routes[index].inputFormats,
        nextFormats: null,
        status: feedback,
      };
    const row = ready[next++];
    return { ...row, status: [row.status, feedback].filter(Boolean).join('，') };
  });
}

interface Props {
  models: AdminModelItem[];
  disabled: boolean;
  onPublished: (message: string) => void;
}

const batchLimit = 100;

export function BatchFetchInputFormatsModal({ models, disabled, onPublished }: Props) {
  const routes = models.flatMap(mediaRoutes);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<FormatRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function close() {
    request.current?.abort();
    request.current = null;
    setOpen(false);
  }

  const blocked = disabled || routes.length === 0 || routes.length > batchLimit;
  async function load() {
    if (open || request.current || blocked) return;
    const controller = new AbortController();
    request.current = controller;
    setOpen(true);
    setRows(null);
    setError(null);
    try {
      const changes = await fetchRows(routes, controller.signal);
      if (!controller.signal.aborted) setRows(changes);
    } catch (error) {
      if (!controller.signal.aborted)
        setError(
          error instanceof ApiClientError
            ? error.message
            : '官方格式拉取失败，请重试或导入离线 JSON。',
        );
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={blocked || open}
        onClick={() => void load()}
        className={formatButton}
        title={!routes.length ? '请选择具备媒体输入能力的模型' : undefined}
      >
        拉取输入格式
      </button>
      {routes.length > batchLimit && (
        <span className="text-indigo-900">单次最多拉取 {batchLimit} 条路由，请减少勾选。</span>
      )}
      {open && (
        <InputFormatsDialog
          titleId="batch-fetch-input-formats-title"
          title="批量拉取输入格式"
          rows={rows}
          onClose={close}
          onPublished={(message) => {
            close();
            onPublished(message);
          }}
        >
          {error ? (
            <p role="alert" className="text-rose-700">
              {error}
            </p>
          ) : (
            <p role="status" className="text-slate-600">
              正在拉取并核对官方格式…
            </p>
          )}
        </InputFormatsDialog>
      )}
    </>
  );
}
