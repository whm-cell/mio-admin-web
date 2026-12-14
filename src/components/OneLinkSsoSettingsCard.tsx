import { useState } from 'react';
import type { FormEvent } from 'react';
import { ApiClientError, CODE_LABELS, adminApi } from '../api';
import type {
  AdminOneLinkSsoView,
  OneLinkSsoRegistrationStatus,
  RegisterOneLinkSsoResponse,
  UpdateAdminOneLinkSsoInput,
} from '../types';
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

export interface RegisterFeedback {
  tone: 'success' | 'info' | 'warning' | 'error';
  title: string;
  detail: string;
  traceId: string | null;
}

export function getRegistrationStatusBadge(status: OneLinkSsoRegistrationStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'registered':
      return { label: '已注册', className: 'text-slate-500' };
    case 'trusted_existing':
      return { label: '已确认可信(362)', className: 'text-slate-500' };
    default:
      return { label: '未注册', className: 'text-slate-500' };
  }
}

export function validateExpectedClientId(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  if (trimmed.toLowerCase() === 'routerclientid') {
    return '禁止填写 routerClientId（上游网关保留标识），请留空或填写有效应用 clientId';
  }
  if (/\s/.test(trimmed)) {
    return '期望 clientId 不能包含空白字符';
  }
  if (trimmed.length > 128) {
    return '期望 clientId 长度不能超过 128 个字符';
  }
  return null;
}

export function shouldPreserveDraftAfterRegister(
  previousRevision: number,
  res: RegisterOneLinkSsoResponse,
): boolean {
  return (
    (res.outcome === 'rejected' || res.outcome === 'failed') &&
    res.config.revision === previousRevision
  );
}

export function formatRegisterOutcomeFeedback(res: RegisterOneLinkSsoResponse): RegisterFeedback {
  const codeLabel = res.errorCode ? CODE_LABELS[res.errorCode] : null;

  switch (res.outcome) {
    case 'registered':
      return {
        tone: 'success',
        title: '注册成功',
        detail: '已保存万联客户端标识。',
        traceId: res.traceId ?? res.config.lastRegisterTraceId,
      };
    case 'already_exists_trusted':
      return {
        tone: 'info',
        title: '已确认现有客户端',
        detail: '万联上游已存在同名客户端，已确认为可信。可填写期望回调 clientId 校验身份。',
        traceId: res.traceId ?? res.config.lastRegisterTraceId,
      };
    case 'rejected': {
      const codePart = res.upstreamCode !== null ? `上游 ${res.upstreamCode}` : '上游拒绝';
      return {
        tone: 'warning',
        title: `万联上游拒绝注册（${codePart}）`,
        detail: codeLabel ?? '请核对客户端名称和万联注册模板后重试。',
        traceId: res.traceId,
      };
    }
    case 'failed': {
      return {
        tone: 'error',
        title: '万联客户端注册失败',
        detail: codeLabel ?? '调用万联注册接口失败，请结合 traceId 与后端日志排查。',
        traceId: res.traceId,
      };
    }
  }
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('zh-CN');
}

