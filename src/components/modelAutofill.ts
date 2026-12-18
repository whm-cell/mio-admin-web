import type { InputMediaFormats } from '../inputFormatTypes';
import type { ModelAutofillFields, ModelAutofillItem } from '../modelAutofillTypes';
import { formatSpecRange, hasChatImageBudget, SPEC_WARNING_LABELS } from './ChatRouteForm';
import {
  acceptsImageReferences,
  chatSupportsVision,
  declaredFormats,
  draftFormats,
  formatName,
  mediaKinds,
  mediaLabels,
  normalizeInputFormats,
  readChatCapabilities,
  setVisionCapability,
  VISION_BUDGET_FIELDS,
} from './inputMediaFormats';
import type { RouteDraft } from './routeFormHelpers';

type VideoReferences = NonNullable<ModelAutofillItem['videoReferences']>;
const MAX_VIDEO_INPUTS = 16;

interface AppliedAutofillSummary extends Omit<ModelAutofillFields, 'inputFormats'> {
  inputFormats?: Partial<InputMediaFormats>;
  videoReferences?: VideoReferences;
  maxInputs?: number;
}

export interface AutofillDiffRow {
  key: keyof AppliedAutofillSummary;
  label: string;
  before: string;
  after: string;
  source: 'OneLink' | '官方文档';
}

const WARNING_LABELS: Record<ModelAutofillItem['warnings'][number], string> = {
  ...SPEC_WARNING_LABELS,
  CHANNEL_RESOLUTIONS_DIVERGED: '活跃线路清晰度有差异',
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
      const updated = { ...parameters };
      if (fields.resolutions?.length && !sameValues(parameters.resolutions, fields.resolutions)) {
        applied.resolutions = [...fields.resolutions];
        updated.resolutions = applied.resolutions;
      }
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
        Object.assign(updated, { maxImages, maxVideos, maxAudios, maxInputs });
      }
      next = { ...route, paramSpec: { ...spec, parameters: updated } };
    }
  }

  // A skipped suggestion should not be reported as matching the draft.
  let applicable = !!videoReferences || Object.keys(fields).some((key) => key !== 'inputFormats');
  // Only confirmed new limits may enable or disable kinds. Other suggestions update active MIME lists alone.
  if (fields.inputFormats || videoReferences) {
    const current = declaredFormats(next, route.operation);
    const formats = draftFormats(next);
    for (const kind of mediaKinds) {
      const suggestion = fields.inputFormats?.[kind];
      if (formats[kind].length && suggestion?.length) {
        formats[kind] = suggestion;
        applicable = true;
      } else if (!videoReferences) formats[kind] = current[kind];
      if (!sameValues(current[kind], formats[kind])) {
        applied.inputFormats ??= {};
        applied.inputFormats[kind] = formats[kind];
      }
    }
    if (applied.inputFormats || applied.videoReferences)
      next = normalizeInputFormats(next, formats);
  }
  return { next: Object.keys(applied).length ? next : route, applied, applicable };
}

const SOURCES: Record<AutofillDiffRow['key'], AutofillDiffRow['source']> = {
  contextWindow: 'OneLink',
  maxOutputTokens: 'OneLink',
  inputModalities: 'OneLink',
  reasoningSupported: 'OneLink',
  resolutions: 'OneLink',
  inputFormats: '官方文档',
  maxReferenceImages: '官方文档',
  videoReferences: '官方文档',
  maxInputs: '官方文档',
};

function referenceSummary({ maxImages, maxVideos, maxAudios }: Partial<VideoReferences>) {
  if (maxImages == null && maxVideos == null && maxAudios == null) return '未设置';
  return `${maxImages ?? '—'} 图 / ${maxVideos ?? '—'} 视频 / ${maxAudios ?? '—'} 音频`;
}

function numberLabel(value: unknown) {
  if (value == null) return '未设置';
  return typeof value === 'number' ? value.toLocaleString('zh-CN') : '无效值';
}

function formatList(values: string[]) {
  return values.map(formatName).join(' / ') || '未设置';
}

