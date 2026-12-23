import { describe, expect, it } from 'vitest';
import { SPEC_WARNING_LABELS } from '../src/components/ChatRouteForm';
import { applyModelAutofill, buildAutofillPreview } from '../src/components/modelAutofill';
import { validateChatOutputBudget } from '../src/components/routeFormHelpers';
import type { ModelAutofillItem } from '../src/modelAutofillTypes';
import { declaration, rawModelId } from './routeEditorFixtures';

function item(overrides: Partial<ModelAutofillItem> = {}): ModelAutofillItem {
  return {
    rawModelId,
    operation: 'chat',
    status: 'ok',
    fields: {},
    onelink: { status: 'ok' },
    officialDocs: { status: 'ok', sourceUrl: 'https://example.org/doc', sourceVersion: 'sha256-x' },
    warnings: [],
    ...overrides,
  };
}

const unconfirmedNotice = 'OneLink 未确认该能力，以下官方配置仅供参考，请核实中转站支持后再发布';

const chatDraft = {
  ...declaration('chat'),
  capabilityMetadata: {
    inputModalities: ['text', 'image'],
    allowedInputImageTypes: ['image/jpeg'],
    contextWindow: 32_000,
    maxOutputTokens: 8_000,
    maxRequestImages: 2,
  },
};

