import type { parseRouteJson } from '../api';
import type { MediaProtocol, ProviderOperation, TemplatesListResponse } from '../types';
import { emptyInputFormats, sampleInputs } from './inputMediaFormats';
import { readChatContextWindow } from './chatContextWindow';

export type RouteDraft = ReturnType<typeof parseRouteJson>;

export interface RouteFormDrivers {
  chat: string[];
  image: string[];
  video?: string[];
  audio?: string[];
}

export const KLING_IMAGE_EXPAND_PATH = '/kling/v1/images/editing/expand';

export const KLING_IMAGE_ENDPOINTS = [
  {
    submitPath: '/kling/v1/images/generations',
    label: '标准生图 (/kling/v1/images/generations)',
    referenceFormat: 'image' as const,
    maxReferenceImages: 1,
  },
  {
    submitPath: '/kling/v1/images/omni-image',
    label: 'Omni 融合生图 (/kling/v1/images/omni-image)',
    referenceFormat: 'image_list' as const,
    maxReferenceImages: 16,
  },
  {
    submitPath: KLING_IMAGE_EXPAND_PATH,
    label: `原生扩图 (${KLING_IMAGE_EXPAND_PATH})`,
    referenceFormat: 'image' as const,
    maxReferenceImages: 1,
  },
] as const;

export const IMAGE_DRIVER_DEFAULTS = {
  'volcengine-ark-images': {
    vendor: 'volcengine',
    submitPath: '/volc/api/v3/images/generations',
    requiresAsync: false,
  },
  'openai-images': {
    vendor: 'openai',
    submitPath: '/v1/images/generations',
    editPath: '/v1/images/edits',
    requiresAsync: false,
  },
  'kling-images': {
    vendor: 'kling',
    submitPath: '/kling/v1/images/generations',
    requiresAsync: true,
  },
  'vidu-images': {
    vendor: 'vidu',
    submitPath: '/vidu/ent/v2/reference2image',
    queryPathTemplate: '/vidu/ent/v2/tasks/{task_id}/creations',
    requiresAsync: true,
  },
} as const;

export type KnownImageDriver = keyof typeof IMAGE_DRIVER_DEFAULTS;

export function isKnownImageDriver(driver: string): driver is KnownImageDriver {
  return Object.hasOwn(IMAGE_DRIVER_DEFAULTS, driver);
}

export function findKlingImageEndpoint(submitPath: string) {
  const trimmed = submitPath.trim();
  return KLING_IMAGE_ENDPOINTS.find((item) => item.submitPath === trimmed) ?? null;
}

export function deriveImageQueryPath(driver: string, submitPath: string): string {
  if (driver === 'vidu-images') {
    return IMAGE_DRIVER_DEFAULTS['vidu-images'].queryPathTemplate;
  }
  if (driver === 'kling-images') {
    const trimmed = submitPath.trim();
    return trimmed ? `${trimmed}/{task_id}` : '';
  }
  return '';
}

