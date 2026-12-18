import { describe, expect, it } from 'vitest';
import { SPEC_WARNING_LABELS } from '../src/components/ChatRouteForm';
import { applyModelAutofill, autofillFeedback } from '../src/components/modelAutofill';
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
    expect(autofillFeedback(suggestion, applied).message).not.toMatch(/思考模式|视觉图片输入/);
    const repeated = applyModelAutofill(next, suggestion);
    expect(repeated.next).toBe(next);
    expect(repeated.applied).toEqual({});
    expect(autofillFeedback(suggestion, repeated.applied).failed).toBe(true);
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
    const { next } = applyModelAutofill(draft, item({ fields: { inputModalities: ['text'] } }));
    expect(next.capabilityMetadata).toEqual({
      contextWindow: 32_000,
      maxOutputTokens: 8_000,
      inputModalities: ['text'],
    });
  });

  it('does not enable vision on the strength of a document alone', () => {
    const draft = { ...declaration('chat'), capabilityMetadata: { inputModalities: ['text'] } };
    const suggestion = item({
      fields: { inputFormats: { image: ['image/png'], video: [], audio: [] } },
    });
    const { next, applied } = applyModelAutofill(draft, suggestion);
    expect(next).toBe(draft);
    expect(autofillFeedback(suggestion, applied).failed).toBe(true);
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
    const { next, applied } = applyModelAutofill(draft, suggestion);
    expect(next.capabilityMetadata).toEqual({
      inputModalities: ['text', 'image'],
      allowedInputImageTypes: ['image/png'],
    });
    const { message } = autofillFeedback(suggestion, applied);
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
    expect(autofillFeedback(chatItem, applied).message).toContain(unconfirmedNotice);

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
    const result = applyModelAutofill(imageDraft, imageItem);
    expect(result.next.paramSpec).toEqual({
      allowGenerateReferences: true,
      maxReferenceImages: 16,
      allowedInputImageTypes: inputFormats.image,
    });
    expect(autofillFeedback(imageItem, result.applied).message).toContain(unconfirmedNotice);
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
    const skipped = applyModelAutofill(withoutRefs, suggestion);
    expect(skipped.next).toBe(withoutRefs);
    expect(autofillFeedback(suggestion, skipped.applied).failed).toBe(true);
  });

  it('only replaces sample formats for audio cloning', () => {
    const draft = declaration('audio.clone');
    const suggestion = item({
      operation: 'audio.clone',
      fields: { inputFormats: { image: [], video: [], audio: ['audio/wav'] } },
    });
    const { next, applied } = applyModelAutofill(draft, suggestion);
    expect(next).toEqual({ ...draft, paramSpec: { allowedSampleTypes: ['audio/wav'] } });
    expect(autofillFeedback(suggestion, applied).message).toContain('音频样本 WAV');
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
      const feedback = autofillFeedback(suggestion, applied);
      expect(feedback.message).toContain(`${maxImages} 图 / ${maxVideos} 视频 / ${maxAudios} 音频`);
      expect(feedback.message).not.toContain('人工换算');
      expect(applyModelAutofill(next, suggestion).next).toBe(next);
      expect(start.paramSpec.parameters.maxImages).toBe(2);
    },
  );

  it.each([30, 'invalid', 10.5])(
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
      const { next, applied } = applyModelAutofill(start, suggestion);
      expect(next.paramSpec).toEqual({
        parameters: { ...videoReferences, maxInputs: 9, allowedInputMedia: inputFormats },
      });
      expect(autofillFeedback(suggestion, applied).message).toContain('媒体总输入上限 9');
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
    const { next, applied } = applyModelAutofill(draft, suggestion);
    expect(next.paramSpec).toMatchObject({
      parameters: {
        ...videoReferences,
        maxInputs: 9,
        allowedInputMedia: { image: ['image/png'], video: [], audio: ['audio/mpeg', 'audio/wav'] },
      },
    });
    expect(autofillFeedback(suggestion, applied).message).toContain('OneLink 未声明视频输入');
  });

  it.each([undefined, null, [], 'invalid', new Date(0)])(
    'leaves invalid or missing parameter blocks unchanged (%j)',
    (parameters) => {
      const draft = { ...declaration(operation), paramSpec: { parameters } };
      const suggestion = item({
        operation,
        fields: { inputFormats },
        videoReferences: { maxImages: 9, maxVideos: 3, maxAudios: 3 },
      });
      const { next, applied } = applyModelAutofill(draft, suggestion);
      expect(next).toBe(draft);
      expect(autofillFeedback(suggestion, applied).failed).toBe(true);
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
    const feedback = autofillFeedback(suggestion, applied);
    expect(feedback.failed).toBe(true);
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
    const formatted = autofillFeedback(withFormats, result.applied);
    expect(formatted.failed).toBe(false);
    expect(formatted.message).toContain(unconfirmedNotice);
    expect(formatted.message).toContain('已回填 输入图片 PNG');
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
      const { next, applied } = applyModelAutofill(draft, suggestion);
      expect(next).toBe(draft);
      expect(autofillFeedback(suggestion, applied).message).toContain('10 图 / 5 视频 / 5 音频');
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
    const { next, applied } = applyModelAutofill(start, suggestion);
    expect(next).toBe(start);
    expect(autofillFeedback(suggestion, applied).failed).toBe(true);
  });

  it('reports both the unconfirmed capability and the platform cap above 16', () => {
    const suggestion = item({
      operation,
      videoReferences: { maxImages: 30, maxVideos: 10, maxAudios: 10 },
      warnings: ['ONELINK_UNCONFIRMED'],
    });
    const { next, applied } = applyModelAutofill(draft, suggestion);
    expect(next).toBe(draft);
    const feedback = autofillFeedback(suggestion, applied);
    expect(feedback.failed).toBe(true);
    expect(feedback.message).toContain(unconfirmedNotice);
    expect(feedback.message).toContain('30 图 / 10 视频 / 10 音频');
    expect(feedback.message).toContain('超出平台单路由上限 16，请人工换算');
  });

  it('only advises on 30/10/10, with no success when nothing else changed', () => {
    const suggestion = item({
      operation,
      videoReferences: { maxImages: 30, maxVideos: 10, maxAudios: 10 },
    });
    const { next, applied } = applyModelAutofill(draft, suggestion);
    expect(next).toBe(draft);
    const feedback = autofillFeedback(suggestion, applied);
    expect(feedback.failed).toBe(true);
    expect(feedback.message).not.toContain('已回填');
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
    const feedback = autofillFeedback(suggestion, applied);
    expect(feedback.message).toContain('人工换算');
    expect(feedback.message).toContain('输入图片 PNG');
    expect(feedback.message).not.toContain('输入音频');
  });
});

