import {
  draftFormats,
  formatName,
  formatOptions,
  mediaKinds,
  mediaLabels,
  normalizeInputFormats,
} from './inputMediaFormats';
import type { RouteDraft } from './routeFormHelpers';

interface Props {
  routeDraft: RouteDraft;
  onChange: (next: RouteDraft) => void;
}

export function InputMediaFormatsField({ routeDraft, onChange }: Props) {
  const { operation } = routeDraft;
  const current = draftFormats(routeDraft);
  const active = mediaKinds.filter((kind) => current[kind].length);
  if (!active.length) return null;

  return (
    <div className="min-w-0 space-y-2">
      <span className="font-medium text-slate-700">允许输入文件格式</span>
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
