import { useEffect, useState } from 'react';
import { ApiClientError } from '../api';
import { voiceLibraryApi } from '../voiceLibrary';
import type { Voice, VoiceAudit } from '../voiceLibrary';
import { catalogErrorMessage } from './CreateModelModal';
import { VoiceDialog } from './VoiceDialog';
import type { DialogActions } from './VoiceDialog';

const actionLabels: Record<string, string> = {
  'voice.create': '新增音色',
  'voice.update': '编辑音色',
  'voice.publish': '上架音色',
  'voice.unpublish': '下架音色',
  'voice.preview': '更新试听',
};

const auditLabels = {
  upstreamId: '上游 ID',
  name: '名称',
  language: '语言',
  accent: '口音',
  gender: '性别',
  age: '年龄',
  style: '风格',
  description: '描述',
  tags: '标签',
  published: '已上架',
  hasPreview: '有试听',
  hasSample: '有短样本',
  previewVersion: '试听版本',
};

function auditValue(snapshot: unknown, key: string) {
  if (!snapshot || typeof snapshot !== 'object') return '';
  const value = (snapshot as Record<string, unknown>)[key];
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'string') return value;
  if (key === 'tags' && Array.isArray(value))
    return value.filter((tag): tag is string => typeof tag === 'string');
  return '';
}

function AuditValue({ value }: { value: string | string[] }) {
  if (!Array.isArray(value)) return value || '—';
  if (!value.length) return '—';
  return (
    <ul className="flex flex-wrap gap-1">
      {value.map((tag, index) => (
        <li key={index} className="rounded bg-slate-100 px-1.5 py-0.5">
          {tag}
        </li>
      ))}
    </ul>
  );
}

function AuditChanges({ before, after }: Pick<VoiceAudit, 'before' | 'after'>) {
  const fields = Object.entries(auditLabels)
    .map(([key, label]) => ({
      label,
      previous: auditValue(before, key),
      next: auditValue(after, key),
    }))
    .filter(({ previous, next }) => JSON.stringify(previous) !== JSON.stringify(next));
  if (!fields.length) return <p className="mt-2 text-slate-500">没有可显示的字段变化</p>;
  return (
    <table className="mt-3 w-full table-fixed text-left text-[11px]">
      <thead className="bg-slate-50 text-slate-500">
        <tr>
          <th scope="col" className="w-20 p-2 font-medium">
            变更项
          </th>
          <th scope="col" className="p-2 font-medium">
            变更前
          </th>
          <th scope="col" className="p-2 font-medium">
            变更后
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 break-all whitespace-pre-wrap">
        {fields.map(({ label, previous, next }) => (
          <tr key={label} className="align-top">
            <th scope="row" className="p-2 font-medium">
              {label}
            </th>
            <td className="p-2 text-slate-500">
              <AuditValue value={previous} />
            </td>
            <td className="p-2">
              <AuditValue value={next} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function VoiceAuditDialog({
  voice,
  onClose,
  onSessionExpired,
}: DialogActions & { voice: Voice }) {
  const [items, setItems] = useState<VoiceAudit[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    voiceLibraryApi
      .audit(voice.id)
      .then((result) => {
        if (active) setItems(result.items);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) onSessionExpired();
        setError(catalogErrorMessage(err, '无法加载变更记录，请重试。'));
      });
    return () => {
      active = false;
    };
  }, [voice.id, onSessionExpired]);

  return (
    <VoiceDialog
      title="变更记录"
      voice={voice}
      onClose={onClose}
      onSessionExpired={onSessionExpired}
    >
      {error && (
        <p role="alert" className="text-rose-700">
          {error}
        </p>
      )}
      {!items && !error && <p role="status">正在加载变更记录…</p>}
      {items?.length === 0 && <p>暂无变更记录</p>}
      {items?.map(({ action, actorName, createdAt, before, after }, index) => (
        <details
          key={`${createdAt}-${index}`}
          className="rounded-lg border border-slate-200 p-3"
          open={index === 0}
        >
          <summary className="cursor-pointer break-all">
            <span className="font-medium text-slate-900">{actionLabels[action] ?? action}</span>
            <span className="mx-2">{actorName}</span>
            <time dateTime={createdAt} className="text-slate-500">
              {new Date(createdAt).toLocaleString()}
            </time>
          </summary>
          <AuditChanges before={before} after={after} />
        </details>
      ))}
    </VoiceDialog>
  );
}