describe('applyModelAutofill', () => {
  it('writes changed fields only, retaining the operator’s provenance and reasoning efforts', () => {
    const draft = {
      ...chatDraft,
      sourceKind: 'runtime-observation',
      capabilityMetadata: {
        ...chatDraft.capabilityMetadata,
        reasoning: { supported: true, efforts: ['high'] },
      },
    };
    const suggestion = item({
      fields: {
        contextWindow: 128_000,
        maxOutputTokens: 64_000,
        inputModalities: ['text', 'image'],
        reasoningSupported: true,
        inputFormats: { image: ['image/png'], video: [], audio: [] },
      },
    });
    const { next, applied } = applyModelAutofill(draft, suggestion);
    expect(next).toEqual({
      ...draft,
      capabilityMetadata: {
        ...draft.capabilityMetadata,
        contextWindow: 128_000,
        maxOutputTokens: 64_000,
        allowedInputImageTypes: ['image/png'],
      },
    });
    expect(applied).toEqual({
      contextWindow: 128_000,
      maxOutputTokens: 64_000,
      inputFormats: { image: ['image/png'] },
    });
    const preview = buildAutofillPreview(draft, suggestion);
    expect(preview.next).toEqual(next);
    expect(preview.rows.map(({ id }) => id)).toEqual([
      'contextWindow',
      'maxOutputTokens',
      'inputFormats.image',
    ]);
    expect(preview.message).toBe('');
    const repeated = applyModelAutofill(next, suggestion);
    expect(repeated.next).toBe(next);
    expect(repeated.applied).toEqual({});
    expect(buildAutofillPreview(next, suggestion).rows).toEqual([]);
  });

  it('leaves an excessive output limit visible to the existing form validator', () => {
    const { next } = applyModelAutofill(
      chatDraft,
      item({ fields: { contextWindow: 16_000, maxOutputTokens: 64_000 } }),
    );
    expect(next.capabilityMetadata).toMatchObject({
      contextWindow: 16_000,
      maxOutputTokens: 64_000,
    });
    expect(validateChatOutputBudget(next)).toContain('不能超过上下文窗口');
  });

  it('writes only selected chat changes, leaving an independently selected output to validation', () => {
    const suggestion = item({
      fields: {
        contextWindow: 128_000,
        maxOutputTokens: 64_000,
        reasoningSupported: true,
        inputFormats: { image: ['image/png'], video: [], audio: [] },
      },
    });
    const selected = new Set(['maxOutputTokens', 'inputFormats.image'] as const);
    const preview = buildAutofillPreview(chatDraft, suggestion, selected);
    expect(preview).toMatchObject({
      selectedCount: 2,
      totalCount: 4,
      rows: [
        { id: 'contextWindow', checked: false },
        { id: 'maxOutputTokens', checked: true },
        { id: 'reasoningSupported', checked: false },
        { id: 'inputFormats.image', checked: true, disabled: false },
      ],
    });
    const { next, applied } = applyModelAutofill(chatDraft, suggestion, selected);
    expect(next).toEqual(preview.next);
    expect(next.capabilityMetadata).toEqual({
      ...chatDraft.capabilityMetadata,
      maxOutputTokens: 64_000,
      allowedInputImageTypes: ['image/png'],
    });
    expect(applied).toEqual({ maxOutputTokens: 64_000, inputFormats: { image: ['image/png'] } });
    expect(validateChatOutputBudget(next)).toContain('不能超过上下文窗口');
  });

  it('requires vision for chat image suggestions and defaults formats when only vision is selected', () => {
    const draft = { ...declaration('chat'), capabilityMetadata: { inputModalities: ['text'] } };
    const suggestion = item({
      fields: {
        inputModalities: ['text', 'image'],
        inputFormats: { image: ['image/png'], video: [], audio: [] },
      },
    });
    const skipped = buildAutofillPreview(draft, suggestion, new Set(['inputFormats.image']));
    expect(skipped.next).toBe(draft);
    expect(skipped).toMatchObject({
      selectedCount: 0,
      totalCount: 2,
      rows: [
        { id: 'inputModalities', checked: false, disabled: false },
        {
          id: 'inputFormats.image',
          checked: false,
          disabled: true,
          disabledReason: '需先勾选开启视觉',
        },
      ],
    });
    const enabled = buildAutofillPreview(draft, suggestion, new Set(['inputModalities']));
    expect(enabled.rows[1]).toMatchObject({ checked: false, disabled: false });
    expect(enabled.next.capabilityMetadata).toEqual({
      inputModalities: ['text', 'image'],
      allowedInputImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
    });
    expect(buildAutofillPreview(enabled.next, suggestion).rows).toMatchObject([
      { id: 'inputFormats.image', checked: true, disabled: false, after: 'PNG' },
    ]);
  });

  it('drops image formats and all budgets when OneLink disables vision', () => {
    const draft = {
      ...chatDraft,
      capabilityMetadata: {
        ...chatDraft.capabilityMetadata,
        maxRequestImageBytes: 4096,
        requestImagePixelBudget: 2048,
        requestImageMaxBytes: 1024,
      },
    };
    const { next, rows } = buildAutofillPreview(
      draft,
      item({ fields: { inputModalities: ['text'] } }),
    );
    expect(rows).toEqual([
      {
        id: 'inputModalities',
        checked: true,
        disabled: false,
        label: '输入能力',
        before:
          '视觉图片输入 · 图片格式 JPG · 单次最大图片数 2 · 单次图片总字节 4,096 · 像素总预算 2,048 · 单图最大字节 1,024',
        after: '仅文本输入（清除图片格式与预算）',
        source: 'OneLink',
      },
    ]);
    expect(next.capabilityMetadata).toEqual({
      contextWindow: 32_000,
      maxOutputTokens: 8_000,
      inputModalities: ['text'],
    });
  });

  it('previews stale image settings removed from an already text-only chat', () => {
    const draft = {
      ...chatDraft,
      capabilityMetadata: { ...chatDraft.capabilityMetadata, inputModalities: ['text'] },
    };
    const suggestion = item({ fields: { inputModalities: ['text'] } });
    const { next, rows } = buildAutofillPreview(draft, suggestion);
    expect(rows).toEqual([
      {
        id: 'inputModalities',
        checked: true,
        disabled: false,
        label: '输入能力',
        before: '仅文本输入 · 图片格式 JPG · 单次最大图片数 2',
        after: '仅文本输入（清除图片格式与预算）',
        source: 'OneLink',
      },
    ]);
    expect(next.capabilityMetadata).not.toHaveProperty('maxRequestImages');
    expect(next.capabilityMetadata).not.toHaveProperty('allowedInputImageTypes');
    expect(applyModelAutofill(draft, suggestion, new Set()).next).toBe(draft);
    expect(buildAutofillPreview(next, suggestion).rows).toEqual([]);
  });

  it('does not claim to clear image settings that were never set', () => {
    const draft = {
      ...declaration('chat'),
      capabilityMetadata: { inputModalities: ['text', 'image'] },
    };
    const { rows } = buildAutofillPreview(draft, item({ fields: { inputModalities: ['text'] } }));
    expect(rows).toEqual([
      {
        id: 'inputModalities',
        checked: true,
        disabled: false,
        label: '输入能力',
        before: '视觉图片输入',
        after: '仅文本输入',
        source: 'OneLink',
      },
    ]);
  });

  it('does not enable vision on the strength of a document alone', () => {
    const draft = { ...declaration('chat'), capabilityMetadata: { inputModalities: ['text'] } };
    const suggestion = item({
      fields: { inputFormats: { image: ['image/png'], video: [], audio: [] } },
    });
    const { next, rows } = buildAutofillPreview(draft, suggestion);
    expect(next).toBe(draft);
    expect(rows).toEqual([]);
  });

  it('keeps an explicit chat vision decision when only the window lookup failed', () => {
    const draft = { ...declaration('chat'), capabilityMetadata: { inputModalities: ['text'] } };
    const suggestion = item({
      onelink: { status: 'failed', errorCode: 'UPSTREAM_TIMEOUT' },
      fields: {
        inputModalities: ['text', 'image'],
        inputFormats: { image: ['image/png'], video: [], audio: [] },
      },
    });
    const { next, rows, message } = buildAutofillPreview(draft, suggestion);
    expect(next.capabilityMetadata).toEqual({
      inputModalities: ['text', 'image'],
      allowedInputImageTypes: ['image/png'],
    });
    expect(rows).toMatchObject([
      { id: 'inputModalities', before: '仅文本输入', after: '视觉图片输入', source: 'OneLink' },
      { id: 'inputFormats.image', before: '未设置', after: 'PNG', source: '官方文档' },
    ]);
    expect(message).toContain('OneLink 查询失败');
    expect(message).not.toContain(unconfirmedNotice);
  });

  it('supplements only active chat and image inputs when OneLink has no declaration', () => {
    const inputFormats = { image: ['image/png'], video: [], audio: [] };
    const chatItem = item({ fields: { inputFormats }, warnings: ['ONELINK_UNCONFIRMED'] });
    const { next, applied } = applyModelAutofill(chatDraft, chatItem);
    expect(next.capabilityMetadata).toEqual({
      ...chatDraft.capabilityMetadata,
      allowedInputImageTypes: inputFormats.image,
    });
    expect(applied).toEqual({ inputFormats: { image: inputFormats.image } });
    expect(buildAutofillPreview(chatDraft, chatItem).message).toContain(unconfirmedNotice);

    const imageDraft = {
      ...declaration('image.generate'),
      paramSpec: {
        allowGenerateReferences: true,
        maxReferenceImages: 1,
        allowedInputImageTypes: ['image/jpeg'],
      },
    };
    const imageItem = item({
      operation: 'image.generate',
      fields: { inputFormats, maxReferenceImages: 16 },
      onelink: { status: 'not_found' },
      warnings: ['ONELINK_UNCONFIRMED'],
    });
    const result = buildAutofillPreview(imageDraft, imageItem);
    expect(result.next.paramSpec).toEqual({
      allowGenerateReferences: true,
      maxReferenceImages: 16,
      allowedInputImageTypes: inputFormats.image,
    });
    expect(result.message).toContain(unconfirmedNotice);
    expect(result.rows).toMatchObject([
      { id: 'maxReferenceImages', before: '1', after: '16', source: '官方文档' },
      { id: 'inputFormats.image', before: 'JPG', after: 'PNG', source: '官方文档' },
    ]);
    const limit = applyModelAutofill(imageDraft, imageItem, new Set(['maxReferenceImages']));
    expect(limit.next.paramSpec).toEqual({ ...imageDraft.paramSpec, maxReferenceImages: 16 });
    const formats = applyModelAutofill(imageDraft, imageItem, new Set(['inputFormats.image']));
    expect(formats.next.paramSpec).toEqual({
      ...imageDraft.paramSpec,
      allowedInputImageTypes: inputFormats.image,
    });
    const inactive = declaration('image.generate');
    expect(applyModelAutofill(inactive, imageItem).next).toBe(inactive);
  });

  it('fills an image route reference ceiling only when the route accepts references', () => {
    const withRefs = {
      ...declaration('image.generate'),
      paramSpec: {
        ...declaration('image.generate').paramSpec,
        supportedOperations: ['generate', 'edit'],
        maxReferenceImages: 1,
        allowedInputImageTypes: ['image/png'],
      },
    };
    const suggestion = item({
      operation: 'image.generate',
      fields: {
        maxReferenceImages: 16,
        inputFormats: { image: ['image/webp'], video: [], audio: [] },
      },
    });
    const { next } = applyModelAutofill(withRefs, suggestion);
    expect(next.paramSpec).toMatchObject({
      maxReferenceImages: 16,
      allowedInputImageTypes: ['image/webp'],
    });
    const withoutRefs = declaration('image.generate');
    const skipped = buildAutofillPreview(withoutRefs, suggestion);
    expect(skipped.next).toBe(withoutRefs);
    expect(skipped.rows).toEqual([]);
  });

  it('only replaces sample formats for audio cloning', () => {
    const draft = declaration('audio.clone');
    const suggestion = item({
      operation: 'audio.clone',
      fields: { inputFormats: { image: [], video: [], audio: ['audio/wav'] } },
    });
    const { next, rows } = buildAutofillPreview(draft, suggestion);
    expect(next).toEqual({ ...draft, paramSpec: { allowedSampleTypes: ['audio/wav'] } });
    expect(rows).toMatchObject([
      {
        id: 'inputFormats.audio',
        label: '音频样本',
        before: 'MP3 / WAV / M4A',
        after: 'WAV',
        source: '官方文档',
      },
    ]);
    expect(applyModelAutofill(draft, suggestion, new Set()).next).toBe(draft);
  });
});

