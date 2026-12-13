import { useState } from 'react';
import type { FormEvent } from 'react';
import { ApiClientError, adminApi } from '../api';
import type { DramaSettings } from '../types';
import {
  ReloadMessage,
  SaveActions,
  SettingsTooltip,
  settingsError,
  useSettingsRead,
} from './SettingsPrimitives';

export function parseSubjectImageConcurrency(
  raw: string,
  bounds: DramaSettings['bounds'],
): number | null {
  const value = raw.trim() === '' ? NaN : Number(raw);
  return Number.isInteger(value) && value >= bounds.min && value <= bounds.max ? value : null;
}

export function DramaSettingsCard({
  embedded = false,
  refreshToken = 0,
}: { embedded?: boolean; refreshToken?: number } = {}) {
  const [saving, setSaving] = useState(false);
  const { saved, setSaved, loading, loadError, retry } = useSettingsRead(
    adminApi.getDramaSettings,
    refreshToken,
    saving,
  );
  const [draft, setDraft] = useState<{ value: string; expectedRevision: number } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  const busy = loading || saving;
  const value = draft?.value ?? String(saved?.subjectImageConcurrency ?? '');
  const limit = saved ? parseSubjectImageConcurrency(value, saved.bounds) : null;
  const dirty = saved !== null && limit !== saved.subjectImageConcurrency;
  const hasConflict = conflict || (dirty && draft?.expectedRevision !== saved?.revision);

  function reset() {
    setDraft(null);
    setSaveError(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saved || !dirty || limit === null || busy || loadError || hasConflict) return;
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await adminApi.updateDramaSettings({
        expectedRevision: saved.revision,
        subjectImageConcurrency: limit,
      });
      setSaved(updated);
      reset();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'SETTINGS_CONFLICT') {
        setConflict(true);
      } else {
        setSaveError(settingsError(err));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="drama-settings-title"
      aria-busy={busy}
      className={embedded ? undefined : 'rounded-xl border border-slate-200 bg-white'}
    >
      <form
        noValidate
        onSubmit={save}
        className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 text-xs tabular-nums"
      >
        <div className="relative flex items-center gap-1.5">
          <h3 id="drama-settings-title" className="text-sm font-semibold text-slate-900">
            <label htmlFor="drama-subject-image-concurrency">
              漫剧主体批量生图 · 单用户并发上限
            </label>
          </h3>
          {saved && (
            <SettingsTooltip id="drama-concurrency-hint" label="单用户并发上限范围">
              每位用户可同时生成的主体图片数量，范围为 {saved.bounds.min} 至 {saved.bounds.max}
              ，默认值为 {saved.bounds.default}。
            </SettingsTooltip>
          )}
        </div>
        {saved ? (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {dirty && (
              <SaveActions
                label="保存并发上限"
                busy={busy}
                saving={saving}
                invalid={limit === null || hasConflict || Boolean(loadError)}
                onReset={reset}
              />
            )}
            <input
              id="drama-subject-image-concurrency"
              type="number"
              required
              min={saved.bounds.min}
              max={saved.bounds.max}
              value={value}
              onChange={(event) => {
                const next = event.target.value;
                setDraft(
                  parseSubjectImageConcurrency(next, saved.bounds) === saved.subjectImageConcurrency
                    ? null
                    : { value: next, expectedRevision: draft?.expectedRevision ?? saved.revision },
                );
                setSaveError(null);
              }}
              disabled={busy}
              aria-invalid={limit === null}
              aria-describedby={
                limit === null ? 'drama-concurrency-error' : 'drama-concurrency-hint'
              }
              className="w-24 rounded-md border border-slate-300 px-2.5 py-1.5 text-right text-sm text-slate-900 tabular-nums focus-visible:outline-indigo-500 disabled:opacity-50 aria-invalid:border-rose-400"
            />
          </div>
        ) : (
          !loadError && (
            <span role="status" className="text-slate-500">
              读取中…
            </span>
          )
        )}
        {saved && limit === null && (
          <p id="drama-concurrency-error" role="alert" className="w-full text-right text-rose-700">
            请输入 {saved.bounds.min} 至 {saved.bounds.max} 之间的整数
          </p>
        )}
        {saveError && (
          <p role="alert" className="w-full break-words text-right text-rose-700">
            {saveError}
          </p>
        )}
        {(loadError || hasConflict) && (
          <ReloadMessage
            error={loadError}
            busy={busy}
            onReload={() =>
              retry(() => {
                if (hasConflict) {
                  reset();
                  setConflict(false);
                }
              })
            }
          />
        )}
      </form>
    </section>
  );
}
