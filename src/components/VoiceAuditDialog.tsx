import { useEffect, useState } from 'react';
import { ApiClientError } from '../api';
import { voiceLibraryApi } from '../voiceLibrary';
import type { Voice, VoiceAudit, VoiceModel } from '../voiceLibrary';
import { catalogErrorMessage } from './CreateModelModal';
import { VoiceDialog } from './VoiceDialog';
import type { DialogActions, VoiceActionProps } from './VoiceDialog';

const actionLabels: Record<string, string> = {
  'voice.create': '新增音色',
  'voice.update': '编辑音色',
  'voice.publish': '上架音色',
  'voice.unpublish': '下架音色',
  'voice.preview': '更新试听',
};

function LinkSummary({ voice }: { voice: Voice }) {
  return (
    <section className="space-y-1 rounded-lg bg-slate-50 p-3 text-slate-600">
      <p>
        存量引用 · 已关联 {voice.linkedCount} 条 · 未关联 {voice.unlinkedCount} 条
      </p>
      {voice.unlinkedCount > 0 &&
        voice.unlinkedReasons.map(({ reason, count }) => (
          <p key={reason} className="text-amber-800">
            {reason}（{count} 条）
          </p>
        ))}
    </section>
  );
}

export function VoicePublishDialog({
  voice,
  models,
  onSaved,
  ...actions
}: VoiceActionProps & { models: VoiceModel[] }) {
  const label = voice.published ? '下架' : '上架';
  const enabled = new Set(
    models.filter((model) => model.enabled).map((model) => model.catalogModelKey),
  );
  const ready = voice.models.some(({ evidence }) => evidence.trim());

  async function submit() {
    const updated = await voiceLibraryApi.update(voice.id, { published: !voice.published });
    onSaved(updated, `「${updated.name}」已${updated.published ? '上架' : '下架'}。`);
  }

  return (
    <VoiceDialog
      {...actions}
      voice={voice}
      title={`${label}音色`}
      submit={{ label: `确认${label}`, disabled: !voice.published && !ready, run: submit }}
    >
      <p className="leading-relaxed">
        {voice.published
          ? '下架后，该音色将不能用于新的配音和短样本引用。已受理的配音任务和历史作品不受影响。'
          : '用户只能在已核验且本人有权使用的型号上选择此音色。没有试听也可上架。'}
      </p>
      {!voice.published && (
        <div className="space-y-2">
          <h3 className="font-medium">适用型号与核验依据</h3>
          {voice.models.map(({ modelId, catalogModelKey, evidence }) => (
            <p key={catalogModelKey} className="break-all rounded-md border border-slate-200 p-2">
              <code className="font-medium text-slate-900">{modelId}</code>
              {!enabled.has(catalogModelKey) && (
                <span className="ml-2 text-amber-800">当前不可用</span>
              )}
              <span className="mt-1 block whitespace-pre-wrap text-slate-600">{evidence}</span>
            </p>
          ))}
          {!voice.models.some(({ catalogModelKey }) => enabled.has(catalogModelKey)) && (
            <p className="text-amber-800">当前没有启用的适用型号，上架后也暂无用户可选用。</p>
          )}
        </div>
      )}
      <LinkSummary voice={voice} />
    </VoiceDialog>
  );
}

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
  models: '型号与核验依据',
  published: '已上架',
  hasPreview: '有试听',
  hasSample: '有短样本',
  previewVersion: '试听版本',
  playbackAuthorized: '播放授权',
  generationAuthorized: '生成授权',
};

function auditValue(snapshot: unknown, key: string) {
  if (!snapshot || typeof snapshot !== 'object') return '';
  const value = (snapshot as Record<string, unknown>)[key];
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  if (key === 'tags') return value.filter((tag): tag is string => typeof tag === 'string');
  if (key !== 'models') return '';
  return value
    .map((row) =>
      row && typeof row.modelId === 'string' && typeof row.evidence === 'string'
        ? row.modelId + ' · ' + row.evidence
        : '',
    )
    .join('\n');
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
      <LinkSummary voice={voice} />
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
