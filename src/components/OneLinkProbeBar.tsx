import { KeyRound, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { adminApi, CODE_LABELS } from '../api';
import type { DiscoveryResult, ProbeStatus } from '../types';
import { catalogErrorMessage } from './CreateModelModal';

export type ProbeInfo = Pick<
  ProbeStatus,
  | 'hasSavedKey'
  | 'maskedHint'
  | 'lastProbedAt'
  | 'lastProbeStatus'
  | 'lastProbeCount'
  | 'lastProbeError'
>;

function probeFailureReason(code: string | null): string {
  if (!code?.trim()) return '上游服务异常';
  return Object.hasOwn(CODE_LABELS, code) ? CODE_LABELS[code]! : code;
}

function recentProbeSummary(probe: ProbeInfo | null): string {
  if (!probe?.lastProbedAt) {
    return probe?.hasSavedKey ? '已保存探测 Key，尚未同步' : '未配置探测 Key';
  }
  const time = new Date(probe.lastProbedAt).toLocaleString('zh-CN');
  if (probe.lastProbeStatus === 'connected') {
    return `最近同步 ${time} · ${probe.lastProbeCount ?? 0} 个模型`;
  }
  if (probe.lastProbeStatus === 'failed') {
    return `最近同步失败 (${time}) · ${probeFailureReason(probe.lastProbeError)}`;
  }
  return `最近同步 ${time}`;
}

interface OneLinkProbeBarProps {
  probe: ProbeInfo | null;
  statusError: string | null;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onDiscovered: (result: DiscoveryResult) => void;
  onCleared: () => void;
  onProbeError: (message: string) => void;
  onRefreshProbeStatus: () => void;
}

const buttonClass =
  'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 enabled:cursor-pointer disabled:opacity-50';

export function OneLinkProbeBar({
  probe,
  statusError,
  busy,
  onBusyChange,
  onDiscovered,
  onCleared,
  onProbeError,
  onRefreshProbeStatus,
}: OneLinkProbeBarProps) {
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [saveKey, setSaveKey] = useState(false);

  const summary = recentProbeSummary(probe);

  async function runDiscover(payload: { apiKey?: string; saveKey?: boolean }) {
    if (busy) return;
    onBusyChange(true);
    try {
      const result = await adminApi.discoverOneLink(payload);
      if (result.status !== 'connected') {
        onProbeError(`OneLink 同步失败：${probeFailureReason(result.error)}`);
        onRefreshProbeStatus();
        return;
      }
      setApiKey('');
      setShowKeyForm(false);
      onDiscovered(result);
    } catch (err) {
      onProbeError(catalogErrorMessage(err, 'OneLink 同步请求失败'));
    } finally {
      onBusyChange(false);
    }
  }

  async function handleClearKey() {
    if (busy) return;
    onBusyChange(true);
    try {
      await adminApi.clearProbeKey();
      setShowKeyForm(false);
      onCleared();
    } catch (err) {
      onProbeError(catalogErrorMessage(err, '清除探测 Key 失败'));
    } finally {
      onBusyChange(false);
    }
  }

  async function handleSubmitNewKey(event: FormEvent) {
    event.preventDefault();
    if (!apiKey.trim() || busy) return;
    await runDiscover({ apiKey: apiKey.trim(), saveKey });
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-medium text-slate-800 shrink-0">OneLink 同步</span>
          <span
            title={probe?.maskedHint ? `已存 Key：${probe.maskedHint}` : summary}
            className={`truncate tabular-nums ${
              probe?.lastProbeStatus === 'failed' ? 'text-rose-700' : 'text-slate-500'
            }`}
          >
            {summary}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {probe?.hasSavedKey && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runDiscover({})}
              className={buttonClass}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
              刷新同步
            </button>
          )}
          <button
            type="button"
            aria-expanded={showKeyForm}
            disabled={busy}
            onClick={() => setShowKeyForm((prev) => !prev)}
            className={buttonClass}
          >
            <KeyRound className="h-3.5 w-3.5" />
            {probe?.hasSavedKey ? '更换 Key' : '输入 Key 探测'}
          </button>
        </div>
      </div>

      {statusError && (
        <p role="alert" className="text-rose-700">
          {statusError}
        </p>
      )}

      {showKeyForm && (
        <form
          onSubmit={(event) => void handleSubmitNewKey(event)}
          className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100"
        >
          <input
            type="password"
            aria-label="OneLink API Key"
            placeholder="输入 OneLink API Key"
            autoComplete="off"
            value={apiKey}
            disabled={busy}
            onChange={(event) => setApiKey(event.target.value)}
            className="min-w-52 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs outline-none focus:border-indigo-500"
          />
          <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={saveKey}
              disabled={busy}
              onChange={(event) => setSaveKey(event.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            加密保存
          </label>
          <button
            type="submit"
            disabled={busy || !apiKey.trim()}
            className="rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 px-3 py-1 text-xs font-medium text-white cursor-pointer"
          >
            {busy ? '同步中…' : '开始探测'}
          </button>
          {probe?.hasSavedKey && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleClearKey()}
              className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              清除已存 Key
            </button>
          )}
        </form>
      )}
    </section>
  );
}
