import { useState } from 'react';
import { ApiClientError, adminApi } from '../api';
import type { CustomProviderPolicyUpdate } from '../types';
import {
  SettingsSwitch as PolicySwitch,
  SettingsTooltip as PolicyTooltip,
  settingsError,
  textButton,
  useSettingsRead,
} from './SettingsPrimitives';

const CLOSE_CONFIRMATION =
  '关闭自定义服务商入口？关闭后立即拦截新的自定义服务商请求。已在途的异步任务继续运行，已保存的配置会保留。若已开启本地回环地址访问，将一并关闭。';
const OPEN_LOOPBACK_CONFIRMATION =
  '开启本地回环地址访问？开启后，用户可访问 Mio 服务器的本机回环端口。仅建议在本机开发或私有化部署时开启，云端公网环境请勿开启。';

export function CustomProviderPolicyCard({
  embedded = false,
  refreshToken = 0,
}: { embedded?: boolean; refreshToken?: number } = {}) {
  const [saving, setSaving] = useState(false);
  const {
    saved: settings,
    setSaved: setSettings,
    loading,
    loadError,
    retry,
  } = useSettingsRead(adminApi.getCustomProviderPolicy, refreshToken, saving);
  const [feedback, setFeedback] = useState<string | null>(null);
  const busy = saving || loading;
  const disabled = busy || Boolean(loadError);

  async function updatePolicy(update: Omit<CustomProviderPolicyUpdate, 'expectedRevision'>) {
    if (!settings || disabled) return;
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
        retry(() => setFeedback('开关状态已刷新，请核对后重试。'));
      } else {
        setFeedback(`更新开关失败（${settingsError(error)}），请重试。`);
      }
    } finally {
      setSaving(false);
    }
  }

  const status = saving
    ? '正在更新开关…'
    : loading
      ? '正在读取开关状态…'
      : (feedback ??
        (settings?.enabled
          ? '已开启 · 用户可以添加并使用自定义服务商'
          : '已关闭 · 拦截新的自定义服务商请求'));

  return (
    <section
      aria-labelledby="custom-provider-policy-title"
      aria-busy={busy}
      className={embedded ? undefined : 'rounded-xl border border-slate-200 bg-white'}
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
            className={`text-xs leading-5 break-words ${loadError ? 'text-rose-700' : 'text-slate-500'}`}
          >
            {loadError ? (
              <>
                {settings ? '刷新开关失败' : '读取开关失败'}（{loadError}）
                <button
                  type="button"
                  className={textButton}
                  disabled={busy}
                  onClick={() => retry()}
                >
                  重试
                </button>
              </>
            ) : (
              status
            )}
          </p>
        </div>
        {settings ? (
          <PolicySwitch
            aria-labelledby="custom-provider-policy-title"
            aria-describedby="custom-provider-policy-status"
            checked={settings.enabled}
            disabled={disabled}
            onClick={() => void updatePolicy({ enabled: !settings.enabled })}
          />
        ) : null}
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
            aria-labelledby="custom-provider-loopback-title"
            aria-describedby="custom-provider-loopback-status"
            checked={settings.allowLoopback}
            disabled={disabled}
            onClick={() =>
              void updatePolicy({ enabled: true, allowLoopback: !settings.allowLoopback })
            }
          />
        </div>
      )}
    </section>
  );
}