export function buildAutofillPreview(route: RouteDraft, item: ModelAutofillItem) {
  const { next, applied, applicable } = applyModelAutofill(route, item);
  const rows: AutofillDiffRow[] = [];
  function add(key: AutofillDiffRow['key'], label: string, before: string, after: string) {
    rows.push({ key, label, before, after, source: SOURCES[key] });
  }

  const meta = readChatCapabilities(route);
  for (const key of ['contextWindow', 'maxOutputTokens'] as const) {
    if (applied[key] === undefined) continue;
    const label = key === 'contextWindow' ? '上下文窗口' : '最大输出 Token';
    add(key, label, numberLabel(meta[key]), numberLabel(applied[key]));
  }
  if (applied.reasoningSupported) {
    const disabled = isPlainObject(meta.reasoning) && meta.reasoning.supported === false;
    add('reasoningSupported', '思考模式', disabled ? '关闭' : '未设置', '开启');
  }
  if (applied.inputModalities) {
    let before = !Array.isArray(meta.inputModalities)
      ? '未设置'
      : chatSupportsVision(meta)
        ? '视觉图片输入'
        : '仅文本输入';
    const vision = applied.inputModalities.length === 2;
    let after = vision ? '视觉图片输入' : '仅文本输入';
    if (!vision) {
      // Disabling vision also removes declared image settings, even on a text-only JSON draft.
      const cleared = [];
      if ('allowedInputImageTypes' in meta) {
        before += ' · 图片格式 ' + formatList(declaredFormats(route, 'chat').image);
        cleared.push('格式');
      }
      const budgets = VISION_BUDGET_FIELDS.filter(({ key }) => Object.hasOwn(meta, key));
      for (const { key, label } of budgets) {
        before += ` · ${label.split(' (')[0]} ${numberLabel(meta[key])}`;
      }
      if (budgets.length) cleared.push('预算');
      if (cleared.length) after += `（清除图片${cleared.join('与')}）`;
    }
    add('inputModalities', '输入能力', before === after ? before + '（自定义）' : before, after);
  }
  const spec = route.paramSpec as Record<string, unknown> | undefined;
  const params = (spec?.parameters ?? {}) as Record<string, unknown>;
  if (applied.resolutions) {
    const current = params.resolutions;
    const before = Array.isArray(current) && current.length ? current.join(' / ') : '未设置';
    add('resolutions', '视频清晰度', before, applied.resolutions.join(' / '));
  }
  if (applied.maxReferenceImages !== undefined)
    add(
      'maxReferenceImages',
      '参考图上限',
      numberLabel(spec?.maxReferenceImages),
      numberLabel(applied.maxReferenceImages),
    );
  if (applied.videoReferences)
    add(
      'videoReferences',
      '参考上限',
      referenceSummary(params),
      referenceSummary(applied.videoReferences),
    );
  if (applied.maxInputs !== undefined)
    add(
      'maxInputs',
      '媒体总输入上限',
      numberLabel(params.maxInputs),
      numberLabel(applied.maxInputs),
    );
  if (applied.inputFormats) {
    const current = declaredFormats(route, route.operation);
    for (const kind of mediaKinds) {
      const values = applied.inputFormats[kind];
      if (!values) continue;
      const label = route.operation === 'audio.clone' ? '音频样本' : '输入' + mediaLabels[kind];
      add(
        'inputFormats',
        label,
        formatList(current[kind]),
        values.length ? formatList(values) : '已关闭',
      );
    }
  }
  const notes = autofillNotes(item);
  if (!rows.length) {
    notes.unshift(
      item.status === 'failed'
        ? '没有可预填的字段'
        : applicable
          ? '未回填，可写入的字段与当前草稿一致'
          : '未回填，当前草稿没有可更新的字段',
    );
  }
  return { next, rows, message: notes.join('；') };
}

function autofillNotes(item: ModelAutofillItem) {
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
  const warnings = item.warnings.map((warning) => {
    const label = WARNING_LABELS[warning];
    if (warning !== 'CHANNEL_RESOLUTIONS_DIVERGED') return label;
    return item.commonResolutions?.length
      ? `${label}，公共交集为 ${item.commonResolutions.join(' / ')}`
      : `${label}，无公共交集`;
  });
  return [...warnings, ...notes];
}