function ExpectedClientIdField({
  value,
  error,
  disabled,
  onChange,
}: {
  value: string;
  error: string | null;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative flex items-center gap-1">
        <label htmlFor="onelink-sso-expected-client-id" className="font-medium text-slate-700">
          期望回调 clientId（可选）
        </label>
        <SettingsTooltip id="onelink-client-hint" label="期望回调标识规则">
          留空兼容 miioo 和 miiooClientId。不能使用网关保留标识 routerClientId。
        </SettingsTooltip>
      </div>
      <input
        id="onelink-sso-expected-client-id"
        type="text"
        autoComplete="off"
        value={value}
        title={value}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? 'onelink-client-error' : 'onelink-client-hint'}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 basis-60 truncate rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus-visible:outline-indigo-500 disabled:opacity-50 aria-invalid:border-rose-400"
      />
      {error && (
        <p id="onelink-client-error" role="alert" className="w-full text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}

const verificationModes = {
  strict: { label: '严格关闭保护（strict）', description: 'onelink-sso-strict' },
  introspect: { label: '在线验真（introspect）', description: null },
  local_unverified: { label: '本地未验签（local_unverified）', description: 'onelink-sso-risk' },
};

function RegistrationDetails({ config, runtime }: AdminOneLinkSsoView) {
  const messages: Record<string, string> = {
    registered: '注册成功',
    already_exists_trusted: '已确认同名客户端可信',
    trusted_existing: '已确认同名客户端可信',
    rejected: '注册被拒绝',
    failed: '注册失败',
  };
  const message = config.lastRegisterMessage;
  const fields = [
    ['令牌验真', verificationModes[runtime.tokenVerificationMode].label],
    ['authorizeOrigin', runtime.authorizeOrigin ?? '未配置'],
    ['registerOrigin', runtime.registerOrigin ?? '未配置'],
    ['callbackUrl', runtime.callbackUrl ?? '未配置'],
    ['加密密钥', runtime.hasEncryptionKey ? '已配置' : '未配置'],
    ['clientName', config.clientName || '—'],
    ['clientId', config.clientId ?? '尚未获取'],
    [
      '最近注册返回码 / 时间',
      `${config.lastRegisterCode ?? '—'} · ${formatDateTime(config.lastRegisteredAt)}`,
    ],
    ['traceId', config.lastRegisterTraceId ?? '—'],
    ['最近注册说明', message ? (messages[message] ?? CODE_LABELS[message] ?? message) : '—'],
  ];
  return (
    <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 leading-5 tabular-nums">
      {fields.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-slate-500">{label}</dt>
          <dd className="min-w-0 truncate text-slate-700" title={value}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function RegistrationResult({ feedback }: { feedback: RegisterFeedback }) {
  const color =
    feedback.tone === 'error'
      ? 'text-rose-700'
      : feedback.tone === 'warning'
        ? 'text-amber-800'
        : 'text-slate-700';
  return (
    <div role="status" className={`min-w-0 break-words leading-5 ${color}`}>
      <strong className="font-medium">{feedback.title}</strong> {feedback.detail}
      {feedback.traceId && (
        <div title={feedback.traceId} className="truncate tabular-nums">
          traceId · {feedback.traceId}
        </div>
      )}
    </div>
  );
}

export function OneLinkSsoSettingsCard({
  embedded = false,
  refreshToken = 0,
}: { embedded?: boolean; refreshToken?: number } = {}) {
  const [saving, setSaving] = useState(false);
  const [registering, setRegistering] = useState(false);
  const { saved, setSaved, loading, loadError, retry } = useSettingsRead(
    adminApi.getOneLinkSso,
    refreshToken,
    saving || registering,
  );
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<UpdateAdminOneLinkSsoInput | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useSaveNotice();
  const [feedback, setFeedback] = useState<RegisterFeedback | null>(null);

  const config = saved?.config;
  const runtime = saved?.runtime;
  const enabled = draft?.enabled ?? config?.enabled ?? false;
  const input = (draft ? draft.expectedClientId : config?.expectedClientId) ?? '';
  const expectedClientId = input.trim() || null;
  const validation = validateExpectedClientId(input);
  const busy = loading || saving || registering;
  const dirty = Boolean(
    config && (enabled !== config.enabled || expectedClientId !== config.expectedClientId),
  );
  const hasConflict = conflict || (dirty && draft?.expectedRevision !== config?.revision);
  const canSave = dirty && !validation && !busy && !hasConflict && !loadError;

  function edit(nextEnabled: boolean, nextId: string) {
    if (!config) return;
    const changed =
      nextEnabled !== config.enabled || (nextId.trim() || null) !== config.expectedClientId;
    setDraft(
      changed
        ? {
            expectedRevision: draft?.expectedRevision ?? config.revision,
            enabled: nextEnabled,
            expectedClientId: nextId,
          }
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
    if (!draft || !canSave) return;
    setSaving(true);
    setSaveError(null);
    try {
      setSaved(await adminApi.updateOneLinkSso({ ...draft, expectedClientId }));
      setDraft(null);
      setNotice('万联 SSO 配置已保存');
    } catch (err) {
      setExpanded(true);
      if (err instanceof ApiClientError && err.code === 'SETTINGS_CONFLICT') {
        setConflict(true);
      } else {
        setSaveError(settingsError(err));
      }
    } finally {
      setSaving(false);
    }
  }

  async function register() {
    if (!config || !runtime?.configured || busy || loadError || hasConflict) return;
    setRegistering(true);
    setFeedback(null);
    setSaveError(null);
    setNotice(null);
    try {
      const res = await adminApi.registerOneLinkSso();
      setSaved(res);
      if (!shouldPreserveDraftAfterRegister(config.revision, res)) setDraft(null);
      setFeedback(formatRegisterOutcomeFeedback(res));
    } catch (err) {
      setFeedback({
        tone: 'error',
        title: '发起万联客户端注册失败',
        detail: settingsError(err),
        traceId: null,
      });
    } finally {
      setRegistering(false);
      setExpanded(true);
    }
  }

  return (
    <section
      aria-labelledby="onelink-sso-title"
      aria-busy={busy}
      className={embedded ? undefined : 'rounded-xl border border-slate-200 bg-white'}
    >
      <form noValidate onSubmit={save} className="min-h-16 space-y-2 px-5 py-4 text-xs">
        <div className="flex min-h-8 items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3">
            <div className="relative flex items-center gap-1.5">
              <h3 id="onelink-sso-title" className="text-sm font-semibold text-slate-900">
                万联单点登录（OneLink SSO）
              </h3>
              <SettingsTooltip id="onelink-sso-help" label="万联单点登录规则">
                保存后立即生效。关闭后，用户无法通过万联登录或绑定账号。
              </SettingsTooltip>
            </div>
            {config && (
              <span className="text-slate-500">
                {config.registrationStatus === 'trusted_existing'
                  ? '已确认可信'
                  : getRegistrationStatusBadge(config.registrationStatus).label}
              </span>
            )}
            {notice && !loadError && (
              <span role="status" className="text-slate-600">
                {notice}
              </span>
            )}
          </div>
          {runtime ? (
            <div className="flex shrink-0 items-center gap-4">
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={expanded ? 'onelink-sso-details' : undefined}
                onClick={() => setExpanded(!expanded)}
                className={textButton}
              >
                {expanded ? '收起 ▴' : '详情 ▾'}
              </button>
              <SettingsSwitch
                aria-label="万联单点登录开关"
                checked={enabled}
                aria-describedby={[
                  runtime.configured ? 'onelink-sso-help' : 'onelink-sso-blocked',
                  verificationModes[runtime.tokenVerificationMode].description,
                ]
                  .filter(Boolean)
                  .join(' ')}
                disabled={!runtime.configured || busy}
                onClick={() => edit(!enabled, input)}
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
        {runtime && !runtime.configured && (
          <p id="onelink-sso-blocked" role="alert" className="text-amber-800">
            万联登录服务尚未配置完成，暂时无法切换登录开关或注册客户端。
          </p>
        )}
        {runtime?.tokenVerificationMode === 'strict' && (
          <p id="onelink-sso-strict" role="status" className="text-amber-800">
            当前为严格关闭保护（strict）。配置在线验真（introspect）前，万联回调会拒绝所有令牌。
          </p>
        )}
        {runtime?.tokenVerificationMode === 'local_unverified' && (
          <p id="onelink-sso-risk" role="alert" className="text-amber-800">
            当前未验证登录凭证的签名，存在联调风险。仅限在受控环境中使用。
          </p>
        )}
        {(dirty || hasConflict || loadError || saveError) && (
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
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
                    setFeedback(null);
                  })
                }
              />
            )}
            {saveError && (
              <span role="alert" className="break-words text-rose-700">
                {saveError}
              </span>
            )}
            {!expanded && validation && (
              <span role="alert" className="text-rose-700">
                {validation}
              </span>
            )}
            {dirty && (
              <SaveActions
                label="保存万联 SSO 配置"
                busy={busy}
                saving={saving}
                invalid={!canSave}
                onReset={reset}
              />
            )}
          </div>
        )}
        {saved && expanded && (
          <div id="onelink-sso-details" className="min-w-0 space-y-3 pt-1">
            <ExpectedClientIdField
              value={input}
              error={validation}
              disabled={busy}
              onChange={(next) => edit(enabled, next)}
            />
            <RegistrationDetails config={saved.config} runtime={saved.runtime} />
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={busy || !saved.runtime.configured || hasConflict || Boolean(loadError)}
                className="shrink-0 cursor-pointer rounded-md border border-slate-200 px-3 py-1.5 font-medium text-indigo-700 hover:bg-indigo-50 focus-visible:outline-indigo-500 disabled:opacity-50"
                onClick={() => void register()}
              >
                {registering ? '正在注册…' : '注册万联客户端'}
              </button>
              {feedback && <RegistrationResult feedback={feedback} />}
            </div>
          </div>
        )}
      </form>
    </section>
  );
}
