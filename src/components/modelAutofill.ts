import type { InputMediaFormats } from '../inputFormatTypes';
import type { ModelAutofillFields, ModelAutofillItem } from '../modelAutofillTypes';
import { formatSpecRange, hasChatImageBudget, SPEC_WARNING_LABELS } from './ChatRouteForm';
import {
  acceptsImageReferences,
  declaredFormats,
  draftFormats,
  formatName,
  mediaKinds,
  mediaLabels,
  normalizeInputFormats,
  readChatCapabilities,
  setVisionCapability,
} from './inputMediaFormats';
import type { RouteDraft } from './routeFormHelpers';

type VideoReferences = NonNullable<ModelAutofillItem['videoReferences']>;
const MAX_VIDEO_INPUTS = 16;

export interface AppliedAutofillSummary extends Omit<ModelAutofillFields, 'inputFormats'> {
  inputFormats?: Partial<InputMediaFormats>;
  videoReferences?: VideoReferences;
  maxInputs?: number;
}

const WARNING_LABELS: Record<ModelAutofillItem['warnings'][number], string> = {
  ...SPEC_WARNING_LABELS,
  ONELINK_UNCONFIRMED: 'OneLink 未确认该能力，以下官方配置仅供参考，请核实中转站支持后再发布',
  VISION_DISABLED_BY_ONELINK: 'OneLink 判定该型号不支持图片输入',
  ONELINK_REJECTS_IMAGE: 'OneLink 未声明图片输入，已跳过图片格式',
  ONELINK_REJECTS_VIDEO: 'OneLink 未声明视频输入，已跳过视频格式',
  ONELINK_REJECTS_AUDIO: 'OneLink 未声明音频输入，已跳过音频格式',
  UPSTREAM_FORMATS_FILTERED: '已过滤官方文档中平台不支持的格式',
};

