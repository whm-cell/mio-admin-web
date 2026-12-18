import type { parseRouteJson } from '../api';
import type { InputFormatFetchItem, InputMediaFormats } from '../inputFormatTypes';
import type { ProviderOperation } from '../types';

type Route = ReturnType<typeof parseRouteJson>;
type Kind = keyof InputMediaFormats;
type Fields = Record<string, unknown>;

export const mediaKinds = ['image', 'video', 'audio'] as const;
export const mediaLabels = { image: '图片', video: '视频', audio: '音频' };

// Keep canonical spellings and the three input ceilings aligned with Mio's media-formats.ts.
const names: Record<string, string> = {
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'image/gif': 'GIF',
  'image/tiff': 'TIFF',
  'image/bmp': 'BMP',
  'image/heic': 'HEIC',
  'image/heif': 'HEIF',
  'video/mp4': 'MP4',
  'video/quicktime': 'MOV',
  'video/webm': 'WebM',
  'video/x-matroska': 'MKV',
  'video/x-msvideo': 'AVI',
  'audio/mpeg': 'MP3',
  'audio/wav': 'WAV',
  'audio/mp4': 'M4A',
  'audio/flac': 'FLAC',
  'audio/aac': 'AAC',
  'audio/ogg': 'OGG',
};

export const imageInputs = ['image/jpeg', 'image/png', 'image/webp'];
export const sampleInputs = ['audio/mpeg', 'audio/wav', 'audio/mp4'];
const videoDefaults = {
  image: imageInputs,
  video: ['video/mp4', 'video/quicktime'],
  audio: ['audio/mpeg', 'audio/wav'],
};

export function formatName(mime: string) {
  return Object.hasOwn(names, mime) ? names[mime] : mime.split('/').at(-1)!.toUpperCase();
}

export function formatOptions(operation: ProviderOperation, kind: Kind): string[] {
  if (operation === 'video.generate')
    return Object.keys(names).filter((mime) => mime.startsWith(kind + '/'));
  if (operation === 'audio.clone' && kind === 'audio') return sampleInputs;
  if ((operation === 'chat' || operation === 'image.generate') && kind === 'image')
    return imageInputs;
  return [];
}

export function readChatCapabilities(route: Fields): Fields {
  const meta = route.capabilityMetadata;
  return meta && typeof meta === 'object' && !Array.isArray(meta) ? (meta as Fields) : {};
}

export function chatSupportsVision(meta: Fields): boolean {
  return Array.isArray(meta.inputModalities) && meta.inputModalities.includes('image');
}

export const VISION_BUDGET_FIELDS = [
  { key: 'maxRequestImages', label: '单次最大图片数 (1..16)', max: 16 },
  { key: 'maxRequestImageBytes', label: '单次图片总字节 (1..20971520)', max: 20_971_520 },
  { key: 'requestImagePixelBudget', label: '像素总预算 (1..16777216)', max: 16_777_216 },
  { key: 'requestImageMaxBytes', label: '单图最大字节 (1..10485760)', max: 10_485_760 },
] as const;

/** Vision off also drops the image MIME list and budgets the contract ties to image input. */
export function setVisionCapability(meta: Fields, enabled: boolean) {
  meta.inputModalities = enabled ? ['text', 'image'] : ['text'];
  if (enabled) return;
  delete meta.allowedInputImageTypes;
  for (const { key } of VISION_BUDGET_FIELDS) delete meta[key];
}

export function acceptsImageReferences(spec: Fields) {
  const ops = spec.supportedOperations;
  return (
    spec.allowGenerateReferences === true ||
    (Array.isArray(ops) && (ops.includes('edit') || ops.includes('outpaint')))
  );
}

export function emptyInputFormats(): InputMediaFormats {
  return { image: [], video: [], audio: [] };
}

// Read the declaration as stored. Only drafts get defaults, never summaries or patch previews.
export function declaredFormats(
  route: Fields | null,
  operation: ProviderOperation,
): InputMediaFormats {
  const formats = emptyInputFormats();
  if (!route) return formats;
  const spec = route.paramSpec as Fields | undefined;
  if (operation === 'video.generate') {
    const params = spec?.parameters as Fields | undefined;
    const media = params?.allowedInputMedia as InputMediaFormats | undefined;
    for (const kind of mediaKinds) {
      if (Array.isArray(media?.[kind])) formats[kind] = media[kind];
    }
  } else if (operation === 'audio.clone') {
    if (Array.isArray(spec?.allowedSampleTypes)) formats.audio = spec.allowedSampleTypes;
  } else if (operation === 'chat' || operation === 'image.generate') {
    const owner = operation === 'chat' ? readChatCapabilities(route) : spec;
    if (Array.isArray(owner?.allowedInputImageTypes)) formats.image = owner.allowedInputImageTypes;
  }
  return formats;
}