describe('video resolutions', () => {
  const operation = 'video.generate';
  const resolutions = ['480p', '720p', '1080p'];
  const original = [...resolutions, '4k'];
  const draft = {
    ...declaration(operation),
    paramSpec: { parameters: { resolutions: original, maxInputs: 4 } },
  };

  it('uses the full union even without official documents and reports the common subset separately', () => {
    const suggestion = item({
      operation,
      fields: { resolutions },
      warnings: ['CHANNEL_RESOLUTIONS_DIVERGED'],
      commonResolutions: ['720p', '1080p'],
      officialDocs: { status: 'unsupported_vendor', reason: 'NO_MAPPING' },
    });
    const { next, applied } = applyModelAutofill(draft, suggestion);
    expect(applied).toEqual({ resolutions });
    expect(next.paramSpec).toEqual({ parameters: { resolutions, maxInputs: 4 } });
    expect(next).not.toHaveProperty('paramSpec.parameters.resolutions', original);
    expect(applied.resolutions).not.toBe(resolutions);
    expect(draft.paramSpec.parameters.resolutions).toEqual([...resolutions, '4k']);
    const preview = buildAutofillPreview(draft, suggestion);
    expect(preview.rows).toEqual([
      {
        id: 'resolutions',
        checked: true,
        disabled: false,
        label: '视频清晰度',
        before: '480p / 720p / 1080p / 4k',
        after: '480p / 720p / 1080p',
        source: 'OneLink',
      },
    ]);
    expect(preview.next).toEqual(next);
    expect(preview.message).toContain('活跃线路清晰度有差异，公共交集为 720p / 1080p');
    expect(preview.message).toContain('暂无已映射的官方文档');
    const repeated = buildAutofillPreview(next, suggestion);
    expect(repeated.next).toBe(next);
    expect(repeated.rows).toEqual([]);
    expect(repeated.message).toContain('与当前草稿一致');
    expect(repeated.message).toContain('公共交集为 720p / 1080p');
  });

  it('accepts 4k when declared, displaying an empty intersection and an unset previous list', () => {
    const suggestion = item({
      operation,
      fields: { resolutions: ['720p', '4k'] },
      warnings: ['CHANNEL_RESOLUTIONS_DIVERGED'],
      commonResolutions: [],
    });
    for (const parameters of [{}, { resolutions: [] }]) {
      const preview = buildAutofillPreview({ ...draft, paramSpec: { parameters } }, suggestion);
      expect(preview.rows).toMatchObject([{ before: '未设置', after: '720p / 4k' }]);
      expect(preview.message).toBe('活跃线路清晰度有差异，无公共交集');
    }
  });

  it('does not clear an undeclared list or touch a non-video draft', () => {
    for (const fields of [{}, { resolutions: [] }])
      expect(buildAutofillPreview(draft, item({ operation, fields })).next).toBe(draft);
    const chat = item({ fields: { resolutions } });
    expect(buildAutofillPreview(chatDraft, chat).next).toBe(chatDraft);
  });

  it('keeps resolution changes independent of unconfirmed video inputs', () => {
    const suggestion = item({
      operation,
      fields: { resolutions },
      warnings: ['ONELINK_UNCONFIRMED'],
      videoReferences: { maxImages: 9, maxVideos: 3, maxAudios: 3 },
    });
    const preview = buildAutofillPreview(draft, suggestion);
    expect(preview.rows.map(({ id }) => id)).toEqual(['resolutions']);
    expect(preview.next.paramSpec).toEqual({ parameters: { resolutions, maxInputs: 4 } });
    expect(preview.message).toContain(unconfirmedNotice);
  });
});

