import { CircleHelp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiClientError, adminApi } from '../api';
import type { CustomProviderPolicy, CustomProviderPolicyUpdate } from '../types';

const CLOSE_CONFIRMATION =
  '关闭自定义服务商入口？关闭后立即拦截新的自定义服务商请求。已在途的异步任务继续运行，已保存的配置会保留。若已开启本地回环地址访问，将一并关闭。';
const OPEN_LOOPBACK_CONFIRMATION =
  '开启本地回环地址访问？开启后，用户可访问 Mio 服务器的本机回环端口。仅建议在本机开发或私有化部署时开启，云端公网环境请勿开启。';

function requestError(error: unknown): string {
  return error instanceof Error ? error.message : '请求失败';
}

function PolicyTooltip({ id, label, children }: { id: string; label: string; children: string }) {
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    if (!showHelp) return;
    function dismissHelp(event: KeyboardEvent) {
      if (event.key === 'Escape') setShowHelp(false);
    }
    window.addEventListener('keydown', dismissHelp);
    return () => window.removeEventListener('keydown', dismissHelp);
  }, [showHelp]);

  return (
    <span
      className="inline-flex"
      onMouseEnter={() => setShowHelp(true)}
      onMouseLeave={() => setShowHelp(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        onFocus={() => setShowHelp(true)}
        onBlur={() => setShowHelp(false)}
        onClick={() => setShowHelp(true)}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-500 hover:text-indigo-600 focus-visible:outline-2 focus-visible:outline-indigo-500"
      >
        <CircleHelp aria-hidden="true" className="h-4 w-4" />
      </button>
      <span
        id={id}
        role="tooltip"
        className={
          showHelp ? 'absolute top-full left-0 z-10 w-60 max-w-[calc(100vw-3rem)] pt-1' : 'sr-only'
        }
      >
        <span className="block rounded-lg bg-slate-900 px-3 py-2 text-xs leading-relaxed text-white shadow-lg">
          {children}
        </span>
      </span>
    </span>
  );
}

function PolicySwitch({
  titleId,
  statusId,
  checked,
  disabled,
  onClick,
}: {
  titleId: string;
  statusId: string;
  checked: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-labelledby={titleId}
      aria-describedby={statusId}
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:opacity-50 ${checked ? 'bg-indigo-600' : 'bg-slate-300'}`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`}
      />
    </button>
  );
}

export function CustomProviderPolicyCard() {
  const [settings, setSettings] = useState<CustomProviderPolicy | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const current = await adminApi.getCustomProviderPolicy();
        if (active) setSettings(current);
      } catch (error) {
        if (active) setFeedback(`读取开关失败（${requestError(error)}），请刷新页面后重试。`);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  async function updatePolicy(update: Omit<CustomProviderPolicyUpdate, 'expectedRevision'>) {
    if (!settings || saving) return;
    if (!update.enabled && !window.confirm(CLOSE_CONFIRMATION)) return;
    if (update.allowLoopback === true && !window.confirm(OPEN_LOOPBACK_CONFIRMATION)) return;
    setSaving(true);
    setFeedback(null);
    try {
      setSettings(
        await adminApi.updateCustomProviderPolicy({
          expectedRevision: settings.revision,
          ...update,
        }),
      );
    } catch (error) {
      if (error instanceof ApiClientError && error.code === 'SETTINGS_CONFLICT') {
        setFeedback('开关配置已被更新，正在刷新当前状态…');
        try {
          setSettings(await adminApi.getCustomProviderPolicy());
          setFeedback('开关状态已刷新，请核对后重试。');
        } catch (refreshError) {
          setSettings(null);
          setFeedback(`刷新开关失败（${requestError(refreshError)}），请刷新页面后重试。`);
        }
      } else {
        setFeedback(`更新开关失败（${requestError(error)}），请重试。`);
      }
    } finally {
      setSaving(false);
    }
  }

  const status = saving
    ? '正在更新开关…'
    : settings === null
      ? '正在读取开关状态…'
      : settings.enabled
        ? '已开启 · 用户可以添加并使用自定义服务商'
        : '已关闭 · 拦截新的自定义服务商请求';

  return (
    <section
      aria-labelledby="custom-provider-policy-title"
      className="rounded-xl border border-slate-200 bg-white"
    >
      <div className="flex min-h-[74px] items-center justify-between gap-4 px-5 py-3">
        <div className="min-w-0">
          <div className="relative flex items-center gap-1.5">
            <h3 id="custom-provider-policy-title" className="text-sm font-semibold text-slate-900">
              自定义服务商入口
            </h3>
            <PolicyTooltip id="custom-provider-protocol-help" label="支持的接口协议">
              支持 OpenAI Chat Completions、Anthropic Messages 和 OpenAI Responses。
            </PolicyTooltip>
          </div>
          <p
            id="custom-provider-policy-status"
            role="status"
            className={`text-xs leading-5 ${feedback && !saving ? 'text-slate-700' : 'text-slate-500'}`}
          >
            {feedback ?? status}
          </p>
        </div>
        {settings ? (
          <PolicySwitch
            titleId="custom-provider-policy-title"
            statusId="custom-provider-policy-status"
            checked={settings.enabled}
            disabled={saving}
            onClick={() => void updatePolicy({ enabled: !settings.enabled })}
          />
        ) : (
          <span aria-hidden="true" className="h-6 w-11 shrink-0 rounded-full bg-slate-100" />
        )}
      </div>
      {settings?.enabled && (
        <div className="flex items-center justify-between gap-4 border-t border-slate-200 px-5 py-3">
          <div className="min-w-0">
            <div className="relative flex items-center gap-1.5">
              <h4
                id="custom-provider-loopback-title"
                className="text-sm font-semibold text-slate-900"
              >
                允许本地回环地址（127.0.0.1 / localhost）
              </h4>
              <PolicyTooltip id="custom-provider-loopback-help" label="本地回环地址说明">
                仅放行运行 Mio 服务所在机器的 127.0.0.1 / localhost /
                ::1，仍拦截内网私网与云元数据；云端公网部署请保持关闭。
              </PolicyTooltip>
            </div>
            <p
              id="custom-provider-loopback-status"
              role="status"
              className="text-xs leading-5 text-slate-500"
            >
              {settings.allowLoopback
                ? '已开启 · 允许连接本机回环地址'
                : '已关闭 · 仅允许公网 HTTP/HTTPS 地址'}
            </p>
          </div>
          <PolicySwitch
            titleId="custom-provider-loopback-title"
            statusId="custom-provider-loopback-status"
            checked={settings.allowLoopback}
            disabled={saving}
            onClick={() =>
              void updatePolicy({ enabled: true, allowLoopback: !settings.allowLoopback })
            }
          />
        </div>
      )}
    </section>
  );
}
