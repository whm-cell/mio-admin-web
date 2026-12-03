import { Images, RefreshCw, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiClientError, adminApi } from '../api';
import type { DramaSettings } from '../types';

export function parseSubjectImageConcurrency(
  raw: string,
  bounds: DramaSettings['bounds'],
): number | null {
  const value = raw.trim() === '' ? NaN : Number(raw);
  return Number.isInteger(value) && value >= bounds.min && value <= bounds.max ? value : null;
}

function errorMessage(err: unknown): string {
  if (err instanceof ApiClientError) {
    if (err.status === 409 && err.code === 'SETTINGS_CONFLICT') {
      return `配置版本冲突（${err.code}）。请点击“刷新配置”获取最新版本，核对并发上限后再保存。`;
    }
    return `${err.code} · ${err.message}`;
  }
  return err instanceof Error ? err.message : String(err);
}

export function DramaSettingsCard() {
  const [settings, setSettings] = useState<DramaSettings | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const current = await adminApi.getDramaSettings();
        if (active) {
          setSettings(current);
          setDraft(String(current.subjectImageConcurrency));
        }
      } catch (err) {
        if (active) setError(errorMessage(err));
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [refreshCount]);

  const loading = settings === null && error === null;
  const subjectImageConcurrency = settings
    ? parseSubjectImageConcurrency(draft, settings.bounds)
    : null;

  function refresh() {
    setSettings(null);
    setError(null);
    setRefreshCount((count) => count + 1);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || saving || subjectImageConcurrency === null) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await adminApi.updateDramaSettings({
        expectedRevision: settings.revision,
        subjectImageConcurrency,
      });
      setSettings(updated);
      setDraft(String(updated.subjectImageConcurrency));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="drama-settings-title"
      className="rounded-xl bg-white border border-slate-200 p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <Images className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="drama-settings-title" className="text-sm font-semibold text-slate-900">
                漫剧主体批量生图
              </h3>
              {settings && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-50 text-indigo-700">
                  {settings.revision === 0
                    ? '使用默认值（未入库）'
                    : `配置版本 v${settings.revision}`}
                </span>
              )}
            </div>
            {settings && (
              <p className="text-xs text-slate-500 mt-1">
                最近更新人：{settings.updatedBy ?? '—'} · 最近更新时间：
                {settings.updatedAt ? (
                  <time dateTime={settings.updatedAt}>
                    {new Date(settings.updatedAt).toLocaleString('zh-CN')}
                  </time>
                ) : (
                  '—'
                )}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={loading || saving}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {loading ? '加载中…' : '刷新配置'}
        </button>
      </div>

      {error !== null && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
        >
          {error}
        </p>
      )}

      {settings && (
        <form onSubmit={save} className="space-y-4">
          <p role="status" className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
            当前生效的单用户并发上限{' '}
            <strong className="text-slate-900">{settings.subjectImageConcurrency}</strong>
          </p>
          <div className="space-y-1.5">
            <label
              htmlFor="drama-subject-image-concurrency"
              className="block text-xs font-semibold text-slate-900"
            >
              单用户并发上限
            </label>
            <input
              id="drama-subject-image-concurrency"
              type="number"
              required
              min={settings.bounds.min}
              max={settings.bounds.max}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              disabled={saving}
              aria-invalid={subjectImageConcurrency === null}
              aria-describedby="drama-concurrency-hint"
              className="w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus-visible:outline-indigo-600 disabled:opacity-50"
            />
            <p
              id="drama-concurrency-hint"
              className={
                subjectImageConcurrency === null
                  ? 'text-xs text-rose-700'
                  : 'text-xs text-slate-500'
              }
            >
              {subjectImageConcurrency === null && '输入无效。'}请输入 {settings.bounds.min} 至{' '}
              {settings.bounds.max} 之间的整数，默认值为 {settings.bounds.default}。
            </p>
          </div>
          <button
            type="submit"
            disabled={saving || subjectImageConcurrency === null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? '保存中…' : '保存并发上限'}
          </button>
        </form>
      )}
    </section>
  );
}
