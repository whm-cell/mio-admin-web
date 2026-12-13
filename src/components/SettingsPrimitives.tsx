import { CircleHelp } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiClientError } from '../api';

export function settingsError(error: unknown) {
  if (
    error instanceof ApiClientError &&
    (error.message === error.code || error.message.startsWith('请求失败 (HTTP'))
  ) {
    return '管理服务暂不可用，请稍后重试';
  }
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : '连接失败，请检查网络';
}

// 每项独立读。刷新时保留上次结果，写入中的项等写完再读，过期的读取不回填。
export function useSettingsRead<T>(
  read: () => Promise<T>,
  refreshToken: number,
  writing: boolean,
  describeError = settingsError,
) {
  const [saved, setSaved] = useState<T | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [completed, setCompleted] = useState<number | null>(null);
  const loading = completed !== refreshToken;
  const afterRead = useRef<(() => void) | undefined>(undefined);

  function retry(onSuccess?: () => void) {
    // 只有冲突重载成功后才丢弃旧草稿。
    afterRead.current = onSuccess;
    setCompleted(null);
  }

  useEffect(() => {
    if (!loading || writing) return;
    let active = true;
    async function load() {
      try {
        const data = await read();
        if (!active) return;
        setSaved(data);
        setLoadError(null);
        afterRead.current?.();
      } catch (err) {
        if (active) setLoadError(describeError(err));
      } finally {
        if (active) {
          afterRead.current = undefined;
          setCompleted(refreshToken);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [read, refreshToken, loading, writing, describeError]);

  return { saved, setSaved, loading, loadError, retry };
}

export function useSaveNotice() {
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  return [notice, setNotice] as const;
}

export function SettingsTooltip({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) {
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
          showHelp ? 'absolute top-full left-0 z-10 w-72 max-w-[calc(100vw-4rem)] pt-1' : 'sr-only'
        }
      >
        <span className="block rounded-lg bg-slate-900 px-3 py-2 text-xs leading-relaxed text-white shadow-lg">
          {children}
        </span>
      </span>
    </span>
  );
}

export function SettingsSwitch({
  checked,
  ...props
}: {
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby': string;
  checked: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      {...props}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:opacity-50 ${checked ? 'bg-indigo-600' : 'bg-slate-300'}`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`}
      />
    </button>
  );
}

export const textButton =
  'cursor-pointer rounded px-1 py-1 text-xs font-medium text-indigo-600 hover:text-indigo-800 focus-visible:outline-2 focus-visible:outline-indigo-500 disabled:opacity-50';

export function ReloadMessage({
  error,
  busy,
  onReload,
}: {
  error?: string | null;
  busy: boolean;
  onReload: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-2 text-xs text-rose-700 break-words"
    >
      <span>{error ?? '配置冲突，请重新加载后核对。'}</span>
      <button type="button" className={textButton} disabled={busy} onClick={() => onReload()}>
        {error ? '重试' : '重新加载最新配置'}
      </button>
    </div>
  );
}

export function SaveActions({
  label,
  busy,
  saving,
  invalid,
  onReset,
}: {
  label: string;
  busy: boolean;
  saving: boolean;
  invalid: boolean;
  onReset: () => void;
}) {
  return (
    <div className="inline-flex shrink-0 items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={onReset}
        className="cursor-pointer rounded px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-100 focus-visible:outline-indigo-500 disabled:opacity-50"
      >
        还原
      </button>
      <button
        type="submit"
        disabled={busy || invalid}
        className="grid cursor-pointer rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 focus-visible:outline-indigo-500 disabled:opacity-50"
      >
        <span className={saving ? 'invisible col-start-1 row-start-1' : undefined}>{label}</span>
        {saving && <span className="col-start-1 row-start-1">保存中…</span>}
      </button>
    </div>
  );
}