export function defaultRouteSourceVersion(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function ensureRouteProvenance(route: RouteDraft): RouteDraft {
  const sourceKind =
    route.sourceKind === 'protocol-reference' || route.sourceKind === 'runtime-observation'
      ? route.sourceKind
      : 'protocol-reference';
  const source =
    typeof route.source === 'string' && route.source.trim() ? route.source : 'admin-console';
  const sourceVersion =
    typeof route.sourceVersion === 'string' && route.sourceVersion.trim()
      ? route.sourceVersion
      : defaultRouteSourceVersion();
  if (
    route.sourceKind === sourceKind &&
    route.source === source &&
    route.sourceVersion === sourceVersion
  ) {
    return route;
  }
  return { ...route, sourceKind, source, sourceVersion };
}

export const VIDEO_MODE_OPTIONS = [
  { value: 'text_to_video', label: '文生视频' },
  { value: 'first_frame', label: '首帧图生' },
  { value: 'last_frame', label: '尾帧图生' },
  { value: 'start_end', label: '首尾帧' },
  { value: 'full', label: '全能多参考' },
  { value: 'reference_subjects', label: '主体参考' },
  { value: 'video_ref', label: '视频参考' },
  { value: 'video_edit', label: '视频编辑' },
] as const;

export const VIDEO_DRIVER_SUBMIT_PATHS: Record<string, readonly string[]> = {
  'volcengine-ark-videos': ['/volc/api/v3/contents/generations/tasks'],
  'kling-videos': [
    '/kling/v1/videos/text2video',
    '/kling/v1/videos/image2video',
    '/kling/v1/videos/multi-image2video',
    '/kling/v1/videos/omni-video',
  ],
  'vidu-videos': [
    '/vidu/ent/v2/text2video',
    '/vidu/ent/v2/img2video',
    '/vidu/ent/v2/start-end2video',
    '/vidu/ent/v2/reference2video',
  ],
  'veo-videos': ['/v1beta/models/{model}:predictLongRunning'],
  'happyhorse-videos': ['/happyhorse/v1/services/aigc/video-generation/video-synthesis'],
};

export function deriveVideoQueryPath(driver: string, submitPath: string): string {
  if (driver === 'volcengine-ark-videos') {
    return '/volc/api/v3/contents/generations/tasks/{task_id}';
  }
  if (driver === 'kling-videos') {
    return submitPath ? `${submitPath}/{task_id}` : '';
  }
  if (driver === 'vidu-videos') {
    return '/vidu/ent/v2/tasks/{task_id}/creations';
  }
  if (driver === 'veo-videos') {
    return '/v1beta/operations/{task_id}';
  }
  if (driver === 'happyhorse-videos') {
    return '/happyhorse/v1/tasks/{task_id}';
  }
  return '';
}

export const AUDIO_OPERATION_PROTOCOLS: Record<
  Extract<ProviderOperation, `audio.${string}`>,
  { driver: string; submitPath: string; vendor: string }
> = {
  'audio.voices.list': {
    driver: 'minimax-voices',
    submitPath: '/minimax/v1/get_voice',
    vendor: 'minimax',
  },
  'audio.tts': {
    driver: 'minimax-tts',
    submitPath: '/minimax/v1/t2a_v2',
    vendor: 'minimax',
  },
  'audio.clone': {
    driver: 'minimax-clone',
    submitPath: '/minimax/v1/t2a_pro/voice_clone',
    vendor: 'minimax',
  },
};

export const AUDIO_FORMAT_OPTIONS = ['mp3', 'wav', 'flac'] as const;

export function createEmptyVideoParameters(): Record<string, unknown> {
  return {
    ratios: [],
    resolutions: [],
    durations: [],
    maxPromptCodepoints: 2000,
    maxImages: 0,
    maxVideos: 0,
    maxAudios: 0,
    allowedInputMedia: emptyInputFormats(),
    maxInputs: 0,
    maxSubjects: 0,
    maxSubjectImages: 0,
    generateAudio: false,
    watermark: false,
    offPeak: false,
    audioSettings: [],
    requiresResolution: false,
    referenceAudioRequiresVisual: false,
    referenceDurations: [],
  };
}

export function createDefaultAudioParamSpec(operation: ProviderOperation): Record<string, unknown> {
  return {
    speed: { min: 0.5, max: 2, default: 1 },
    volume: { min: 0.01, max: 10, default: 1 },
    pitch: { min: -12, max: 12, default: 0 },
    formats: ['mp3'],
    defaultFormat: 'mp3',
    textMaxCodePoints: 10000,
    textMaxBytes: 81920,
    ...(operation === 'audio.clone' ? { allowedSampleTypes: [...sampleInputs] } : {}),
    sampleMaxBytes: 20971520,
    sampleMinSeconds: 10,
    sampleMaxSeconds: 300,
  };
}

export function validateChatOutputBudget(route: RouteDraft): string | null {
  if (route.operation !== 'chat') return null;
  const metadata = route.capabilityMetadata as Record<string, unknown> | undefined;
  const maxOutputTokens = metadata?.maxOutputTokens;
  if (maxOutputTokens === undefined) return null;
  if (
    typeof maxOutputTokens !== 'number' ||
    !Number.isSafeInteger(maxOutputTokens) ||
    maxOutputTokens < 1
  ) {
    return '最大输出 Token 必须是正整数。';
  }
  const contextWindow = readChatContextWindow(route);
  if (contextWindow !== null && maxOutputTokens > contextWindow) {
    return `最大输出 Token 不能超过上下文窗口（${contextWindow}）。`;
  }
  return null;
}

export function imageRouteChoices(route: Record<string, unknown>) {
  const spec = route.paramSpec as Record<string, unknown> | undefined;
  return {
    recommendedSizes: Array.isArray(spec?.allowedSizes) ? (spec.allowedSizes as string[]) : [],
    recommendedAspectRatios: Array.isArray(spec?.allowedAspectRatios)
      ? (spec.allowedAspectRatios as string[])
      : [],
    recommendedOutputFormats: Array.isArray(spec?.allowedOutputFormats)
      ? (spec.allowedOutputFormats as string[])
      : [],
  };
}

export function splitCsvTokens(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(',')
        .map((token) => token.trim())
        .filter(Boolean),
    ),
  ];
}

