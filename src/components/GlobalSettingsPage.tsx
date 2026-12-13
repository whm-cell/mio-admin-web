import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ApiClientError, adminApi } from '../api';
import type { AuthSmsMode, GlobalAuthSettings, UpdateGlobalSettingsInput } from '../types';
import { CustomProviderPolicyCard } from './CustomProviderPolicyCard';
import { DramaSettingsCard } from './DramaSettingsCard';
import { MaterialAuthSettingsCard } from './MaterialAuthSettingsCard';
import { OneLinkSsoSettingsCard } from './OneLinkSsoSettingsCard';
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

const SMS_MODE_OPTIONS: { value: AuthSmsMode; label: string }[] = [
  { value: 'live', label: '真实短信验证' },
  { value: 'bypass', label: '固定 6 位验证码（测试）' },
  { value: 'disabled', label: '停用手机验证码' },
];

function SmsPolicy({
  mode,
  code,
  hasSavedCode,
  configured,
  invalid,
  disabled,
  onChange,
}: {
  mode: AuthSmsMode;
  code: string | null;
  hasSavedCode: boolean;
  configured: boolean;
  invalid: boolean;
  disabled: boolean;
  onChange: (changes: Partial<GlobalAuthSettings>) => void;
}) {
  const clear = code && (
    <button
      type="button"
      disabled={disabled}
      className={textButton}
      onClick={() => onChange({ smsBypassCode: null })}
    >
      清空
    </button>
  );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="relative flex items-center gap-1.5">
          <h3 id="sms-policy-title" className="text-sm font-semibold text-slate-900">
            手机验证码策略
          </h3>
          <SettingsTooltip id="sms-policy-help" label="手机验证码适用范围">
            适用于手机登录、补绑手机号和万联绑定已有账号。停用后，这些入口都无法使用短信验证码。
          </SettingsTooltip>
        </div>
        <div
          role="radiogroup"
          aria-labelledby="sms-policy-title"
          aria-describedby={!configured ? 'sms-credentials' : 'sms-policy-help'}
          className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-700"
        >
          {SMS_MODE_OPTIONS.map(({ value, label }) => (
            <label
              key={value}
              className="inline-flex cursor-pointer items-center gap-1.5 py-1.5 hover:text-indigo-700"
            >
              <input
                type="radio"
                name="smsMode"
                value={value}
                checked={mode === value}
                disabled={disabled}
                onChange={() => onChange({ smsMode: value })}
                className="h-4 w-4 cursor-pointer accent-indigo-600 focus-visible:outline-indigo-500"
              />
              {label}
            </label>
          ))}
        </div>
      </div>

      {!configured && (
        <p id="sms-credentials" role="alert" className="mt-1 text-xs text-amber-800">
          未配短信凭据{mode === 'live' && '，无法发送真实验证码。请先配置短信服务。'}
        </p>
      )}
      {mode === 'bypass' ? (
        <>
          <p
            id="sms-risk"
            role="alert"
            className="mt-2 text-xs font-medium leading-5 text-rose-700"
          >
            知道手机号和固定码的人就能绕过短信验证，登录或绑定他人账号。存在账号接管的高风险，仅限内部测试。
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <label htmlFor="global-settings-bypass-code" className="text-slate-700">
              固定验证码
            </label>
            <input
              id="global-settings-bypass-code"
              type="text"
              inputMode="numeric"
              maxLength={6}
              autoComplete="off"
              required
              disabled={disabled}
              value={code ?? ''}
              onChange={(event) => onChange({ smsBypassCode: event.target.value || null })}
              placeholder="6 位数字"
              aria-invalid={invalid}
              aria-describedby={invalid ? 'sms-risk sms-code-error' : 'sms-risk'}
              className="w-28 rounded-md border border-slate-300 px-3 py-1.5 tabular-nums tracking-widest focus-visible:outline-indigo-500 aria-invalid:border-rose-400"
            />
            {clear}
            {invalid && (
              <span id="sms-code-error" role="alert" className="text-rose-700">
                请输入 6 位数字
              </span>
            )}
          </div>
        </>
      ) : (
        hasSavedCode && (
          <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
            {code ? '已存固定码，当前不生效' : '保存后将清空固定码'}
            {clear}
          </div>
        )
      )}
    </>
  );
}

