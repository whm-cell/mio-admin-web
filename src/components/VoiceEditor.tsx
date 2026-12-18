import { useState } from 'react';
import { voiceLibraryApi } from '../voiceLibrary';
import type { Voice, VoiceModel, VoicePatch } from '../voiceLibrary';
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
  models: VoiceModel[];
}

function ModelEvidence({
  models,
  selected,
  onChange,
}: {
  models: VoiceModel[];
  selected: Voice['models'];
  onChange: (next: Voice['models']) => void;
}) {
  const assignments = new Map(
    selected.map(({ catalogModelKey, evidence }) => [catalogModelKey, evidence]),
  );
  const options = new Map(models.map((model) => [model.catalogModelKey, model]));
  for (const { modelId, catalogModelKey } of selected) {
    if (!options.has(catalogModelKey))
      options.set(catalogModelKey, {
        modelId,
        catalogModelKey,
        name: '已移出型号列表',
        enabled: false,
      });
  }
  return (
    <section className="space-y-2 border-t border-slate-200 pt-4">
      <h3 className="font-semibold text-slate-900">适用型号 · 已选 {selected.length}</h3>
      <p className="text-slate-500">
        请逐一填写本音色在对应型号上的核验依据。仅验证型号本身不足以确认适配。
      </p>
      {!options.size && <p className="text-amber-700">暂无可关联的文字转语音型号。</p>}
      {[...options.values()].map(({ modelId, catalogModelKey, name, enabled }) => {
        const checked = assignments.has(catalogModelKey);
        return (
          <div
            key={catalogModelKey}
            className={`space-y-2 rounded-lg border p-3 ${checked ? 'border-indigo-200 bg-indigo-50/40' : 'border-slate-200'}`}
          >
            <label className="flex items-start gap-2 break-all">
              <input
                type="checkbox"
                className="mt-0.5 size-3.5 shrink-0 accent-indigo-600"
                checked={checked}
                disabled={!enabled && !checked}
                aria-label={`适配 ${modelId}`}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...selected, { modelId, catalogModelKey, evidence: '' }]
                      : selected.filter((entry) => entry.catalogModelKey !== catalogModelKey),
                  )
                }
              />
              <span>
                <span className="font-medium text-slate-900">{name}</span>
                {name !== modelId && <code className="ml-2 text-slate-500">{modelId}</code>}
                {!enabled && (
                  <span className="ml-2 text-amber-700">
                    {checked ? '已停用，仅可解除' : '已停用'}
                  </span>
                )}
              </span>
            </label>
            {checked && (
              <textarea
                aria-label={`核验依据 ${modelId}`}
                placeholder="核验依据，例如验证日期、请求编号及核验结果（最多 1000 字）"
                rows={2}
                className={`${voiceField} w-full`}
                required
                readOnly={!enabled}
                value={assignments.get(catalogModelKey)}
                onChange={(event) =>
                  onChange(
                    selected.map((entry) =>
                      entry.catalogModelKey === catalogModelKey
                        ? { ...entry, evidence: event.target.value }
                        : entry,
                    ),
                  )
                }
              />
            )}
          </div>
        );
      })}
    </section>
  );
}

export function VoiceEditor({ voice, models, onSaved, ...actions }: EditorProps) {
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
  const [selected, setSelected] = useState(voice?.models ?? []);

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
  if (voice && selected !== voice.models) {
    // 依据只属于勾选时的目录记录。同名型号重建后不能把旧依据转给新记录。
    const next = selected.map(({ modelId, catalogModelKey, evidence }) => ({
      modelId,
      catalogModelKey,
      evidence: evidence.trim(),
    }));
    if (
      next.length !== voice.models.length ||
      next.some(
        (item, i) =>
          item.catalogModelKey !== voice.models[i].catalogModelKey ||
          item.modelId !== voice.models[i].modelId ||
          item.evidence !== voice.models[i].evidence,
      )
    )
      patch.models = next;
  }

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
    if (voice?.published && !selected.length) return '解除最后一个适配前，请先下架此音色。';
    if (
      selected.some(({ evidence }) => !evidence.trim() || Array.from(evidence.trim()).length > 1000)
    ) {
      return '请为每个已选型号填写 1–1000 字的核验依据。';
    }
    return '';
  }

  const issue = validationMessage();
  async function save() {
    if (voice) {
      const updated = await voiceLibraryApi.update(voice.id, patch);
      onSaved(updated, `已保存「${updated.name}」的修改。`);
    } else {
      const created = await voiceLibraryApi.create({ ...patch, name, upstreamId });
      onSaved(created, `已新增「${created.name}」，请在编辑中核验适配型号后上架。`);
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
      {voice ? (
        <ModelEvidence models={models} selected={selected} onChange={setSelected} />
      ) : (
        <p className="text-slate-500">保存后可在编辑中关联适用型号，填写依据后再上架。</p>
      )}
      {issue && (
        <p role="alert" className="text-amber-800">
          {issue}
        </p>
      )}
    </VoiceDialog>
  );
}