export function inputCapabilities(route: Fields, operation: ProviderOperation) {
  const spec = route.paramSpec as Fields | undefined;
  const params = spec?.parameters as Fields | undefined;
  return operation === 'video.generate'
    ? {
        image: Number(params?.maxImages) > 0,
        video: Number(params?.maxVideos) > 0,
        audio: Number(params?.maxAudios) > 0,
      }
    : {
        image:
          operation === 'chat'
            ? chatSupportsVision(readChatCapabilities(route))
            : operation === 'image.generate' && !!spec && acceptsImageReferences(spec),
        video: false,
        audio: operation === 'audio.clone',
      };
}

export function hasMediaInputs(route: Fields | null, operation: ProviderOperation) {
  return !!route && Object.values(inputCapabilities(route, operation)).some(Boolean);
}

export function draftFormats(route: Route): InputMediaFormats {
  const { operation } = route;
  const enabled = inputCapabilities(route, operation);
  const current = declaredFormats(route, operation);
  const formats = emptyInputFormats();
  for (const kind of mediaKinds) {
    if (!enabled[kind]) continue;
    const options = formatOptions(operation, kind);
    const valid = [...new Set(current[kind].filter((mime) => options.includes(mime)))];
    const defaults = operation === 'video.generate' ? videoDefaults[kind] : options;
    formats[kind] = valid.length ? valid : [...defaults];
  }
  return formats;
}

export function normalizeInputFormats(route: Route, formats = draftFormats(route)): Route {
  if (route.operation === 'chat') {
    const meta = { ...readChatCapabilities(route) };
    if (formats.image.length) meta.allowedInputImageTypes = formats.image;
    else if ('allowedInputImageTypes' in meta) delete meta.allowedInputImageTypes;
    else return route;
    return { ...route, capabilityMetadata: meta };
  }
  const spec = { ...(route.paramSpec as Fields | undefined) };
  switch (route.operation) {
    case 'image.generate':
      if (!route.paramSpec) return route;
      spec.allowedInputImageTypes = formats.image;
      break;
    case 'video.generate':
      // A route without a runtime parameter declaration must remain unconfigured.
      if (!spec.parameters) return route;
      spec.parameters = { ...(spec.parameters as Fields), allowedInputMedia: formats };
      break;
    case 'audio.clone':
      spec.allowedSampleTypes = formats.audio;
      break;
    default:
      if (!('allowedSampleTypes' in spec)) return route;
      delete spec.allowedSampleTypes;
  }
  return { ...route, paramSpec: spec };
}

export function fetchFeedback(item: InputFormatFetchItem) {
  switch (item.status) {
    case 'unsupported_vendor':
      return '该路由暂无可用的官方文档，请手动勾选或导入离线 JSON。';
    case 'upstream_unreachable':
      return '官方页面不可达，请手动勾选或导入离线 JSON。';
    case 'parse_failed':
      return '官方文档未提供完整的可用格式，请手动勾选或导入离线 JSON。';
    case 'ok': {
      const ignored = item.ignoredUpstreamFormats.map(formatName);
      const warnings = item.warnings.flatMap((warning) => {
        if (warning !== 'UPSTREAM_FORMATS_FILTERED') return ['官方建议需人工核对'];
        return ignored.length ? [] : ['已过滤不支持的格式'];
      });
      return [ignored.length ? '已忽略 ' + ignored.join('/') : '', ...warnings]
        .filter(Boolean)
        .join('，');
    }
  }
}

export function formatsSummary(formats: InputMediaFormats | null, operation: ProviderOperation) {
  if (!formats) return '';
  return mediaKinds
    .flatMap((kind) => {
      const values = formats[kind];
      if (!values.length) return [];
      const label = operation === 'audio.clone' ? '样本' : '输入' + mediaLabels[kind];
      return [label + ' ' + values.map(formatName).join('/')];
    })
    .join(' · ');
}

export function routeFormatsSummary(route: Fields | null, operation: ProviderOperation) {
  return formatsSummary(declaredFormats(route, operation), operation);
}