export function parsePositiveIntCsv(raw: string): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const token of raw.split(',')) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    const parsed = Number(trimmed);
    if (Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 120 && !seen.has(parsed)) {
      seen.add(parsed);
      out.push(parsed);
    }
  }
  return out;
}

export function createScaffoldRoute(
  operation: ProviderOperation,
  drivers: TemplatesListResponse['drivers'],
  rawModelId?: string,
  protocol?: MediaProtocol,
): RouteDraft {
  const base: Record<string, unknown> = {
    providerType: 'onelink',
    ...(rawModelId ? { rawModelId } : {}),
    operation,
    enabled: true,
    sourceKind: 'protocol-reference',
    source: 'admin-console',
    sourceVersion: defaultRouteSourceVersion(),
  };
  if (operation === 'chat') {
    return {
      ...base,
      operation: 'chat',
      classification: 'chat',
      vendor: '',
      driver: drivers.chat[0] ?? '',
      submitPath: '/v1/chat/completions',
      capabilityMetadata: { inputModalities: ['text'] },
    };
  }
  if (operation === 'image.generate') {
    const driver = protocol?.driver ?? drivers.image[0] ?? '';
    const defaults = isKnownImageDriver(driver) ? IMAGE_DRIVER_DEFAULTS[driver] : null;
    const submitPath = protocol?.submitPath ?? defaults?.submitPath ?? '';
    const requiresAsync = defaults?.requiresAsync ?? false;
    const queryPathTemplate = deriveImageQueryPath(driver, submitPath);
    return {
      ...base,
      operation: 'image.generate',
      classification: 'image',
      vendor: defaults?.vendor ?? '',
      driver,
      submitPath,
      ...(queryPathTemplate ? { queryPathTemplate } : {}),
      paramSpec: {
        supportedOperations: ['generate'],
        requiresAsync,
        maxN: 1,
        allowExplicitN: driver !== 'vidu-images',
        allowedSizes: null,
        allowCustomDimensions: false,
        maxReferenceImages: 0,
        allowGenerateReferences: false,
        allowedInputImageTypes: [],
        allowMaskPng: false,
        allowOutpaintGeometry: false,
        allowedQualities: [],
        allowedBackgrounds: [],
        allowedModerations: [],
        allowedOutputFormats: [],
        allowOutputCompression: false,
        allowUserField: false,
        allowedAspectRatios: [],
        allowWatermarkOverride: driver === 'volcengine-ark-images',
        async: requiresAsync
          ? { operations: ['generate'], maxQueries: 120, maxAgeSeconds: 600 }
          : null,
      },
      requestDefaults: driver === 'volcengine-ark-images' ? { watermark: false } : {},
      outputSpec: { fixedOutputFormat: null },
    };
  }
  if (operation === 'video.generate') {
    const driver = protocol?.driver ?? drivers.video[0] ?? '';
    const submitPath = protocol?.submitPath ?? VIDEO_DRIVER_SUBMIT_PATHS[driver]?.[0] ?? '';
    const queryPathTemplate =
      protocol?.queryPathTemplate ?? deriveVideoQueryPath(driver, submitPath);
    const modes = protocol?.supportedModes ?? ['text_to_video'];
    return {
      ...base,
      operation: 'video.generate',
      classification: 'video',
      vendor: '',
      driver,
      submitPath,
      ...(queryPathTemplate ? { queryPathTemplate } : {}),
      paramSpec: {
        supportedModes: modes,
        parameters: createEmptyVideoParameters(),
      },
      requestDefaults: {},
      outputSpec: {},
      capabilityMetadata: {
        video: { modes, cancellation: { supported: false } },
      },
    };
  }
  const spec = AUDIO_OPERATION_PROTOCOLS[operation];
  return {
    ...base,
    operation,
    classification: 'voice',
    vendor: spec.vendor,
    driver: spec.driver,
    submitPath: spec.submitPath,
    paramSpec: operation === 'audio.voices.list' ? {} : createDefaultAudioParamSpec(operation),
    requestDefaults: {},
    outputSpec: {},
    capabilityMetadata: {},
  };
}
