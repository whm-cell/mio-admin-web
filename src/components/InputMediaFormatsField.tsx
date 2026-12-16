import { adminApi, ApiClientError } from '../api';
import {
  draftFormats,
  fetchFeedback,
  formatName,
  formatOptions,
  mediaKinds,
  mediaLabels,
  normalizeInputFormats,
} from './inputMediaFormats';
import { RouteDraftPullAction } from './RouteDraftPullAction';
import type { RouteDraftPull } from './RouteDraftPullAction';
import type { RouteDraft } from './routeFormHelpers';

interface Props {
  routeDraft: RouteDraft;
  onChange: (next: RouteDraft) => void;
  pull?: RouteDraftPull;
}

export function InputMediaFormatsField({ routeDraft, onChange, pull }: Props) {
  const { operation } = routeDraft;
  const current = draftFormats(routeDraft);
  const active = mediaKinds.filter((kind) => current[kind].length);
  if (!active.length) return null;

  async function load(rawModelId: string, signal: AbortSignal) {
    const {
      items: [item],
    } = await adminApi.fetchInputFormats([{ rawModelId, operation }], signal);
    const feedback = fetchFeedback(item);
    if (item.status !== 'ok') return { message: feedback, failed: true };
    // The document is for the saved route. A draft may already have different reference limits.
    const formats = { ...current };
    for (const kind of active) {
      if (!item.suggestedFormats[kind].length) {
        return { message: '官方建议未覆盖草稿中的输入类型，请手动勾选。', failed: true };
      }
      formats[kind] = item.suggestedFormats[kind];
    }
    return {
      next: normalizeInputFormats(
        {
          ...routeDraft,
          sourceKind: 'protocol-reference',
          source: item.source,
          sourceVersion: item.sourceVersion,
        },
        formats,
      ),
      message: ['已填入草稿', feedback].filter(Boolean).join('，'),
    };
  }

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 items-center gap-3">
        <span className="shrink-0 font-medium text-slate-700">允许输入文件格式</span>
        {pull && (
          <RouteDraftPullAction
            key={pull.rawModelId}
            {...pull}
            routeDraft={routeDraft}
            label="拉取官方格式"
            pending="正在拉取官方格式…"
            load={(signal) => load(pull.rawModelId, signal)}
            failure={(error) =>
              error instanceof ApiClientError
                ? error.message
                : '格式拉取失败，请手动勾选或导入离线 JSON。'
            }
          />
        )}
      </div>
      {active.map((kind) => {
        const label = operation === 'audio.clone' ? '音频样本' : mediaLabels[kind];
        const selected = current[kind];
        return (
          <div
            key={kind}
            role="group"
            aria-label={label + '格式'}
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="mr-1 text-slate-500">{label}</span>
            {formatOptions(operation, kind).map((mime) => {
              const pressed = selected.includes(mime);
              const last = pressed && selected.length === 1;
              return (
                <button
                  key={mime}
                  type="button"
                  aria-pressed={pressed}
                  aria-disabled={last}
                  title={last ? '至少保留一种格式' : undefined}
                  onClick={() => {
                    if (last) return;
                    const values = pressed
                      ? selected.filter((value) => value !== mime)
                      : [...selected, mime];
                    onChange(normalizeInputFormats(routeDraft, { ...current, [kind]: values }));
                  }}
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-medium focus-visible:outline-indigo-500 aria-disabled:cursor-default cursor-pointer ${pressed ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300'}`}
                >
                  {formatName(mime)}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