describe('video references', () => {
  const operation = 'video.generate';
  const inputFormats = { image: ['image/png'], video: ['video/mp4'], audio: ['audio/mpeg'] };
  const parameters = {
    maxInputs: 3,
    maxImages: 2,
    maxVideos: 1,
    maxAudios: 0,
    maxPromptCodepoints: 2000,
    allowedInputMedia: { image: ['image/jpeg'], video: ['video/quicktime'], audio: [] },
  };
  const draft = { ...declaration(operation), paramSpec: { parameters } };

  it.each([
    [9, 3, 3, 3, 9],
    [10, 5, 5, 12, 12],
    [16, 3, 3, 5, 16],
  ])(
    'writes %i/%i/%i and only raises the combined ceiling when needed',
    (maxImages, maxVideos, maxAudios, previous, expected) => {
      const videoReferences = { maxImages, maxVideos, maxAudios };
      const suggestion = item({ operation, fields: { inputFormats }, videoReferences });
      const start = {
        ...draft,
        paramSpec: { parameters: { ...parameters, maxInputs: previous } },
      };
      const { next, applied } = applyModelAutofill(start, suggestion);
      expect(next.paramSpec).toEqual({
        parameters: {
          ...parameters,
          ...videoReferences,
          maxInputs: expected,
          allowedInputMedia: inputFormats,
        },
      });
      expect(applied.videoReferences).toEqual(videoReferences);
      expect(applied.maxInputs).toBe(previous < expected ? expected : undefined);
      const feedback = buildAutofillPreview(start, suggestion);
      expect(feedback.rows.slice(0, 3)).toMatchObject([
        {
          id: 'maxImages',
          label: '参考图上限',
          before: '2',
          after: String(maxImages),
          source: '官方文档',
        },
        {
          id: 'maxVideos',
          label: '参考视频上限',
          before: '1',
          after: String(maxVideos),
          source: '官方文档',
        },
        {
          id: 'maxAudios',
          label: '参考音频上限',
          before: '0',
          after: String(maxAudios),
          source: '官方文档',
        },
      ]);
      expect(feedback.rows.some(({ id }) => id === 'maxInputs')).toBe(previous < expected);
      expect(feedback.message).not.toContain('人工换算');
      expect(applyModelAutofill(next, suggestion).next).toBe(next);
      expect(start.paramSpec.parameters.maxImages).toBe(2);
    },
  );

  it('recalculates maxInputs from selected limits and gates only newly enabled formats', () => {
    const start = {
      ...parameters,
      maxInputs: 2,
      maxVideos: 0,
      allowedInputMedia: { image: ['image/jpeg'], video: [], audio: [] },
    };
    const route = { ...draft, paramSpec: { parameters: start } };
    const suggestion = item({
      operation,
      fields: { inputFormats },
      videoReferences: { maxImages: 9, maxVideos: 3, maxAudios: 3 },
    });
    const full = buildAutofillPreview(route, suggestion);
    expect(full).toMatchObject({ selectedCount: 7, totalCount: 7 });
    expect(full.rows[3]).toMatchObject({ id: 'maxInputs', after: '9', autoLinked: true });
    const selected = new Set(['maxVideos', 'inputFormats.audio'] as const);
    const partial = buildAutofillPreview(route, suggestion, selected);
    expect(partial).toMatchObject({
      selectedCount: 2,
      totalCount: 7,
      rows: [
        { id: 'maxImages', checked: false },
        { id: 'maxVideos', checked: true },
        { id: 'maxAudios', checked: false },
        {
          id: 'maxInputs',
          before: '2',
          after: '3',
          checked: true,
          disabled: true,
          autoLinked: true,
          disabledReason: '随所选参考上限自动联动',
        },
        { id: 'inputFormats.image', disabled: false, checked: false },
        { id: 'inputFormats.video', disabled: false, checked: false },
        {
          id: 'inputFormats.audio',
          disabled: true,
          checked: false,
          disabledReason: '需先勾选开启对应参考上限',
        },
      ],
    });
    expect(partial.next.paramSpec).toEqual({
      parameters: {
        ...start,
        maxVideos: 3,
        maxInputs: 3,
        allowedInputMedia: { ...start.allowedInputMedia, video: ['video/mp4', 'video/quicktime'] },
      },
    });
    expect(applyModelAutofill(route, suggestion, selected).next).toEqual(partial.next);
    const none = buildAutofillPreview(route, suggestion, new Set(['maxInputs']));
    expect(none).toMatchObject({ selectedCount: 0, totalCount: 6 });
    expect(none.rows.some(({ id }) => id === 'maxInputs')).toBe(false);
    expect(none.next).toBe(route);
    const imageOnly = buildAutofillPreview(route, suggestion, new Set(['inputFormats.image']));
    expect(imageOnly.next.paramSpec).toEqual({
      parameters: {
        ...start,
        allowedInputMedia: { ...start.allowedInputMedia, image: ['image/png'] },
      },
    });
  });

  it('counts a retained higher limit when calculating the total and hides a redundant linked row', () => {
    const suggestion = item({
      operation,
      videoReferences: { maxImages: 1, maxVideos: 3, maxAudios: 0 },
    });
    const route = { ...draft, paramSpec: { parameters: { ...parameters, maxImages: 8 } } };
    const partial = buildAutofillPreview(route, suggestion, new Set(['maxVideos']));
    expect(partial.rows).toMatchObject([
      { id: 'maxImages', checked: false },
      { id: 'maxVideos', checked: true },
      { id: 'maxInputs', checked: true, after: '8' },
    ]);
    expect(partial.next.paramSpec).toHaveProperty('parameters.maxInputs', 8);
    const full = buildAutofillPreview(route, suggestion);
    expect(full.rows.map(({ id }) => id)).toEqual(['maxImages', 'maxVideos']);
    expect(full.next.paramSpec).toHaveProperty('parameters.maxInputs', 3);
  });

  it('does not create an empty format declaration when only raising an already active limit', () => {
    const start = { maxImages: 2, maxVideos: 0, maxAudios: 0, maxInputs: 9 };
    const suggestion = item({
      operation,
      fields: { inputFormats },
      videoReferences: { maxImages: 9, maxVideos: 0, maxAudios: 0 },
    });
    const preview = buildAutofillPreview(
      { ...draft, paramSpec: { parameters: start } },
      suggestion,
      new Set(['maxImages']),
    );
    expect(preview.rows).toMatchObject([
      { id: 'maxImages', checked: true },
      { id: 'inputFormats.image', checked: false, disabled: false },
    ]);
    expect(preview.next.paramSpec).toEqual({ parameters: { ...start, maxImages: 9 } });
  });

  it('keeps allowedInputMedia omitted when only disabling video references', () => {
    const start = { maxImages: 2, maxVideos: 1, maxAudios: 0, maxInputs: 2 };
    const suggestion = item({
      operation,
      videoReferences: { maxImages: 2, maxVideos: 0, maxAudios: 0 },
    });
    const preview = buildAutofillPreview(
      { ...draft, paramSpec: { parameters: start } },
      suggestion,
      new Set(['maxVideos']),
    );
    expect(preview.next.paramSpec).toStrictEqual({ parameters: { ...start, maxVideos: 0 } });
  });

  it.each([30, 'invalid', '12', -1, 10.5])(
    'repairs an invalid total (%s) from JSON when opening a template with no active inputs',
    (maxInputs) => {
      const start = {
        ...draft,
        paramSpec: {
          parameters: {
            maxInputs,
            maxImages: 0,
            maxVideos: 0,
            maxAudios: 0,
            allowedInputMedia: { image: [], video: [], audio: [] },
          },
        },
      };
      const videoReferences = { maxImages: 9, maxVideos: 3, maxAudios: 3 };
      const suggestion = item({ operation, fields: { inputFormats }, videoReferences });
      const { next, rows } = buildAutofillPreview(start, suggestion);
      expect(next.paramSpec).toEqual({
        parameters: { ...videoReferences, maxInputs: 9, allowedInputMedia: inputFormats },
      });
      expect(rows.find(({ id }) => id === 'maxInputs')).toMatchObject({
        label: '媒体总输入上限',
        after: '9',
        source: '官方文档',
      });
    },
  );

  it('clears formats for disabled kinds while giving new inputs a usable declaration', () => {
    const videoReferences = { maxImages: 9, maxVideos: 0, maxAudios: 3 };
    const suggestion = item({
      operation,
      fields: { inputFormats: { image: ['image/png'], video: [], audio: [] } },
      videoReferences,
      warnings: ['ONELINK_REJECTS_VIDEO'],
    });
    const { next, rows, message } = buildAutofillPreview(draft, suggestion);
    expect(rows.find(({ id }) => id === 'maxVideos')).toMatchObject({
      label: '参考视频上限',
      before: '1 · 格式 MOV',
      after: '0（清除视频格式）',
      source: '官方文档',
    });
    expect(rows.some(({ id }) => id === 'inputFormats.video')).toBe(false);
    expect(next.paramSpec).toMatchObject({
      parameters: {
        ...videoReferences,
        maxInputs: 9,
        allowedInputMedia: { image: ['image/png'], video: [], audio: ['audio/mpeg', 'audio/wav'] },
      },
    });
    expect(message).toContain('OneLink 未声明视频输入');
    const kept = buildAutofillPreview(
      draft,
      suggestion,
      new Set(['maxAudios', 'inputFormats.video']),
    );
    expect(kept.next.paramSpec).toEqual({
      parameters: {
        ...parameters,
        maxAudios: 3,
        allowedInputMedia: { ...parameters.allowedInputMedia, audio: ['audio/mpeg', 'audio/wav'] },
      },
    });
    expect(kept.rows.some(({ id }) => id === 'maxInputs')).toBe(false);
  });

  it('shows a plain limit change when closing a kind that had no declared formats', () => {
    const start = {
      ...parameters,
      allowedInputMedia: { ...parameters.allowedInputMedia, video: [] },
    };
    const suggestion = item({
      operation,
      videoReferences: { maxImages: 2, maxVideos: 0, maxAudios: 0 },
    });
    const preview = buildAutofillPreview(
      { ...draft, paramSpec: { parameters: start } },
      suggestion,
    );
    expect(preview.rows).toMatchObject([{ id: 'maxVideos', before: '1', after: '0' }]);
    expect(preview.next.paramSpec).toEqual({ parameters: { ...start, maxVideos: 0 } });
  });

  it.each([undefined, null, [], 'invalid', new Date(0)])(
    'leaves invalid or missing parameter blocks unchanged (%j)',
    (parameters) => {
      const draft = { ...declaration(operation), paramSpec: { parameters } };
      const suggestion = item({
        operation,
        fields: { inputFormats, resolutions: ['720p'] },
        videoReferences: { maxImages: 9, maxVideos: 3, maxAudios: 3 },
      });
      const { next, rows } = buildAutofillPreview(draft, suggestion);
      expect(next).toBe(draft);
      expect(rows).toEqual([]);
    },
  );

  it('normalizes stale media and raises maxInputs even when the three per-kind limits already match', () => {
    const videoReferences = { maxImages: 9, maxVideos: 3, maxAudios: 0 };
    const start = {
      ...draft,
      paramSpec: {
        parameters: {
          ...parameters,
          ...videoReferences,
          allowedInputMedia: { image: ['image/png'], video: [], audio: ['audio/wav'] },
        },
      },
    };
    const suggestion = item({
      operation,
      videoReferences,
      officialDocs: { status: 'parse_failed', reason: 'INPUT_FORMATS_MISSING: video' },
    });
    const { next, applied } = applyModelAutofill(start, suggestion);
    expect(next.paramSpec).toMatchObject({
      parameters: {
        ...videoReferences,
        maxInputs: 9,
        allowedInputMedia: {
          image: ['image/png'],
          video: ['video/mp4', 'video/quicktime'],
          audio: [],
        },
      },
    });
    expect(applied.videoReferences).toBeUndefined();
    expect(applied.maxInputs).toBe(9);
    const cleanup = buildAutofillPreview(start, suggestion, new Set(['inputFormats.audio']));
    expect(cleanup.rows).toMatchObject([
      { id: 'maxInputs', checked: false, disabled: false, autoLinked: false },
      { id: 'inputFormats.video', checked: false, after: 'MP4 / MOV' },
      { id: 'inputFormats.audio', checked: true, before: 'WAV', after: '已关闭' },
    ]);
    expect(cleanup.next.paramSpec).toEqual({
      parameters: {
        ...start.paramSpec.parameters,
        allowedInputMedia: { image: ['image/png'], video: [], audio: [] },
      },
    });
    const total = applyModelAutofill(start, suggestion, new Set(['maxInputs']));
    expect(total.next.paramSpec).toEqual({
      parameters: { ...start.paramSpec.parameters, maxInputs: 9 },
    });
  });

  it.each([
    { status: 'not_found' },
    { status: 'failed', errorCode: 'UPSTREAM_TIMEOUT' },
    { status: 'ok' },
  ] as const)('keeps unconfirmed video ceilings advisory for OneLink $status', (onelink) => {
    const videoReferences = { maxImages: 9, maxVideos: 3, maxAudios: 3 };
    const suggestion = item({
      operation,
      onelink,
      videoReferences,
      warnings: ['ONELINK_UNCONFIRMED'],
    });
    const { next, applied } = applyModelAutofill(draft, suggestion);
    expect(next).toBe(draft);
    expect(applied).toEqual({});
    const feedback = buildAutofillPreview(draft, suggestion);
    expect(feedback.rows).toEqual([]);
    expect(feedback.message).toContain(unconfirmedNotice);
    expect(feedback.message).toContain('9 图 / 3 视频 / 3 音频');
    expect(feedback.message).not.toMatch(/已回填|人工换算|ONELINK_|UPSTREAM_/);

    const withFormats = item({ ...suggestion, fields: { inputFormats } });
    const result = applyModelAutofill(draft, withFormats);
    expect(result.next.paramSpec).toEqual({
      parameters: { ...parameters, allowedInputMedia: { ...inputFormats, audio: [] } },
    });
    expect(result.applied).toEqual({
      inputFormats: { image: inputFormats.image, video: inputFormats.video },
    });
    const formatted = buildAutofillPreview(draft, withFormats);
    expect(formatted.rows).toMatchObject([
      { label: '输入图片', after: 'PNG' },
      { label: '输入视频', after: 'MP4' },
    ]);
    expect(formatted.message).toContain(unconfirmedNotice);
    expect(formatted.message).toContain('9 图 / 3 视频 / 3 音频');
    expect(formatted.message).not.toMatch(/已回填 参考上限|媒体总输入上限|输入音频/);
  });

  it.each([
    { status: 'not_found' },
    { status: 'failed', errorCode: 'UPSTREAM_UNAVAILABLE' },
  ] as const)(
    'requires OneLink success to increase limits even without warnings ($status)',
    (onelink) => {
      const suggestion = item({
        operation,
        onelink,
        videoReferences: { maxImages: 10, maxVideos: 5, maxAudios: 5 },
      });
      const { next, message } = buildAutofillPreview(draft, suggestion);
      expect(next).toBe(draft);
      expect(message).toContain('10 图 / 5 视频 / 5 音频');
    },
  );

  it('does not activate a disabled route from unconfirmed references or MIME defaults', () => {
    const start = {
      ...draft,
      paramSpec: {
        parameters: {
          maxImages: 0,
          maxVideos: 0,
          maxAudios: 0,
          maxInputs: 0,
          allowedInputMedia: { image: [], video: [], audio: [] },
        },
      },
    };
    const suggestion = item({
      operation,
      fields: { inputFormats },
      videoReferences: { maxImages: 9, maxVideos: 3, maxAudios: 3 },
      warnings: ['ONELINK_UNCONFIRMED'],
    });
    const { next, rows } = buildAutofillPreview(start, suggestion);
    expect(next).toBe(start);
    expect(rows).toEqual([]);
  });

  it('reports both the unconfirmed capability and the platform cap above 16', () => {
    const suggestion = item({
      operation,
      videoReferences: { maxImages: 30, maxVideos: 10, maxAudios: 10 },
      warnings: ['ONELINK_UNCONFIRMED'],
    });
    const feedback = buildAutofillPreview(draft, suggestion);
    expect(feedback.next).toBe(draft);
    expect(feedback.rows).toEqual([]);
    expect(feedback.message).toContain(unconfirmedNotice);
    expect(feedback.message).toContain('30 图 / 10 视频 / 10 音频');
    expect(feedback.message).toContain('超出平台单路由上限 16，请人工换算');
  });

  it('only advises on 30/10/10, with no success when nothing else changed', () => {
    const suggestion = item({
      operation,
      videoReferences: { maxImages: 30, maxVideos: 10, maxAudios: 10 },
    });
    const feedback = buildAutofillPreview(draft, suggestion);
    expect(feedback.next).toBe(draft);
    expect(feedback.rows).toEqual([]);
    expect(feedback.message).not.toMatch(/已回填|与当前草稿一致/);
    expect(feedback.message).toContain('30 图 / 10 视频 / 10 音频');
    expect(feedback.message).toContain('超出平台单路由上限 16');
    expect(feedback.message).toContain('人工换算');
  });

  it('can still fill active formats independently of a ceiling above 16', () => {
    const suggestion = item({
      operation,
      fields: { inputFormats },
      videoReferences: { maxImages: 30, maxVideos: 10, maxAudios: 10 },
    });
    const { next, applied } = applyModelAutofill(draft, suggestion);
    expect(next.paramSpec).toEqual({
      parameters: { ...parameters, allowedInputMedia: { ...inputFormats, audio: [] } },
    });
    expect(applied.videoReferences).toBeUndefined();
    const feedback = buildAutofillPreview(draft, suggestion);
    expect(feedback.message).toContain('人工换算');
    expect(feedback.rows).toMatchObject([
      { label: '输入图片', after: 'PNG' },
      { label: '输入视频', after: 'MP4' },
    ]);
  });
});

