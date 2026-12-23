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
type MediaKind = keyof InputMediaFormats;
const MAX_VIDEO_INPUTS = 16;
const referenceKeys = { image: 'maxImages', video: 'maxVideos', audio: 'maxAudios' } as const;

interface AppliedAutofillSummary extends Omit<ModelAutofillFields, 'inputFormats'> {
  inputFormats?: Partial<InputMediaFormats>;
  videoReferences?: Partial<VideoReferences>;
  maxInputs?: number;
}

export type AutofillRowId =
  | Exclude<keyof ModelAutofillFields, 'inputFormats'>
  | keyof VideoReferences
  | 'maxInputs'
  | `inputFormats.${MediaKind}`;

export interface AutofillDiffRow {
  id: AutofillRowId;
  label: string;
  before: string;
  after: string;
  source: 'OneLink' | '官方文档';
  checked: boolean;
  disabled: boolean;
  disabledReason?: string;
  autoLinked?: boolean;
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

const SOURCES: Record<AutofillRowId, AutofillDiffRow['source']> = {
  contextWindow: 'OneLink',
  maxOutputTokens: 'OneLink',
  inputModalities: 'OneLink',
  reasoningSupported: 'OneLink',
  resolutions: 'OneLink',
  'inputFormats.image': '官方文档',
  'inputFormats.video': '官方文档',
  'inputFormats.audio': '官方文档',
  maxReferenceImages: '官方文档',
  maxImages: '官方文档',
  maxVideos: '官方文档',
  maxAudios: '官方文档',
  maxInputs: '官方文档',
};

function referenceSummary({ maxImages, maxVideos, maxAudios }: VideoReferences) {
  return `${maxImages} 图 / ${maxVideos} 视频 / ${maxAudios} 音频`;
}

function numberLabel(value: unknown) {
  if (value == null) return '未设置';
  return typeof value === 'number' ? value.toLocaleString('zh-CN') : '无效值';
}

function formatList(values: string[]) {
  return values.map(formatName).join(' / ') || '未设置';
}

function visionLabels(route: RouteDraft, vision: boolean) {
  const meta = readChatCapabilities(route);
  let before = !Array.isArray(meta.inputModalities)
    ? '未设置'
    : chatSupportsVision(meta)
      ? '视觉图片输入'
      : '仅文本输入';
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
  return { before: before === after ? before + '（自定义）' : before, after };
}

type AddRow = (
  id: AutofillRowId,
  label: string,
  before: string,
  after: string,
  state?: Pick<AutofillDiffRow, 'disabledReason' | 'autoLinked'>,
) => boolean;

function applyVideoLimits(
  parameters: Record<string, unknown>,
  limits: VideoReferences,
  current: InputMediaFormats,
  applied: AppliedAutofillSummary,
  add: AddRow,
) {
  let hasLimitChanges = false;
  let required = 0;
  for (const kind of mediaKinds) {
    const key = referenceKeys[kind];
    const value = limits[key];
    if (parameters[key] !== value) {
      hasLimitChanges = true;
      const label = kind === 'image' ? '参考图上限' : `参考${mediaLabels[kind]}上限`;
      const clearing = value === 0 && current[kind].length > 0;
      const before =
        numberLabel(parameters[key]) + (clearing ? ' · 格式 ' + formatList(current[kind]) : '');
      const after = clearing ? `0（清除${mediaLabels[kind]}格式）` : String(value);
      if (add(key, label, before, after)) {
        applied.videoReferences ??= {};
        applied.videoReferences[key] = value;
        if (clearing) {
          applied.inputFormats ??= {};
          applied.inputFormats[kind] = [];
        }
      }
    }
    required = Math.max(required, applied.videoReferences?.[key] ?? (Number(parameters[key]) || 0));
  }

  // A stale total is independently selectable only when all three limits already match.
  if (hasLimitChanges && !applied.videoReferences) return;
  const previous = parameters.maxInputs;
  if (
    typeof previous === 'number' &&
    Number.isSafeInteger(previous) &&
    previous >= required &&
    previous <= MAX_VIDEO_INPUTS
  )
    return;
  const linked = {
    autoLinked: hasLimitChanges,
    disabledReason: hasLimitChanges ? '随所选参考上限自动联动' : undefined,
  };
  if (add('maxInputs', '媒体总输入上限', numberLabel(previous), String(required), linked))
    applied.maxInputs = required;
}

/** Offer all changes against the original draft, applying only the effective selection. */
export function applyModelAutofill(
  route: RouteDraft,
  item: ModelAutofillItem,
  selectedIds?: ReadonlySet<AutofillRowId>,
) {
  const { fields } = item;
  const applied: AppliedAutofillSummary = {};
  const rows: AutofillDiffRow[] = [];
  const current = declaredFormats(route, route.operation);
  let applicable = Object.keys(fields).some((key) => key !== 'inputFormats');
  let next = route;

  const add: AddRow = (id, label, before, after, state = {}) => {
    const disabled = !!state.disabledReason;
    const checked = !!state.autoLinked || (!disabled && (selectedIds?.has(id) ?? true));
    rows.push({ id, label, before, after, source: SOURCES[id], checked, disabled, ...state });
    return checked;
  };

  function offerFormat(kind: MediaKind, values: string[] | undefined, disabledReason?: string) {
    if (!values) return;
    applicable = true;
    if (sameValues(current[kind], values)) return;
    const label = route.operation === 'audio.clone' ? '音频样本' : '输入' + mediaLabels[kind];
    const after = values.length ? formatList(values) : '已关闭';
    if (add(`inputFormats.${kind}`, label, formatList(current[kind]), after, { disabledReason })) {
      applied.inputFormats ??= {};
      applied.inputFormats[kind] = values;
    }
  }

  if (route.operation === 'chat') {
    const meta = { ...readChatCapabilities(route) };
    for (const key of ['contextWindow', 'maxOutputTokens'] as const) {
      const value = fields[key];
      if (value === undefined || value === meta[key]) continue;
      const label = key === 'contextWindow' ? '上下文窗口' : '最大输出 Token';
      if (add(key, label, numberLabel(meta[key]), numberLabel(value))) {
        meta[key] = value;
        applied[key] = value;
      }
    }
    const reasoning = isPlainObject(meta.reasoning) ? meta.reasoning : undefined;
    if (fields.reasoningSupported && reasoning?.supported !== true) {
      const before = reasoning?.supported === false ? '关闭' : '未设置';
      if (add('reasoningSupported', '思考模式', before, '开启')) {
        meta.reasoning = { ...reasoning, supported: true };
        applied.reasoningSupported = true;
      }
    }
    const hadVision = chatSupportsVision(meta);
    const vision = fields.inputModalities ? fields.inputModalities.length === 2 : hadVision;
    if (
      fields.inputModalities &&
      (!sameValues(meta.inputModalities, fields.inputModalities) ||
        (!vision && ('allowedInputImageTypes' in meta || hasChatImageBudget(route))))
    ) {
      const { before, after } = visionLabels(route, vision);
      if (add('inputModalities', '输入能力', before, after)) {
        setVisionCapability(meta, vision);
        applied.inputModalities = fields.inputModalities;
      }
    }
    next = { ...route, capabilityMetadata: meta };
    if (vision && fields.inputFormats?.image.length) {
      offerFormat(
        'image',
        fields.inputFormats.image,
        chatSupportsVision(meta) ? undefined : '需先勾选开启视觉',
      );
    }
    if (!hadVision && vision && applied.inputModalities && !applied.inputFormats)
      next = normalizeInputFormats(next);
  } else {
    const spec = route.paramSpec;
    if (!isPlainObject(spec)) return { next, applied, rows, applicable: false };
    if (route.operation === 'image.generate') {
      if (!acceptsImageReferences(spec)) return { next, applied, rows, applicable: false };
      const { maxReferenceImages } = fields;
      if (
        maxReferenceImages !== undefined &&
        maxReferenceImages !== spec.maxReferenceImages &&
        add(
          'maxReferenceImages',
          '参考图上限',
          numberLabel(spec.maxReferenceImages),
          numberLabel(maxReferenceImages),
        )
      ) {
        next = { ...route, paramSpec: { ...spec, maxReferenceImages } };
        applied.maxReferenceImages = maxReferenceImages;
      }
      if (fields.inputFormats?.image.length) offerFormat('image', fields.inputFormats.image);
    }
    if (route.operation === 'audio.clone' && fields.inputFormats?.audio.length)
      offerFormat('audio', fields.inputFormats.audio);
    if (route.operation === 'video.generate') {
      const { parameters } = spec;
      if (!isPlainObject(parameters)) return { next, applied, rows, applicable: false };
      if (fields.resolutions?.length && !sameValues(parameters.resolutions, fields.resolutions)) {
        const previous = parameters.resolutions;
        const before = Array.isArray(previous) && previous.length ? previous.join(' / ') : '未设置';
        if (add('resolutions', '视频清晰度', before, fields.resolutions.join(' / '))) {
          applied.resolutions = [...fields.resolutions];
        }
      }
      const limits =
        item.videoReferences &&
        videoInputsConfirmed(item) &&
        referenceMaximum(item.videoReferences) <= MAX_VIDEO_INPUTS
          ? item.videoReferences
          : undefined;
      if (limits) {
        applicable = true;
        applyVideoLimits(parameters, limits, current, applied, add);
      }
      const updated: Record<string, unknown> = { ...parameters, ...applied.videoReferences };
      if (applied.resolutions) updated.resolutions = applied.resolutions;
      if (applied.maxInputs !== undefined) updated.maxInputs = applied.maxInputs;
      next = { ...route, paramSpec: { ...spec, parameters: updated } };
      // Candidates remain visible even if their enabling limit is currently unchecked.
      const defaults =
        limits &&
        draftFormats({
          ...route,
          paramSpec: { ...spec, parameters: { ...parameters, ...limits } },
        });
      for (const kind of mediaKinds) {
        const key = referenceKeys[kind];
        const wasActive = Number(parameters[key]) > 0;
        if (limits ? limits[key] === 0 : !wasActive) {
          if (limits && parameters[key] === 0) offerFormat(kind, []);
          continue;
        }
        const suggestion = fields.inputFormats?.[kind];
        const disabledReason =
          !wasActive && !applied.videoReferences?.[key] ? '需先勾选开启对应参考上限' : undefined;
        offerFormat(kind, suggestion?.length ? suggestion : defaults?.[kind], disabledReason);
        if (
          !wasActive &&
          applied.videoReferences?.[key] &&
          defaults &&
          !applied.inputFormats?.[kind]
        ) {
          applied.inputFormats ??= {};
          applied.inputFormats[kind] = defaults[kind];
        }
      }
    }
  }
  if (applied.inputFormats)
    next = normalizeInputFormats(next, { ...current, ...applied.inputFormats });
  return { next: Object.keys(applied).length ? next : route, applied, rows, applicable };
}

export function buildAutofillPreview(
  route: RouteDraft,
  item: ModelAutofillItem,
  selectedIds?: ReadonlySet<AutofillRowId>,
) {
  const { next, rows, applicable } = applyModelAutofill(route, item, selectedIds);
  const selectedCount = rows.filter((row) => row.checked).length;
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
  return { next, rows, message: notes.join('；'), selectedCount, totalCount: rows.length };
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
