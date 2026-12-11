import { X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { adminApi, ApiClientError } from '../api';
import type { AnnouncementInput } from '../api';
import type { AdminAnnouncement } from '../types';

function localDate(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 23);
}

interface Props {
  source: AdminAnnouncement | null;
  onClose: () => void;
  onSaved: () => void;
  onSessionExpired: () => void;
}

export function AnnouncementFormModal({ source, onClose, onSaved, onSessionExpired }: Props) {
  const [title, setTitle] = useState(source?.title ?? '');
  const [body, setBody] = useState(source?.body ?? '');
  const [enabled, setEnabled] = useState(source?.enabled ?? true);
  const [popup, setPopup] = useState(source?.popup ?? false);
  const [effectiveAt, setEffectiveAt] = useState(() => localDate(source?.effectiveAt ?? null));
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const titleLength = Array.from(title).length;
  const bodyLength = Array.from(body).length;
  const valid = titleLength >= 1 && titleLength <= 200 && bodyLength >= 1 && bodyLength <= 16000;
  const changed =
    !source ||
    title !== source.title ||
    body !== source.body ||
    enabled !== source.enabled ||
    popup !== source.popup ||
    effectiveAt !== localDate(source.effectiveAt);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || !changed || pending.current) return;
    setError(null);
    const payload: AnnouncementInput = { title, body, enabled, popup, effectiveAt: null };
    if (effectiveAt) {
      const date = new Date(effectiveAt);
      if (!Number.isFinite(date.getTime())) {
        setError('请输入有效的生效时间');
        return;
      }
      payload.effectiveAt = date.toISOString();
    }
    pending.current = true;
    setSaving(true);
    try {
      if (source) {
        const patch: Partial<AnnouncementInput> = {};
        if (title !== source.title) patch.title = title;
        if (body !== source.body) patch.body = body;
        if (enabled !== source.enabled) patch.enabled = enabled;
        if (popup !== source.popup) patch.popup = popup;
        // Compare the local input baseline before conversion so untouched precision is preserved.
        if (effectiveAt !== localDate(source.effectiveAt)) patch.effectiveAt = payload.effectiveAt;
        await adminApi.updateAnnouncement(source.id, patch);
      } else {
        await adminApi.createAnnouncement(payload);
      }
      onSaved();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) onSessionExpired();
      setError(err instanceof Error ? err.message : '保存系统通知失败，请重试');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="announcement-form-title"
        className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6"
      >
        <div className="flex justify-between items-center mb-5">
          <h2 id="announcement-form-title" className="text-sm font-semibold text-slate-900">
            {source ? '编辑通知' : '新建通知'}
          </h2>
          <button
            type="button"
            aria-label="关闭"
            disabled={saving}
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={submit} className="space-y-4 text-xs text-slate-700">
          <label className="block" htmlFor="announcement-title">
            标题（{titleLength} / 1–200 字）
          </label>
          <input
            id="announcement-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={saving}
            className="w-full border border-slate-200 rounded-lg p-2"
          />
          <label className="block" htmlFor="announcement-body">
            正文（{bodyLength} / 1–16000 字）
          </label>
          <textarea
            id="announcement-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            disabled={saving}
            rows={8}
            className="w-full border border-slate-200 rounded-lg p-2 whitespace-pre-wrap"
          />
          <label className="flex gap-2">
            <input
              type="checkbox"
              checked={enabled}
              disabled={saving}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            启用通知
          </label>
          <label className="flex gap-2">
            <input
              type="checkbox"
              checked={popup}
              disabled={saving}
              onChange={(e) => setPopup(e.target.checked)}
            />
            弹窗展示
          </label>
          <label htmlFor="announcement-effective" className="block">
            生效时间（留空立即生效）
          </label>
          <input
            id="announcement-effective"
            type="datetime-local"
            step="0.001"
            value={effectiveAt}
            disabled={saving}
            onChange={(e) => setEffectiveAt(e.target.value)}
            className="border border-slate-200 rounded-lg p-2"
          />
          {error && (
            <p role="alert" className="text-rose-600">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-3 py-2 rounded-lg border border-slate-200 disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving || !valid || !changed}
              className="px-3 py-2 rounded-lg bg-indigo-600 text-white disabled:opacity-50"
            >
              {saving ? '保存中…' : source ? '保存修改' : '保存草稿'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