const DOC_FAILURE_LABELS = {
  unsupported_vendor: '该路由暂无已映射的官方文档',
  upstream_unreachable: '官方文档不可达',
  parse_failed: '官方文档未给出完整格式',
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function sameValues(current: unknown, values: readonly string[]) {
  return (
    Array.isArray(current) &&
    current.length === values.length &&
    values.every((value, index) => current[index] === value)
  );
}

function referenceMaximum({ maxImages, maxVideos, maxAudios }: VideoReferences) {
  return Math.max(maxImages, maxVideos, maxAudios);
}

function videoInputsConfirmed(item: ModelAutofillItem) {
  return item.onelink.status === 'ok' && !item.warnings.includes('ONELINK_UNCONFIRMED');
}

/** Only actual changes are reported. Keep conflicting chat budgets visible to the form validator. */
export function applyModelAutofill(route: RouteDraft, item: ModelAutofillItem) {
  const { fields } = item;
  const videoReferences =
    route.operation === 'video.generate' &&
    item.videoReferences &&
    videoInputsConfirmed(item) &&
    referenceMaximum(item.videoReferences) <= MAX_VIDEO_INPUTS
      ? item.videoReferences
      : undefined;
  const applied: AppliedAutofillSummary = {};
  let next = route;
  if (route.operation === 'chat') {
    const meta = { ...readChatCapabilities(route) };
    for (const key of ['contextWindow', 'maxOutputTokens'] as const) {
      if (fields[key] !== undefined && fields[key] !== meta[key]) {
        meta[key] = fields[key];
        applied[key] = fields[key];
      }
    }
    const reasoning = isPlainObject(meta.reasoning) ? meta.reasoning : undefined;
    if (fields.reasoningSupported && reasoning?.supported !== true) {
      meta.reasoning = { ...reasoning, supported: true };
      applied.reasoningSupported = true;
    }
    if (fields.inputModalities) {
      const vision = fields.inputModalities.length === 2;
      if (
        !sameValues(meta.inputModalities, fields.inputModalities) ||
        (!vision && ('allowedInputImageTypes' in meta || hasChatImageBudget(route)))
      ) {
        setVisionCapability(meta, vision);
        applied.inputModalities = fields.inputModalities;
      }
    }
    next = { ...route, capabilityMetadata: meta };
  } else {
    const spec = route.paramSpec;
    if (!isPlainObject(spec)) return { next, applied };
    if (route.operation === 'image.generate') {
      if (!acceptsImageReferences(spec)) return { next, applied };
      const { maxReferenceImages } = fields;
      if (maxReferenceImages !== undefined && maxReferenceImages !== spec.maxReferenceImages) {
        next = { ...route, paramSpec: { ...spec, maxReferenceImages } };
        applied.maxReferenceImages = maxReferenceImages;
      }
    }
    if (route.operation === 'video.generate') {
      const { parameters } = spec;
      if (!isPlainObject(parameters)) return { next, applied };
      if (videoReferences) {
        const { maxImages, maxVideos, maxAudios } = videoReferences;
        // JSON edits can bypass the form's 0..16 integer constraint.
        const previous = Number(parameters.maxInputs ?? 0);
        const required = referenceMaximum(videoReferences);
        const maxInputs =
          Number.isSafeInteger(previous) && previous <= MAX_VIDEO_INPUTS
            ? Math.max(previous, required)
            : required;
        if (
          parameters.maxImages !== maxImages ||
          parameters.maxVideos !== maxVideos ||
          parameters.maxAudios !== maxAudios
        )
          applied.videoReferences = videoReferences;
        if (parameters.maxInputs !== maxInputs) applied.maxInputs = maxInputs;
        next = {
          ...route,
          paramSpec: { ...spec, parameters: { ...parameters, ...videoReferences, maxInputs } },
        };
      }
    }
  }

  // Only confirmed new limits may enable or disable kinds. Other suggestions update active MIME lists alone.
  if (fields.inputFormats || videoReferences) {
    const current = declaredFormats(next, route.operation);
    const formats = draftFormats(next);
    for (const kind of mediaKinds) {
      const suggestion = fields.inputFormats?.[kind];
      if (formats[kind].length && suggestion?.length) formats[kind] = suggestion;
      else if (!videoReferences) formats[kind] = current[kind];
      if (!sameValues(current[kind], formats[kind])) {
        applied.inputFormats ??= {};
        applied.inputFormats[kind] = formats[kind];
      }
    }
    if (applied.inputFormats || applied.videoReferences)
      next = normalizeInputFormats(next, formats);
  }
  return { next: Object.keys(applied).length ? next : route, applied };
}

function referenceSummary({ maxImages, maxVideos, maxAudios }: VideoReferences) {
  return `${maxImages} 图 / ${maxVideos} 视频 / ${maxAudios} 音频`;
}

function specParts(operation: RouteDraft['operation'], applied: AppliedAutofillSummary) {
  const parts: string[] = [];
  if (applied.contextWindow !== undefined)
    parts.push('上下文 ' + applied.contextWindow.toLocaleString('zh-CN'));
  if (applied.maxOutputTokens !== undefined)
    parts.push('最大输出 ' + applied.maxOutputTokens.toLocaleString('zh-CN'));
  if (applied.reasoningSupported) parts.push('思考模式');
  if (applied.inputModalities)
    parts.push(applied.inputModalities.length === 2 ? '视觉图片输入' : '仅文本输入');
  if (applied.maxReferenceImages !== undefined)
    parts.push('参考图上限 ' + applied.maxReferenceImages);
  if (applied.videoReferences) parts.push('参考上限 ' + referenceSummary(applied.videoReferences));
  if (applied.maxInputs !== undefined) parts.push('媒体总输入上限 ' + applied.maxInputs);
  for (const kind of mediaKinds) {
    const values = applied.inputFormats?.[kind];
    if (!values) continue;
    const label = operation === 'audio.clone' ? '音频样本' : '输入' + mediaLabels[kind];
    parts.push(label + (values.length ? ' ' + values.map(formatName).join('/') : '已关闭'));
  }
  return parts;
}

export function autofillFeedback(item: ModelAutofillItem, applied: AppliedAutofillSummary) {
  const { onelink, officialDocs, videoReferences, contextRange, maxOutputRange } = item;
  let documentNote: string | undefined;
  if (officialDocs.status !== 'ok' && officialDocs.status !== 'skipped') {
    documentNote = DOC_FAILURE_LABELS[officialDocs.status];
    if (officialDocs.reason === 'NO_MEDIA_INPUT') documentNote = '当前没有可回填格式的媒体输入';
    if (officialDocs.reason === 'REFERENCE_LIMITS_MISSING')
      documentNote = '官方文档未给出该型号的参考上限';
  }
  const notes = [
    onelink.status === 'not_found' ? 'OneLink 未找到该型号' : null,
    onelink.status === 'failed' ? 'OneLink 查询失败' : null,
    documentNote,
    contextRange ? '上下文区间 ' + formatSpecRange(contextRange) : null,
    maxOutputRange ? '最大输出区间 ' + formatSpecRange(maxOutputRange) : null,
    item.ignoredFormats?.length ? '已忽略 ' + item.ignoredFormats.map(formatName).join('/') : null,
    videoReferences && referenceMaximum(videoReferences) > MAX_VIDEO_INPUTS
      ? `官方参考上限 ${referenceSummary(videoReferences)} 超出平台单路由上限 ${MAX_VIDEO_INPUTS}，请人工换算`
      : videoReferences && !videoInputsConfirmed(item)
        ? `官方参考上限 ${referenceSummary(videoReferences)}，未写入草稿`
        : null,
  ].filter(Boolean);
  const parts = specParts(item.operation, applied);
  const failed = !parts.length;
  const summary = failed
    ? item.status === 'failed'
      ? '没有可预填的字段'
      : '未回填，当前草稿没有可更新的字段'
    : '已回填 ' + parts.join(' · ');
  const warnings = item.warnings.map((warning) => WARNING_LABELS[warning]);
  return { message: [...warnings, summary, ...notes].join('；'), failed };
}
