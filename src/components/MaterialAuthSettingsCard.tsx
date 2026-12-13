import { useState } from 'react';
import type { FormEvent } from 'react';
import { ApiClientError, adminApi } from '../api';
import type { MaterialAuthSettings } from '../types';
import {
  ReloadMessage,
  SaveActions,
  SettingsSwitch,
  SettingsTooltip,
  settingsError,
  textButton,
  useSaveNotice,
  useSettingsRead,
} from './SettingsPrimitives';

function isPublicOrigin(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const { origin, protocol, hostname, port } = url;
  return (
    protocol === 'https:' &&
    origin === value &&
    port !== '0' &&
    hostname.includes('.') &&
    !/(?:^|\.)(?:\d+|localhost|local|localdomain|internal|home\.arpa)$/.test(hostname) &&
    hostname.length <= 253 &&
    hostname.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  );
}

function normalizeAddress(address: string) {
  return address.trim().toLowerCase().replace(/\/$/, '') || null;
}

function formValues(saved: MaterialAuthSettings) {
  return {
    expectedRevision: saved.revision,
    enabled: saved.enabled,
    address: saved.publicBaseUrl ?? '',
  };
}

function requestError(error: unknown) {
  if (error instanceof ApiClientError && error.status === 404) {
    return '找不到真人认证配置接口，请检查后端服务版本。';
  }
  return settingsError(error);
}

export function MaterialAuthSettingsCard({
  embedded = false,
  refreshToken = 0,
}: { embedded?: boolean; refreshToken?: number } = {}) {
  const [saving, setSaving] = useState(false);
  const { saved, setSaved, loading, loadError, retry } = useSettingsRead(
    adminApi.getMaterialAuthSettings,
    refreshToken,
    saving,
    requestError,
  );
  const [draft, setDraft] = useState<ReturnType<typeof formValues> | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useSaveNotice();

  const form = draft ?? (saved && formValues(saved));
  const busy = saving || loading;
  const publicBaseUrl = form && normalizeAddress(form.address);
  const dirty =
    form !== null && (form.enabled !== saved?.enabled || publicBaseUrl !== saved?.publicBaseUrl);
  const invalid = dirty && (publicBaseUrl ? !isPublicOrigin(publicBaseUrl) : form.enabled);
  const hasConflict = conflict || (dirty && form.expectedRevision !== saved?.revision);
  const canSave =
    dirty && !invalid && !busy && !loadError && !hasConflict && (saved?.available || !form.enabled);
  const showAddress = expanded || form?.enabled || dirty;

  function edit(changes: { enabled?: boolean; address?: string }) {
    if (!form || !saved) return;
    const next = { ...form, ...changes };
    setDraft(
      next.enabled === saved.enabled && normalizeAddress(next.address) === saved.publicBaseUrl
        ? null
        : next,
    );
    setNotice(null);
    setSaveError(null);
  }

  function reset() {
    setDraft(null);
    setExpanded(false);
    setSaveError(null);
    setNotice(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form || !canSave) return;
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await adminApi.updateMaterialAuthSettings({
        expectedRevision: form.expectedRevision,
        enabled: form.enabled,
        publicBaseUrl,
      });
      setSaved(updated);
      reset();
      setNotice(
        updated.enabled
          ? '配置已保存'
          : saved?.enabled
            ? '已保存，停止创建新的认证会话。'
            : '地址已保存',
      );
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'SETTINGS_CONFLICT') {
        setConflict(true);
      } else {
        setSaveError(`未能保存真人认证配置。${requestError(err)}`);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="material-auth-title"
      aria-busy={busy}
      className={embedded ? undefined : 'rounded-xl border border-slate-200 bg-white'}
    >
      <div className="min-h-16 space-y-2 px-5 py-4 text-xs">
        <div className="flex min-h-8 items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3">
            <div className="relative flex items-center gap-1.5">
              <h3 id="material-auth-title" className="text-sm font-semibold text-slate-900">
                真人认证配置
              </h3>
              <SettingsTooltip id="material-auth-hint" label="公网回调地址要求">
                请填写由你控制的公网 HTTPS
                域名，不含路径。保存后仅对新会话生效，已有二维码仍使用原地址。
              </SettingsTooltip>
            </div>
            {form && (
              <span className="text-slate-500">
                {!form.enabled ? '已关闭' : saved?.available ? '已开启' : '暂不可用'}
              </span>
            )}
            {notice && !loadError && (
              <span role="status" className="text-slate-600">
                {notice}
              </span>
            )}
          </div>
          {form && saved ? (
            <div className="flex shrink-0 items-center gap-4">
              {!form.enabled && !dirty && (
                <button
                  type="button"
                  className={textButton}
                  aria-expanded={expanded}
                  aria-controls={expanded ? 'material-auth-address' : undefined}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? '收起 ▴' : '配置地址 ▾'}
                </button>
              )}
              <SettingsSwitch
                aria-label="启用真人认证"
                checked={form.enabled}
                aria-describedby={saved.available ? 'material-auth-hint' : 'material-auth-blocked'}
                disabled={busy || (!saved.available && !form.enabled)}
                onClick={() => edit({ enabled: !form.enabled })}
              />
            </div>
          ) : (
            !loadError && (
              <span role="status" className="text-slate-500">
                读取中…
              </span>
            )
          )}
        </div>
        {saved && !saved.available && (
          <p role="alert" id="material-auth-blocked" className="text-amber-800">
            真人认证服务尚未就绪，暂时无法启用。请检查素材服务配置后刷新。
          </p>
        )}
        {form && showAddress && (
          <form noValidate onSubmit={save} className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor="material-auth-address" className="font-medium text-slate-700">
                公网回调地址
              </label>
              <input
                id="material-auth-address"
                type="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://auth.example.com"
                value={form.address}
                title={form.address}
                required={form.enabled}
                disabled={busy}
                onChange={(event) => edit({ address: event.target.value })}
                aria-invalid={invalid}
                aria-describedby={invalid ? 'material-auth-error' : 'material-auth-hint'}
                className="min-w-0 flex-1 basis-56 truncate rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus-visible:outline-indigo-500 disabled:opacity-50 aria-invalid:border-rose-400"
              />
              {dirty && (
                <SaveActions
                  label="保存真人认证配置"
                  busy={busy}
                  saving={saving}
                  invalid={!canSave}
                  onReset={reset}
                />
              )}
            </div>
            {invalid && (
              <p id="material-auth-error" role="alert" className="text-rose-700">
                请输入有效的公网 HTTPS 域名，不含路径、账号、查询参数或片段。关闭时可清空地址。
              </p>
            )}
          </form>
        )}
        {saveError && (
          <p role="alert" className="break-words text-rose-700">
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
      </div>
    </section>
  );
}
