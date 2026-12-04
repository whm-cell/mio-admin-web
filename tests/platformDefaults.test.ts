import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  isPlatformDefaultCandidate,
  PlatformDefaultActions,
  PlatformDefaultBadges,
  PlatformDefaultsCard,
} from '../src/components/PlatformDefaultsCard';
import type { AdminModelItem, AdminPlatformDefaultItem, RouteMeta } from '../src/types';

const timestamp = '2026-12-04T00:00:00.000Z';
const enabledRoute: RouteMeta = {
  enabled: true,
  declarationVersion: 1,
  driver: 'sample-driver',
  vendor: 'sample-vendor',
  updatedAt: timestamp,
};

const videoDefault: AdminPlatformDefaultItem = {
  usage: 'video',
  rawModelId: 'sample-video',
  modelRef: 'onelink:sample-video',
  displayLabel: '服务端视频默认',
  updatedBy: null,
  updatedAt: null,
};

function makeModel(rawModelId: string, overrides: Partial<AdminModelItem> = {}): AdminModelItem {
  return {
    rawModelId,
    displayLabel: null,
    vendorLabel: null,
    category: 'video',
    description: null,
    originSource: 'admin-manual',
    inBenchmarkCatalog: false,
    inLatestProbe: false,
    benchmarkMetadata: null,
    benchmarkLastSeenAt: null,
    userDiscoveredCount: 0,
    userVerifiedChatCount: 0,
    userVerifiedImageCount: 0,
    userVerifiedVideoCount: 0,
    policy: {
      userVisible: true,
      allowUndiscovered: false,
      displayLabel: null,
      callNotes: null,
      updatedBy: null,
      updatedAt: null,
    },
    chatRoute: null,
    imageRoute: null,
    videoRoute: null,
    chatRouteMeta: null,
    imageRouteMeta: null,
    videoRouteMeta: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

describe('platform default eligibility', () => {
  it('requires the enabled chat route to declare a valid context window', () => {
    const configured = makeModel('sample-chat', {
      chatRouteMeta: enabledRoute,
      chatRoute: { capabilityMetadata: { contextWindow: 128_000 } },
    });

    expect(isPlatformDefaultCandidate(configured, 'chat')).toBe(true);
    expect(isPlatformDefaultCandidate({ ...configured, chatRoute: {} }, 'chat')).toBe(false);
    expect(
      isPlatformDefaultCandidate(
        { ...configured, chatRoute: { capabilityMetadata: { contextWindow: '128000' } } },
        'chat',
      ),
    ).toBe(false);
    expect(isPlatformDefaultCandidate({ ...configured, chatRouteMeta: null }, 'chat')).toBe(false);
    expect(
      isPlatformDefaultCandidate(
        { ...configured, chatRouteMeta: { ...enabledRoute, enabled: false } },
        'chat',
      ),
    ).toBe(false);
  });

  it('checks each usage independently and excludes all hidden models', () => {
    const configured = makeModel('sample-multimodal', {
      chatRoute: { capabilityMetadata: { contextWindow: 128_000 } },
      chatRouteMeta: enabledRoute,
      imageRouteMeta: { ...enabledRoute, enabled: false },
      videoRouteMeta: enabledRoute,
    });
    expect(isPlatformDefaultCandidate(configured, 'image')).toBe(false);
    expect(isPlatformDefaultCandidate(configured, 'video')).toBe(true);
    expect(
      isPlatformDefaultCandidate(
        { ...configured, videoRouteMeta: { ...enabledRoute, runtimeAvailable: true } },
        'video',
      ),
    ).toBe(true);
    expect(
      isPlatformDefaultCandidate(
        { ...configured, videoRouteMeta: { ...enabledRoute, runtimeAvailable: false } },
        'video',
      ),
    ).toBe(false);
    expect(
      isPlatformDefaultCandidate({ ...configured, imageRouteMeta: enabledRoute }, 'image'),
    ).toBe(true);
    expect(isPlatformDefaultCandidate({ ...configured, videoRouteMeta: null }, 'video')).toBe(
      false,
    );

    const hidden = {
      ...configured,
      imageRouteMeta: enabledRoute,
      policy: { ...configured.policy, userVisible: false },
    };
    expect(isPlatformDefaultCandidate(hidden, 'chat')).toBe(false);
    expect(isPlatformDefaultCandidate(hidden, 'image')).toBe(false);
    expect(isPlatformDefaultCandidate(hidden, 'video')).toBe(false);
  });
});

describe('PlatformDefaultsCard', () => {
  it('shows server defaults and offers choices only for the respective eligible usage', () => {
    const html = renderToStaticMarkup(
      createElement(PlatformDefaultsCard, {
        items: [
          makeModel('sample-chat', {
            chatRouteMeta: enabledRoute,
            chatRoute: { capabilityMetadata: { contextWindow: 128_000 } },
          }),
          makeModel('sample-image', { imageRouteMeta: enabledRoute }),
          makeModel('sample-video', {
            videoRouteMeta: { ...enabledRoute, runtimeAvailable: true },
          }),
          makeModel('veo-3.1', {
            videoRouteMeta: { ...enabledRoute, driver: 'veo-videos', runtimeAvailable: false },
          }),
          makeModel('sample-unconfigured', { chatRouteMeta: enabledRoute }),
        ],
        platformDefaults: [videoDefault],
        candidatesError: null,
        saving: false,
        error: null,
        onChange: async () => true,
      }),
    );
    expect(html).toContain('服务端视频默认');
    expect(html).toContain('清空视频默认模型');
    expect(html.match(/aria-label="对话默认模型"[^>]*>(.*?)<\/select>/)?.[1]).toContain(
      'value="sample-chat"',
    );
    expect(html.match(/aria-label="图片默认模型"[^>]*>(.*?)<\/select>/)?.[1]).toContain(
      'value="sample-image"',
    );
    expect(html.match(/aria-label="视频默认模型"[^>]*>(.*?)<\/select>/)?.[1]).toContain(
      'value="sample-video"',
    );
    expect(html).not.toContain('sample-unconfigured');
    expect(html).not.toContain('veo-3.1');
  });

  it('styles the three usages and shows update metadata only for configured defaults', () => {
    const html = renderToStaticMarkup(
      createElement(PlatformDefaultsCard, {
        items: [],
        platformDefaults: [
          {
            usage: 'image',
            rawModelId: null,
            modelRef: null,
            displayLabel: null,
            updatedBy: 'sample-clear-admin',
            updatedAt: timestamp,
          },
          { ...videoDefault, updatedBy: 'sample-admin', updatedAt: timestamp },
        ],
        candidatesError: null,
        saving: false,
        error: null,
        onChange: async () => true,
      }),
    );
    expect(html.match(/<form[^>]*bg-slate-50\/70/g)).toHaveLength(3);
    expect(
      html.match(
        /class="inline-block px-2 py-0\.5 rounded bg-amber-100 text-amber-800 text-\[11px\] font-medium">未设置<\/span>/g,
      ),
    ).toHaveLength(2);
    expect(html).toContain('最近更新人：sample-admin · 最近更新时间：');
    expect(html).toContain(
      `<time dateTime="${timestamp}">${new Date(timestamp).toLocaleString('zh-CN')}</time>`,
    );
    expect(html).not.toContain('sample-clear-admin');
  });

  it('shows placeholders for null metadata on a configured default', () => {
    const html = renderToStaticMarkup(
      createElement(PlatformDefaultsCard, {
        items: [],
        platformDefaults: [videoDefault],
        candidatesError: null,
        saving: false,
        error: null,
        onChange: async () => true,
      }),
    );
    expect(html).toContain('服务端视频默认');
    expect(html).toContain('最近更新人：— · 最近更新时间：—');
    expect(html).not.toContain('<time');
  });

  it('identifies an unavailable configuration if the endpoint omitted the defaults field', () => {
    const html = renderToStaticMarkup(
      createElement(PlatformDefaultsCard, {
        items: [],
        platformDefaults: null,
        candidatesError: null,
        saving: false,
        error: null,
        onChange: async () => true,
      }),
    );
    expect(html).toContain('当前服务未返回平台默认模型配置');
    expect(html).not.toContain('未设置');
  });

  it('keeps known defaults visible when the full candidate read fails', () => {
    const html = renderToStaticMarkup(
      createElement(PlatformDefaultsCard, {
        items: null,
        platformDefaults: [videoDefault],
        candidatesError: '读取目录失败',
        saving: false,
        error: null,
        onChange: async () => true,
      }),
    );
    expect(html).toContain('服务端视频默认');
    expect(html).toContain('完整候选加载失败，请刷新目录。读取目录失败');
    expect(html).toMatch(/<select aria-label="视频默认模型" disabled=""/);
    expect(html).toMatch(/<button type="button" aria-label="清空视频默认模型"/);
  });
});

describe('platform defaults in catalog rows', () => {
  it('shows a badge for the current usage and a shortcut for each other eligible usage', () => {
    const item = makeModel('sample-video', {
      imageRouteMeta: enabledRoute,
      videoRouteMeta: enabledRoute,
    });
    const props = { item, platformDefaults: [videoDefault] };
    expect(renderToStaticMarkup(createElement(PlatformDefaultBadges, props))).toContain(
      '平台默认 · 视频',
    );

    const actions = renderToStaticMarkup(
      createElement(PlatformDefaultActions, {
        ...props,
        saving: false,
        onChange: async () => true,
      }),
    );
    expect(actions).toContain('设为默认 · 图片');
    expect(actions).not.toContain('设为默认 · 视频');
    expect(actions).not.toContain('设为默认 · 对话');

    const pendingVideoActions = renderToStaticMarkup(
      createElement(PlatformDefaultActions, {
        item: { ...item, videoRouteMeta: { ...enabledRoute, runtimeAvailable: false } },
        platformDefaults: [],
        saving: false,
        onChange: async () => true,
      }),
    );
    expect(pendingVideoActions).toContain('设为默认 · 图片');
    expect(pendingVideoActions).not.toContain('设为默认 · 视频');
  });
});
