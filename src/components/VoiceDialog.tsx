import { X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ApiClientError } from '../api';
import type { Voice } from '../voiceLibrary';
import { catalogErrorMessage, useCatalogDialog } from './CreateModelModal';

export const voiceField =
  'min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 [&[readonly]]:bg-slate-50';
export const voiceButton =
  'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-default disabled:opacity-50';
export const voicePrimary =
  'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-3 py-2 font-medium text-white hover:bg-indigo-700 disabled:cursor-default disabled:opacity-50';

export interface DialogActions {
  onClose: () => void;
  onSessionExpired: () => void;
}

export interface VoiceActionProps extends DialogActions {
  voice: Voice;
  onSaved: (voice: Voice, notice: string) => void;
}

interface DialogProps extends DialogActions {
  title: string;
  voice?: Voice | null;
  children: ReactNode;
  submit?: {
    label: string;
    disabled?: boolean;
    run: () => Promise<void>;
  };
}

export function VoiceDialog({
  title,
  voice,
  children,
  submit,
  onClose,
  onSessionExpired,
}: DialogProps) {
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dialog = useCatalogDialog(
    'voice-title',
    onClose,
    saving,
    'max-w-2xl text-slate-700 open:flex open:flex-col',
  );

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!submit || submit.disabled || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      await submit.run();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) onSessionExpired();
      setError(catalogErrorMessage(err, '未收到操作结果，请刷新音色库核对。'));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <dialog {...dialog}>
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="voice-title" className="text-base font-semibold text-slate-900">
            {title}
          </h2>
          {voice && (
            <p className="mt-1 break-all text-slate-600">
              {voice.name} <code className="ml-1 text-slate-500">{voice.upstreamId}</code>
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          aria-label="关闭"
          className="cursor-pointer rounded-md p-1.5 text-slate-400 hover:bg-slate-50 hover:text-slate-700"
        >
          <X className="size-4" />
        </button>
      </header>
      <form className="flex min-h-0 flex-col" onSubmit={save} onChange={() => setError('')}>
        <div className="-mx-1 min-h-0 overflow-y-auto p-1">
          <fieldset className="min-w-0 space-y-4" disabled={saving}>
            {children}
          </fieldset>
        </div>
        {error && (
          <p role="alert" className="mt-4 rounded-md bg-rose-50 p-3 text-rose-700">
            {error}
          </p>
        )}
        <footer className="mt-4 flex shrink-0 justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" className={voiceButton} disabled={saving} onClick={onClose}>
            {submit ? '取消' : '关闭'}
          </button>
          {submit && (
            <button type="submit" className={voicePrimary} disabled={saving || !!submit.disabled}>
              {saving ? '提交中…' : submit.label}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}