describe('buildAutofillPreview', () => {
  it.each([
    ['unsupported_vendor', 'NO_MEDIA_INPUT', '当前没有可回填格式的媒体输入'],
    ['parse_failed', 'REFERENCE_LIMITS_MISSING', '官方文档未给出该型号的参考上限'],
  ] as const)('distinguishes %s from a missing document mapping', (status, reason, label) => {
    const feedback = buildAutofillPreview(
      chatDraft,
      item({ status: 'failed', fields: {}, officialDocs: { status, reason } }),
    );
    expect(feedback.rows).toEqual([]);
    expect(feedback.message).toContain(label);
    expect(feedback.message).not.toMatch(/暂无已映射|已回填|NO_MEDIA|REFERENCE_LIMITS/);
  });

  it('names the changed fields and localized warnings', () => {
    const suggestion = item({
      fields: {
        contextWindow: 128_000,
        maxOutputTokens: 64_000,
        inputModalities: ['text', 'image'],
        inputFormats: { image: ['image/png', 'image/jpeg'], video: [], audio: [] },
      },
      warnings: ['ONELINK_REJECTS_VIDEO', 'UPSTREAM_FORMATS_FILTERED'],
      ignoredFormats: ['image/gif'],
      onelink: { status: 'not_found' },
    });
    const feedback = buildAutofillPreview(chatDraft, suggestion);
    expect(feedback.rows).toMatchObject([
      { id: 'contextWindow', before: '32,000', after: '128,000', source: 'OneLink' },
      { id: 'maxOutputTokens', before: '8,000', after: '64,000', source: 'OneLink' },
      { id: 'inputFormats.image', before: 'JPG', after: 'PNG / JPG', source: '官方文档' },
    ]);
    expect(feedback.message).toContain('OneLink 未找到该型号');
    expect(feedback.message).toContain('已忽略 GIF');
    expect(feedback.message).toContain('OneLink 未声明视频输入');
    expect(feedback.message).not.toContain('ONELINK_');
  });

  it('shows all four OneLink warnings and both ranges even without changes', () => {
    const suggestion = item({
      warnings: [
        'MAX_OUTPUT_MISSING',
        'CONTEXT_UNIT_SUSPECT',
        'MAX_OUTPUT_EXCEEDS_CONTEXT',
        'CHANNEL_LIMITS_DIVERGED',
      ],
      contextRange: [32_000, 128_000],
      maxOutputRange: [4_000, 8_000],
    });
    const { message, rows } = buildAutofillPreview(chatDraft, suggestion);
    expect(rows).toEqual([]);
    for (const label of Object.values(SPEC_WARNING_LABELS)) expect(message).toContain(label);
    expect(message).toContain('上下文区间 32,000–128,000');
    expect(message).toContain('最大输出区间 4,000–8,000');
    expect(message).not.toMatch(/MAX_OUTPUT|CONTEXT_UNIT|CHANNEL_LIMITS|已回填/);
  });

  it('reports nothing to fill as a failure without leaking upstream codes', () => {
    const suggestion = item({
      status: 'failed',
      onelink: { status: 'failed', errorCode: 'UPSTREAM_TIMEOUT' },
      officialDocs: { status: 'upstream_unreachable', reason: 'UPSTREAM_UNAVAILABLE' },
    });
    const feedback = buildAutofillPreview(chatDraft, suggestion);
    expect(feedback.next).toBe(chatDraft);
    expect(feedback.rows).toEqual([]);
    expect(feedback.message).toContain('没有可预填的字段');
    expect(feedback.message).toContain('OneLink 查询失败');
    expect(feedback.message).toContain('官方文档不可达');
    expect(feedback.message).not.toContain('UPSTREAM_');
  });
});