describe('autofillFeedback', () => {
  it.each([
    ['unsupported_vendor', 'NO_MEDIA_INPUT', '当前没有可回填格式的媒体输入'],
    ['parse_failed', 'REFERENCE_LIMITS_MISSING', '官方文档未给出该型号的参考上限'],
  ] as const)('distinguishes %s from a missing document mapping', (status, reason, label) => {
    const feedback = autofillFeedback(
      item({ status: 'failed', fields: {}, officialDocs: { status, reason } }),
      {},
    );
    expect(feedback.failed).toBe(true);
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
    const { applied } = applyModelAutofill(chatDraft, suggestion);
    const feedback = autofillFeedback(suggestion, applied);
    expect(feedback.failed).toBe(false);
    expect(feedback.message).toContain('上下文 128,000');
    expect(feedback.message).toContain('输入图片 PNG/JPG');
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
    const { message, failed } = autofillFeedback(suggestion, {});
    expect(failed).toBe(true);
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
    const { next, applied } = applyModelAutofill(chatDraft, suggestion);
    expect(next).toBe(chatDraft);
    const feedback = autofillFeedback(suggestion, applied);
    expect(feedback.failed).toBe(true);
    expect(feedback.message).toContain('没有可预填的字段');
    expect(feedback.message).toContain('OneLink 查询失败');
    expect(feedback.message).toContain('官方文档不可达');
    expect(feedback.message).not.toContain('UPSTREAM_');
  });
});
