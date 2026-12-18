import { useState } from 'react';
import { voiceLibraryApi } from '../voiceLibrary';
import type { Voice, VoicePatch } from '../voiceLibrary';
import { VoiceDialog, voiceField } from './VoiceDialog';
import type { VoiceActionProps } from './VoiceDialog';

const categories = [
  ['language', '语言'],
  ['accent', '口音'],
  ['gender', '性别'],
  ['age', '年龄'],
  ['style', '风格'],
] as const;

interface EditorProps extends Omit<VoiceActionProps, 'voice'> {
  voice: Voice | null;
}

export function VoiceEditor({ voice, onSaved, ...actions }: EditorProps) {
  const [upstream, setUpstream] = useState(voice?.upstreamId ?? '');
  const [title, setTitle] = useState(voice?.name ?? '');
  const [metadata, setMetadata] = useState({
    language: voice?.language ?? '',
    accent: voice?.accent ?? '',
    gender: voice?.gender ?? '',
    age: voice?.age ?? '',
    style: voice?.style ?? '',
    description: voice?.description ?? '',
  });
  const [tagText, setTagText] = useState(voice?.tags.join('\n') ?? '');

  const name = title.trim();
  const upstreamId = upstream.trim();
  const tags = tagText
    .split('\n')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const patch: VoicePatch = {};
  if (name !== voice?.name) patch.name = name;
  for (const [field] of [...categories, ['description'] as const]) {
    const value = metadata[field].trim() || null;
    if (value !== (voice?.[field] ?? null)) patch[field] = value;
  }
  if (tagText !== (voice?.tags.join('\n') ?? '')) patch.tags = tags;

  function validationMessage() {
    if (new TextEncoder().encode(upstreamId).length > 256)
      return '上游 ID 不能超过 256 个 UTF-8 字节。';
    if (
      Array.from(name).length > 100 ||
      categories.some(([key]) => Array.from(metadata[key].trim()).length > 100)
    ) {
      return '名称、语言、口音、性别、年龄和风格各不超过 100 字。';
    }
    if (Array.from(metadata.description.trim()).length > 2000) return '描述不能超过 2000 字。';
    if (tags.length > 50 || tags.some((tag) => Array.from(tag).length > 100))
      return '最多 50 个标签，每个不超过 100 字。';
    return '';
  }

  const issue = validationMessage();
  async function save() {
    if (voice) {
      const updated = await voiceLibraryApi.update(voice.id, patch);
      onSaved(updated, `已保存「${updated.name}」的修改。`);
    } else {
      const created = await voiceLibraryApi.create({ ...patch, name, upstreamId });
      onSaved(created, `已新增「${created.name}」，当前未上架。`);
    }
  }

  return (
    <VoiceDialog
      {...actions}
      title={voice ? '编辑音色' : '新增音色'}
      submit={{
        label: voice ? '保存修改' : '保存为未上架',
        disabled: !name || !upstreamId || !!issue || !Object.keys(patch).length,
        run: save,
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span>音色名称 *</span>
          <input
            className={`${voiceField} w-full`}
            required
            aria-label="音色名称"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className="space-y-1">
          <span>上游 ID {voice ? '（如需更换，请另建音色）' : '*'}</span>
          <input
            className={`${voiceField} w-full font-mono`}
            readOnly={!!voice}
            required={!voice}
            aria-label="上游 ID"
            value={upstream}
            onChange={(event) => setUpstream(event.target.value)}
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {categories.map(([field, label]) => (
          <label key={field} className="space-y-1">
            <span>{label}</span>
            <input
              className={`${voiceField} w-full`}
              aria-label={label}
              value={metadata[field]}
              onChange={(event) => setMetadata({ ...metadata, [field]: event.target.value })}
            />
          </label>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span>描述</span>
          <textarea
            className={`${voiceField} w-full`}
            aria-label="描述"
            value={metadata.description}
            rows={3}
            onChange={(event) => setMetadata({ ...metadata, description: event.target.value })}
          />
        </label>
        <label className="space-y-1">
          <span>标签（每行一个）</span>
          <textarea
            className={`${voiceField} w-full`}
            aria-label="标签"
            value={tagText}
            rows={3}
            onChange={(event) => setTagText(event.target.value)}
          />
        </label>
      </div>
      {issue && (
        <p role="alert" className="text-amber-800">
          {issue}
        </p>
      )}
    </VoiceDialog>
  );
}