function LoginSettings({ refreshToken }: { refreshToken: number }) {
  const [saving, setSaving] = useState(false);
  const { saved, setSaved, loading, loadError, retry } = useSettingsRead(
    adminApi.getGlobalSettings,
    refreshToken,
    saving,
  );
  const [draft, setDraft] = useState<UpdateGlobalSettingsInput | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useSaveNotice();

  if (!saved) {
    return (
      <div className="flex min-h-28 flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs text-slate-500">
        <span className="text-sm font-semibold text-slate-900">邮箱密码登录与手机验证码</span>
        {loadError ? (
          <ReloadMessage error={loadError} busy={loading} onReload={retry} />
        ) : (
          <span role="status">读取中…</span>
        )}
      </div>
    );
  }

  const { settings, runtime } = saved;
  const auth = draft?.auth ?? settings.auth;
  const invalid = auth.smsMode === 'bypass' && !/^\d{6}$/.test(auth.smsBypassCode ?? '');
  const busy = loading || saving;
  const hasConflict = conflict || (draft !== null && draft.expectedRevision !== settings.revision);

  function edit(changes: Partial<GlobalAuthSettings>) {
    const next = { ...auth, ...changes };
    // 离开测试模式后，不把隐藏的输入作为新的固定码提交。
    if (changes.smsMode && changes.smsMode !== 'bypass' && next.smsBypassCode) {
      next.smsBypassCode = settings.auth.smsBypassCode;
    }
    const isDirty =
      next.emailPasswordEnabled !== settings.auth.emailPasswordEnabled ||
      next.smsMode !== settings.auth.smsMode ||
      next.smsBypassCode !== settings.auth.smsBypassCode;
    setDraft(
      isDirty
        ? { expectedRevision: draft?.expectedRevision ?? settings.revision, auth: next }
        : null,
    );
    setNotice(null);
    setSaveError(null);
  }

  function reset() {
    setDraft(null);
    setSaveError(null);
    setNotice(null);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || invalid || busy || hasConflict || loadError) return;
    setSaving(true);
    setSaveError(null);
    try {
      setSaved(await adminApi.updateGlobalSettings(draft));
      setDraft(null);
      setNotice('登录设置已保存');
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
    <form
      noValidate
      onSubmit={save}
      aria-label="登录设置"
      aria-busy={busy}
      className="divide-y divide-slate-200"
    >
      <div className="flex min-h-16 items-center justify-between gap-4 px-5 py-3">
        <div className="flex flex-wrap items-center gap-x-3">
          <div className="relative flex items-center gap-1.5">
            <h3 className="text-sm font-semibold text-slate-900">邮箱密码登录</h3>
            <SettingsTooltip id="email-password-help" label="邮箱密码登录规则">
              保存后立即生效，无需重启。环境变量默认
              {runtime.envEmailPasswordDefault ? '开启' : '关闭'}
              。关闭不影响已有会话、手机和微信登录。
            </SettingsTooltip>
          </div>
          <span className="text-xs text-slate-500">含注册与修改密码</span>
        </div>
        <SettingsSwitch
          aria-label="邮箱密码登录开关"
          aria-describedby="email-password-help"
          checked={auth.emailPasswordEnabled}
          disabled={busy}
          onClick={() => edit({ emailPasswordEnabled: !auth.emailPasswordEnabled })}
        />
      </div>
      <div className="min-h-16 px-5 py-4">
        <SmsPolicy
          mode={auth.smsMode}
          code={auth.smsBypassCode}
          hasSavedCode={settings.auth.smsBypassCode !== null}
          configured={runtime.smsProviderConfigured}
          invalid={invalid}
          disabled={busy}
          onChange={edit}
        />
        {(draft || saveError || notice || hasConflict || loadError) && (
          <div className="mt-2 flex min-h-7 flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs">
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
            {saveError && (
              <span role="alert" className="text-rose-700">
                {saveError}
              </span>
            )}
            {notice && !loadError && (
              <span role="status" className="text-slate-600">
                {notice}
              </span>
            )}
            {draft && (
              <SaveActions
                label="保存登录设置"
                busy={busy}
                saving={saving}
                invalid={invalid || hasConflict || Boolean(loadError)}
                onReset={reset}
              />
            )}
          </div>
        )}
      </div>
    </form>
  );
}

function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-2 text-sm font-semibold text-slate-700">{title}</h2>
      <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {children}
      </div>
    </section>
  );
}

export function GlobalSettingsPage({ onOpenRevisions }: { onOpenRevisions?: () => void } = {}) {
  const [refreshToken, setRefreshToken] = useState(0);
  return (
    <div className="max-w-4xl space-y-5 tabular-nums">
      <div className="flex items-center justify-end gap-4">
        {onOpenRevisions && (
          <button
            type="button"
            onClick={onOpenRevisions}
            className="cursor-pointer rounded text-xs text-slate-600 hover:text-indigo-700 hover:underline focus-visible:outline-indigo-500"
          >
            查看变更审计
          </button>
        )}
        <button
          type="button"
          onClick={() => setRefreshToken((value) => value + 1)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-indigo-500"
        >
          <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
          刷新全部
        </button>
      </div>
      <SettingsGroup title="登录与账号认证">
        <LoginSettings refreshToken={refreshToken} />
        <OneLinkSsoSettingsCard embedded refreshToken={refreshToken} />
      </SettingsGroup>
      <SettingsGroup title="外部接入与回调">
        <MaterialAuthSettingsCard embedded refreshToken={refreshToken} />
        <CustomProviderPolicyCard embedded refreshToken={refreshToken} />
      </SettingsGroup>
      <SettingsGroup title="业务运行限额">
        <DramaSettingsCard embedded refreshToken={refreshToken} />
      </SettingsGroup>
    </div>
  );
}
