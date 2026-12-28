import { HookFrame } from './componentHarness';
import { vi } from 'vitest';
import { ModelTableWorkspace } from '../src/components/ModelTableWorkspace';
import type {
  AdminDynamicSceneModelState,
  AdminDynamicSceneView,
  AdminModelItem,
  RouteTemplateItem,
  TemplatesListResponse,
} from '../src/types';
export const timestamp = '2026-12-07T12:00:00.000Z';

export function makeModel(
  overrides: Partial<AdminModelItem> & { rawModelId: string },
): AdminModelItem {
  return {
    displayLabel: null,
    vendorLabel: 'volcengine',
    category: 'image',
    description: null,
    originSource: 'onelink-import',
    inBenchmarkCatalog: true,
    inLatestProbe: true,
    benchmarkMetadata: null,
    benchmarkLastSeenAt: timestamp,
    userDiscoveredCount: 0,
    userVerifiedChatCount: 0,
    userVerifiedImageCount: 0,
    userVerifiedVideoCount: 0,
    policy: {
      userVisible: true,
      displayLabel: null,
      callNotes: null,
      updatedBy: null,
      updatedAt: null,
    },
    chatRoute: null,
    imageRoute: {
      rawModelId: overrides.rawModelId,
      operation: 'image.generate',
      driver: 'volcengine-ark-images',
      vendor: 'volcengine',
      classification: 'image',
      submitPath: '/volc/api/v3/images/generations',
      enabled: true,
    },
    videoRoute: null,
    audioRoutes: [],
    chatRouteMeta: null,
    imageRouteMeta: {
      enabled: true,
      runtimeAvailable: true,
      declarationVersion: 1,
      driver: 'volcengine-ark-images',
      vendor: 'volcengine',
      updatedAt: timestamp,
    },
    videoRouteMeta: null,
    sceneBindings: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

export const onelinkModel = makeModel({
  rawModelId: 'doubao-seedream-5-0-260128',
  displayLabel: 'Seedream 5.0',
  originSource: 'onelink-import',
  inBenchmarkCatalog: true,
  inLatestProbe: false,
});

export const hiddenManualModel = makeModel({
  rawModelId: 'internal-upscale-pro',
  displayLabel: '内部超清专用',
  originSource: 'admin-manual',
  inBenchmarkCatalog: false,
  inLatestProbe: true,
  policy: {
    userVisible: false,
    displayLabel: '内部超清专用',
    callNotes: '仅内部超清垂直业务使用',
    updatedBy: 'admin',
    updatedAt: timestamp,
  },
  sceneBindings: [
    {
      sceneKey: 'image.smart_upscale',
      label: '智能超清',
      role: 'primary',
      priority: 0,
      enabled: true,
    },
  ],
});

export const sampleTemplate: RouteTemplateItem = {
  id: 'tpl-1',
  templateKey: 'seedream-5',
  label: '火山 Seedream 模板',
  description: '生图同步模板',
  operation: 'image.generate',
  vendor: 'volcengine',
  driver: 'volcengine-ark-images',
  routeTemplate: {
    operation: 'image.generate',
    vendor: 'volcengine',
    driver: 'volcengine-ark-images',
    classification: 'image',
    submitPath: '/volc/api/v3/images/generations',
    enabled: true,
  },
  uiHints: {},
  sortOrder: 10,
  updatedBy: 'admin',
  createdAt: timestamp,
  updatedAt: timestamp,
};

export const templatesResponse: TemplatesListResponse = {
  drivers: { chat: [], image: ['volcengine-ark-images'], video: [], audio: [] },
  categories: ['chat', 'image', 'video', 'voice', 'music'],
  items: [sampleTemplate],
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function pendingResponse<T = Response>() {
  let finish!: (result: T) => void;
  const promise = new Promise<T>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
}

export function makeChatModel(
  rawModelId: string,
  metadata: Record<string, unknown> = {},
  declarationVersion = 1,
) {
  const routeIdentity = {
    vendor: 'fixture-provider',
    driver: 'fixture-chat-driver',
    enabled: false,
  };
  return makeModel({
    rawModelId,
    category: 'chat',
    imageRoute: null,
    imageRouteMeta: null,
    chatRouteMeta: { ...routeIdentity, declarationVersion, updatedAt: timestamp },
    chatRoute: {
      ...routeIdentity,
      rawModelId,
      operation: 'chat',
      submitPath: '/fixture/chat',
      sourceKind: 'protocol-reference',
      source: 'existing source',
      sourceVersion: 'existing revision',
      capabilityMetadata: {
        contextWindow: 128_000,
        maxOutputTokens: 20_000,
        inputModalities: ['text'],
        cacheRetention: 'short',
        reasoning: { supported: true },
        ...metadata,
      },
    },
  });
}

export const smartUpscaleScene: AdminDynamicSceneView = {
  sceneKey: 'image.smart_upscale',
  label: '智能超清',
  domain: 'image',
  requiredOperation: 'image.generate',
  consumerStatus: 'pending_consumer',
  description: '用于图像智能超清的专用主模型与有序降级链配置。',
  enabled: false,
  revision: 0,
  primaryModelId: null,
  fallbackModelIds: [],
  modelStates: [],
  updatedBy: null,
  updatedAt: null,
};

export function unavailableBinding(
  rawModelId: string,
  reason: string,
): AdminDynamicSceneModelState {
  return {
    rawModelId,
    displayLabel: null,
    originSource: null,
    userVisible: false,
    inLatestProbe: false,
    status: 'unavailable',
    reason,
  };
}

export const videoOnlyModel = makeModel({
  rawModelId: 'video-only',
  category: 'video',
  imageRoute: null,
  imageRouteMeta: null,
  videoRouteMeta: {
    enabled: true,
    declarationVersion: 1,
    driver: 'fixture-motion',
    vendor: 'fixture-provider',
    updatedAt: timestamp,
  },
});

const videoRoute = videoOnlyModel.videoRouteMeta!;
export const hiddenVideoModel = makeModel({
  rawModelId: 'internal-motion',
  displayLabel: '内部视频',
  category: null,
  originSource: 'admin-manual',
  policy: { ...hiddenManualModel.policy, displayLabel: '内部视频' },
  videoRouteMeta: { ...videoRoute, driver: 'fixture-edit', runtimeAvailable: true },
});

export const videoModels = [
  onelinkModel,
  hiddenVideoModel,
  videoOnlyModel,
  makeModel({ rawModelId: 'offline', videoRouteMeta: { ...videoRoute, enabled: false } }),
  makeModel({ rawModelId: 'pending', videoRouteMeta: { ...videoRoute, runtimeAvailable: false } }),
];

export const visionScene: AdminDynamicSceneView = {
  ...smartUpscaleScene,
  sceneKey: 'chat.vision_understand',
  label: '视觉理解',
  domain: 'chat',
  requiredOperation: 'chat',
  consumerStatus: 'active',
  description: '图片编辑功能的视觉定位与理解模型及降级链',
  revision: 6,
};

export const unavailableVisionScene: AdminDynamicSceneView = {
  ...visionScene,
  primaryModelId: 'text-only',
  fallbackModelIds: ['low-output', 'png-only', 'disabled-chat', 'missing-chat'],
  modelStates: [
    unavailableBinding('text-only', 'SCENE_MODEL_CAPABILITY_MISMATCH'),
    unavailableBinding('low-output', 'SCENE_MODEL_CAPABILITY_MISMATCH'),
    unavailableBinding('png-only', 'SCENE_MODEL_CAPABILITY_MISMATCH'),
    unavailableBinding('disabled-chat', 'MODEL_ROUTE_DISABLED'),
    unavailableBinding('missing-chat', 'SCENE_MODEL_UNAVAILABLE'),
  ],
};

export const voiceScene: AdminDynamicSceneView = {
  ...smartUpscaleScene,
  sceneKey: 'voice.test',
  label: '配音',
  domain: 'voice',
  requiredOperation: 'audio.tts',
  description: '配音模型配置',
};

function visionModel(rawModelId: string, metadata: Record<string, unknown>) {
  const item = makeChatModel(rawModelId, {
    inputModalities: ['text', 'image'],
    contextWindow: undefined,
    ...metadata,
  });
  return {
    ...item,
    chatRoute: { ...item.chatRoute, enabled: true },
    chatRouteMeta: { ...item.chatRouteMeta!, enabled: true },
  };
}

export const visionModels = [
  {
    ...visionModel('hidden-vision', {
      maxOutputTokens: 512,
      allowedInputImageTypes: ['image/jpeg'],
    }),
    policy: { ...onelinkModel.policy, userVisible: false },
  },
  visionModel('public-vision', { maxOutputTokens: undefined }),
  visionModel('text-only', { inputModalities: ['text'] }),
  visionModel('low-output', { maxOutputTokens: 511 }),
  visionModel('png-only', { allowedInputImageTypes: ['image/png'] }),
  makeChatModel('disabled-chat', { inputModalities: ['text', 'image'] }),
  onelinkModel,
  videoOnlyModel,
];

export function specsWorkspace(items: AdminModelItem[], page = { loading: false }) {
  const frame = new HookFrame();
  const onRefreshAll = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const onNotice = vi.fn();
  const view = () =>
    frame.render(() =>
      ModelTableWorkspace({
        scopeItems: items,
        otherScopeItems: [],
        otherScopeLabel: '其他模型',
        allModels: items,
        fullCatalogError: null,
        platformDefaults: [],
        templates: [],
        drivers: templatesResponse.drivers,
        categories: templatesResponse.categories,
        loading: page.loading,
        editingModelId: null,
        onEditingModelIdChange: vi.fn(),
        onRefreshAll,
        onRefreshTemplates: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
        onNotice,
        onError: vi.fn(),
      }),
    );
  return { view, onNotice, onRefreshAll };
}
