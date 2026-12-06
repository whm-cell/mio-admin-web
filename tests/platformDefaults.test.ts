import { createElement } from 'react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  CatalogRow,
  getRowDefaultState,
  isPlatformDefaultCandidate,
  PlatformDefaultBadges,
  PlatformDefaultsCard,
} from '../src/components/PlatformDefaultsCard';
import type {
  AdminModelItem,
  AdminPlatformDefaultItem,
  AudioRouteView,
  RouteMeta,
} from '../src/types';
import { allElements, element, fire } from './componentHarness';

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
      displayLabel: null,
      callNotes: null,
      updatedBy: null,
      updatedAt: null,
    },
    chatRoute: null,
    imageRoute: null,
    videoRoute: null,
    audioRoutes: [],
    chatRouteMeta: null,
    imageRouteMeta: null,
    videoRouteMeta: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function audioRoute(overrides: Partial<AudioRouteView> = {}): AudioRouteView {
  return {
    operation: 'audio.tts',
    route: {},
    enabled: true,
    runtimeAvailable: true,
    declarationVersion: 1,
    verifiedUserCount: 0,
    updatedAt: timestamp,
    ...overrides,
  };
}

describe('platform default eligibility', () => {
  it.each([
    [undefined, true],
    [true, true],
    [false, false],
  ] as const)(
    'uses the server image runtime flag %s without inferring readiness from the route body',
    (runtimeAvailable, eligible) => {
      const item = makeModel('sample-image', {
        category: 'voice',
        imageRoute: { paramSpec: { requiresAsync: true } },
        imageRouteMeta: {
          ...enabledRoute,
          ...(runtimeAvailable === undefined ? {} : { runtimeAvailable }),
        },
      });
      expect(isPlatformDefaultCandidate(item, 'image')).toBe(eligible);
      expect(
        isPlatformDefaultCandidate(
          { ...item, imageRouteMeta: { ...enabledRoute, enabled: false, runtimeAvailable: true } },
          'image',
        ),
      ).toBe(false);
    },
  );

  it('requires the enabled chat route to declare both valid token limits', () => {
    const configured = makeModel('sample-chat', {
      chatRouteMeta: enabledRoute,
      chatRoute: { capabilityMetadata: { contextWindow: 128_000, maxOutputTokens: 8192 } },
    });

    expect(isPlatformDefaultCandidate(configured, 'chat')).toBe(true);
    expect(isPlatformDefaultCandidate({ ...configured, chatRoute: {} }, 'chat')).toBe(false);
    expect(
      isPlatformDefaultCandidate(
        {
          ...configured,
          chatRoute: { capabilityMetadata: { contextWindow: '128000', maxOutputTokens: 8192 } },
        },
        'chat',
      ),
    ).toBe(false);
    expect(
      isPlatformDefaultCandidate(
        {
          ...configured,
          chatRoute: { capabilityMetadata: { contextWindow: 128_000, maxOutputTokens: '8192' } },
        },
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

  it('checks each route independently and excludes hidden models from runtime defaults', () => {
    const configured = makeModel('sample-multimodal', {
      chatRoute: { capabilityMetadata: { contextWindow: 128_000, maxOutputTokens: 8192 } },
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

  it('requires a visible, enabled, runtime-ready TTS route independently of category', () => {
    const ready = makeModel('sample-voice', { category: 'chat', audioRoutes: [audioRoute()] });
    expect(isPlatformDefaultCandidate(ready, 'voice')).toBe(true);
    expect(
      isPlatformDefaultCandidate(
        { ...ready, policy: { ...ready.policy, userVisible: false } },
        'voice',
      ),
    ).toBe(false);

    for (const overrides of [
      { operation: 'audio.clone' },
      { operation: 'audio.voices.list' },
      { enabled: false },
      { runtimeAvailable: false },
      { runtimeAvailable: undefined },
    ] satisfies Partial<AudioRouteView>[]) {
      expect(
        isPlatformDefaultCandidate({ ...ready, audioRoutes: [audioRoute(overrides)] }, 'voice'),
      ).toBe(false);
    }
  });

  it('accepts hidden and unrouted music directory entries and requires the music category', () => {
    const entry = makeModel('sample-music', { category: 'music' });
    const hidden = { ...entry, policy: { ...entry.policy, userVisible: false } };
    expect(isPlatformDefaultCandidate(entry, 'music')).toBe(true);
    expect(isPlatformDefaultCandidate(hidden, 'music')).toBe(true);
    expect(isPlatformDefaultCandidate({ ...entry, category: null }, 'music')).toBe(false);
    expect(isPlatformDefaultCandidate({ ...entry, category: 'voice' }, 'music')).toBe(false);
  });
});

describe('PlatformDefaultsCard', () => {
  const baseProps: Parameters<typeof PlatformDefaultsCard>[0] = {
    items: [],
    platformDefaults: [],
    candidatesError: null,
    saving: false,
    error: null,
    onChange: async () => true,
  };

  function renderCard(props: Partial<typeof baseProps>) {
    return renderToStaticMarkup(createElement(PlatformDefaultsCard, { ...baseProps, ...props }));
  }

  function usageSelect(props: Partial<typeof baseProps>, label = '视频') {
    const card = PlatformDefaultsCard({ ...baseProps, ...props });
    const settings = element(card, (node) => node.props.label === label);
    const renderSettings = settings.type as (props: typeof settings.props) => ReactNode;
    return element(renderSettings(settings.props), (node) => node.type === 'select');
  }

  it('shows server defaults and offers choices only for the respective eligible usage', () => {
    const music = makeModel('sample-music', { category: 'music' });
    const html = renderCard({
      items: [
        makeModel('sample-chat', {
          displayLabel: 'sample-chat',
          chatRouteMeta: enabledRoute,
          chatRoute: { capabilityMetadata: { contextWindow: 128_000, maxOutputTokens: 8192 } },
        }),
        makeModel('sample-image', { imageRouteMeta: enabledRoute }),
        makeModel('sample-image-ready', {
          category: 'voice',
          imageRouteMeta: { ...enabledRoute, runtimeAvailable: true },
        }),
        makeModel('sample-image-waiting', {
          imageRouteMeta: { ...enabledRoute, runtimeAvailable: false },
        }),
        makeModel('sample-video', {
          videoRouteMeta: { ...enabledRoute, runtimeAvailable: true },
        }),
        makeModel('veo-3.1', {
          videoRouteMeta: { ...enabledRoute, driver: 'veo-videos', runtimeAvailable: false },
        }),
        makeModel('sample-unconfigured', { chatRouteMeta: enabledRoute }),
        makeModel('sample-chat-disabled', {
          chatRoute: {},
          chatRouteMeta: { ...enabledRoute, enabled: false },
        }),
        makeModel('sample-chat-hidden', {
          chatRoute: {},
          chatRouteMeta: enabledRoute,
          policy: { ...music.policy, userVisible: false },
        }),
        makeModel('sample-voice', {
          category: 'voice',
          audioRoutes: [audioRoute()],
        }),
        makeModel('sample-voice-clone', {
          category: 'voice',
          audioRoutes: [audioRoute({ operation: 'audio.clone' })],
        }),
        makeModel('sample-voice-pending', {
          category: 'voice',
          audioRoutes: [audioRoute({ runtimeAvailable: false })],
        }),
        { ...music, policy: { ...music.policy, userVisible: false } },
      ],
      platformDefaults: [videoDefault],
    });
    const chatChoices = html.match(/aria-label="对话默认模型"[^>]*>(.*?)<\/select>/)?.[1];
    expect(chatChoices).toContain('<option value="" selected="">未设置</option>');
    expect(chatChoices).toContain(
      '<option value="sample-chat" title="sample-chat">sample-chat</option>',
    );
    const imageChoices = html.match(/aria-label="图片默认模型"[^>]*>(.*?)<\/select>/)?.[1];
    expect(imageChoices).toContain(
      '<option value="sample-image" title="sample-image">sample-image</option>',
    );
    expect(imageChoices).toContain('value="sample-image-ready"');
    expect(imageChoices).not.toContain('sample-image-waiting');
    const videoChoices = html.match(/aria-label="视频默认模型"[^>]*>(.*?)<\/select>/)?.[1];
    expect(videoChoices).toBe(
      '<option value="">未设置</option><option value="sample-video" title="服务端视频默认 (sample-video)" selected="">服务端视频默认 (sample-video)</option>',
    );
    expect(html).not.toContain('sample-unconfigured');
    expect(chatChoices).not.toContain('sample-chat-disabled');
    expect(chatChoices).not.toContain('sample-chat-hidden');
    expect(html).not.toContain('veo-3.1');
    const voiceChoices = html.match(/aria-label="语音默认模型"[^>]*>(.*?)<\/select>/)?.[1];
    expect(voiceChoices).toContain('value="sample-voice"');
    expect(voiceChoices).not.toContain('sample-voice-clone');
    expect(voiceChoices).not.toContain('sample-voice-pending');
    expect(voiceChoices).not.toContain('sample-music');
    const musicChoices = html.match(/aria-label="音乐默认模型"[^>]*>(.*?)<\/select>/)?.[1];
    expect(musicChoices).toContain('value="sample-music"');
    expect(musicChoices).not.toContain('sample-voice');
    expect(
      [...html.matchAll(/<span role="img" aria-label="(.*?)" title="(.*?)"[^>]*>\?<\/span>/g)].map(
        ([, label, title]) => [label, title],
      ),
    ).toEqual([
      ['用于文字转语音（配音）', '用于文字转语音（配音）'],
      ['仅管理端记录，不触发生成', '仅管理端记录，不触发生成'],
    ]);
    expect(
      [...html.matchAll(/<select aria-label="(.*?)默认模型"/g)].map(([, label]) => label),
    ).toEqual(['对话', '图片', '视频', '语音', '音乐']);
  });

  it.each([
    { capabilityMetadata: {}, blocker: '缺上下文与最大输出' },
    { capabilityMetadata: { contextWindow: 1_048_576 }, blocker: '缺最大输出' },
    { capabilityMetadata: { maxOutputTokens: 384_000 }, blocker: '缺上下文' },
    { capabilityMetadata: { contextWindow: 1_048_576, maxOutputTokens: 384_000 }, blocker: null },
  ])(
    'renders the chat default option and matching row state ($blocker)',
    ({ capabilityMetadata, blocker }) => {
      const item = makeModel('sample-chat', {
        chatRouteMeta: enabledRoute,
        chatRoute: { capabilityMetadata },
      });
      const html = renderCard({ items: [item] });
      const chatSelect = html.match(/<select aria-label="对话默认模型"[^>]*>.*?<\/select>/)?.[0];
      const label = blocker ? `sample-chat · ${blocker}` : 'sample-chat';
      const disabled = blocker ? ' disabled=""' : '';
      expect(chatSelect).not.toMatch(/<select[^>]* disabled=""/);
      expect(chatSelect).toContain(
        `<option value="sample-chat" title="${label}"${disabled}>${label}</option>`,
      );
      expect(getRowDefaultState(item, [])).toEqual({
        availableUsages: blocker ? [] : [{ usage: 'chat', label: '对话' }],
        implicitBlockers: blocker ? [blocker] : [],
      });
    },
  );

  it('can clear a previously set chat default that is missing its output limit', () => {
    const current = {
      ...videoDefault,
      usage: 'chat' as const,
      rawModelId: 'sample-chat',
      modelRef: 'onelink:sample-chat',
      displayLabel: null,
    };
    const item = makeModel(current.rawModelId, {
      chatRouteMeta: enabledRoute,
      chatRoute: { capabilityMetadata: { contextWindow: 128_000 } },
    });
    const onChange = vi.fn(async () => true);
    const select = usageSelect({ items: [item], platformDefaults: [current], onChange }, '对话');
    expect(select.props).toMatchObject({ disabled: false, value: current.rawModelId });
    expect(renderToStaticMarkup(select)).toContain(
      'title="sample-chat · 缺最大输出" disabled="" selected=""',
    );
    fire(select, 'onChange', { target: { value: '' } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('chat', null);
  });

  it('disables only empty usages and omits the old forms and update metadata', () => {
    const current = { ...videoDefault, updatedBy: 'sample-admin', updatedAt: timestamp };
    const html = renderCard({
      platformDefaults: [
        {
          usage: 'image',
          rawModelId: null,
          modelRef: null,
          displayLabel: null,
          updatedBy: 'sample-clear-admin',
          updatedAt: timestamp,
        },
        current,
      ],
    });
    expect(
      [...html.matchAll(/<select aria-label="([^"]+)默认模型"[^>]* disabled=""/g)].map(
        ([, label]) => label,
      ),
    ).toEqual(['对话', '图片', '语音', '音乐']);
    expect(html.match(/<option value="" selected="">暂无可选模型<\/option>/g)).toHaveLength(4);
    expect(usageSelect({ platformDefaults: [current] }).props).toMatchObject({
      disabled: false,
      value: current.rawModelId,
      title: '服务端视频默认 (sample-video)',
    });
    expect(html).not.toMatch(
      /<form\b|<button\b|<time\b|当前默认|最近更新|设为默认|清空|sample-(?:clear-)?admin/,
    );
  });

  it('disables all selectors while saving and keeps the confirmed choice selected', () => {
    const html = renderCard({
      items: [makeModel('sample-alternative', { videoRouteMeta: enabledRoute })],
      platformDefaults: [videoDefault],
      saving: true,
    });
    expect(html).toContain('aria-busy="true"');
    expect(html.match(/<select[^>]* disabled=""/g)).toHaveLength(5);
    expect(html).toContain(
      'value="sample-video" title="服务端视频默认 (sample-video)" selected=""',
    );
  });

  it.each([
    { items: null, notice: '正在加载平台默认模型…' },
    { items: [], notice: '当前服务未返回平台默认模型配置。' },
  ])('shows $notice before any defaults are available', ({ items, notice }) => {
    const html = renderCard({ items, platformDefaults: null });
    expect(html).toContain(notice);
    expect(html).not.toContain('<select');
  });

  it('keeps a long current value outside the candidates and allows switching or clearing it', () => {
    const currentId = 'sample-video/long-model-identifier-'.repeat(12);
    const displayLabel = '同名视频模型'.repeat(16);
    const current = { ...videoDefault, rawModelId: currentId, displayLabel };
    const alternative = makeModel('sample-alternative', {
      displayLabel,
      videoRouteMeta: enabledRoute,
    });
    const onChange = vi.fn(async () => true);
    const select = usageSelect({ items: [alternative], platformDefaults: [current], onChange });
    const currentLabel = `${displayLabel} (${currentId})`;
    const alternativeLabel = `${displayLabel} (${alternative.rawModelId})`;
    expect(select.props).toMatchObject({ disabled: false, value: currentId, title: currentLabel });
    expect(allElements(select.props.children).map((option) => option.props)).toEqual([
      { value: '', children: '未设置' },
      { value: currentId, title: currentLabel, children: currentLabel },
      { value: alternative.rawModelId, title: alternativeLabel, children: alternativeLabel },
    ]);

    fire(select, 'onChange', { target: { value: alternative.rawModelId } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('video', alternative.rawModelId);
    fire(select, 'onChange', { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith('video', null);
  });

  it('keeps a known default clearable, hides stale candidates and combines both failure receipts', () => {
    const error = '目录权限刚刚变更。请使用有权限的管理员账号重新尝试。';
    const candidatesError = '读取目录失败 (HTTP 503)。该服务目前不可用。';
    const onChange = vi.fn(async () => true);
    const props = {
      items: [makeModel('sample-alternative', { videoRouteMeta: enabledRoute })],
      platformDefaults: [videoDefault],
      candidatesError,
      error,
      onChange,
    };
    const html = renderCard(props);
    const fullAlert = `${error} · 完整候选加载失败，请刷新目录。${candidatesError}`;
    expect(html.match(/role="alert"/g)).toHaveLength(1);
    expect(html).toContain(`title="${fullAlert}"`);
    expect(html).toContain(`>${fullAlert}</p>`);
    expect(html).not.toContain('sample-alternative');
    const select = usageSelect(props);
    expect(select.props).toMatchObject({ disabled: false, value: videoDefault.rawModelId });
    expect(renderToStaticMarkup(select)).toContain('<option value="">未设置</option>');
    fire(select, 'onChange', { target: { value: '' } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('video', null);
  });

  it.each([
    ['MODEL_HIDDEN', '模型已隐藏，请先开启白名单可见后再设为平台默认'],
    ['UNAUTHORIZED', '当前未登录或会话已失效，请先登录'],
  ])('uses readable fallbacks for bare error code %s', (error, message) => {
    const html = renderCard({ error, candidatesError: 'CATALOG_READ_FAILED' });
    expect(html).toContain(message);
    expect(html).toContain('完整候选加载失败，请刷新目录。');
    expect(html).not.toContain(error);
    expect(html).not.toContain('CATALOG_READ_FAILED');
  });
});

describe('platform defaults in catalog rows', () => {
  it.each([
    [393216, '393216'],
    [Number.MAX_SAFE_INTEGER, '9007199254740991'],
    [undefined, '未配置(默认1024)'],
  ] as const)(
    'shows the declared chat budget or identifies it as unconfigured (%s)',
    (budget, text) => {
      const item = makeModel('sample-chat', {
        category: 'chat',
        chatRouteMeta: enabledRoute,
        chatRoute: {
          capabilityMetadata: budget === undefined ? {} : { maxOutputTokens: budget },
        },
      });
      const html = renderToStaticMarkup(
        createElement(CatalogRow, {
          item,
          platformDefaults: [],
          savingDefault: false,
          visibilityPending: false,
          selected: undefined,
          selectionDisabled: false,
          onSelect: vi.fn(),
          onEdit: vi.fn(),
          onDelete: vi.fn(),
          onVisibility: vi.fn(),
          onDefaultChange: async () => true,
        }),
      );
      expect(html).toContain(` · maxTokens=${text} · `);
      expect(html).not.toContain('maxTokens=1024');
    },
  );

  it('marks a current usage and offers only other eligible usages', () => {
    const item = makeModel('sample-video', {
      imageRouteMeta: enabledRoute,
      videoRouteMeta: enabledRoute,
    });
    const platformDefaults = [videoDefault];
    expect(
      renderToStaticMarkup(createElement(PlatformDefaultBadges, { item, platformDefaults })),
    ).toContain('平台默认 · 视频');
    expect(getRowDefaultState(item, platformDefaults)).toEqual({
      availableUsages: [{ usage: 'image', label: '图片' }],
      implicitBlockers: [],
    });
    expect(getRowDefaultState(item, null).availableUsages).toEqual([]);
  });

  it('leaves missing, disabled and hidden route states to the catalog columns', () => {
    const missing = makeModel('sample-missing', { category: 'image' });
    const disabled = makeModel('sample-disabled', {
      videoRouteMeta: { ...enabledRoute, enabled: false, runtimeAvailable: false },
    });
    const hidden = makeModel('sample-hidden', {
      imageRouteMeta: enabledRoute,
      policy: { ...missing.policy, userVisible: false },
    });
    for (const item of [missing, disabled, hidden]) {
      expect(getRowDefaultState(item, [])).toEqual({ availableUsages: [], implicitBlockers: [] });
    }
  });

  it('exposes actual runtime gaps while keeping qualifying cross-category usages available', () => {
    const item = makeModel('sample-multi-usage', {
      category: null,
      chatRoute: { capabilityMetadata: { contextWindow: 0 } },
      chatRouteMeta: enabledRoute,
      imageRoute: { paramSpec: { requiresAsync: false } },
      imageRouteMeta: { ...enabledRoute, runtimeAvailable: false },
      videoRouteMeta: { ...enabledRoute, runtimeAvailable: false },
      audioRoutes: [audioRoute({ runtimeAvailable: false })],
    });
    const blocked = getRowDefaultState(item, []);
    expect(blocked.availableUsages).toEqual([]);
    expect(blocked.implicitBlockers).toEqual([
      expect.stringContaining('缺上下文'),
      expect.stringContaining('图片路由运行未就绪'),
      expect.stringContaining('视频运行未就绪'),
      expect.stringContaining('配音路由运行未就绪'),
    ]);

    const imageReady = getRowDefaultState({ ...item, imageRouteMeta: enabledRoute }, []);
    expect(imageReady.availableUsages).toEqual([{ usage: 'image', label: '图片' }]);
    expect(imageReady.implicitBlockers).toEqual(
      blocked.implicitBlockers.filter((blocker) => !blocker.includes('图片路由')),
    );
  });

  it('preserves the TTS requirement even when another audio operation is ready', () => {
    const voice = makeModel('sample-voice', { category: 'voice' });
    expect(
      getRowDefaultState({ ...voice, audioRoutes: [audioRoute({ operation: 'audio.clone' })] }, []),
    ).toEqual({ availableUsages: [], implicitBlockers: ['未配置配音路由'] });
    expect(
      getRowDefaultState({ ...voice, audioRoutes: [audioRoute({ enabled: false })] }, []),
    ).toEqual({ availableUsages: [], implicitBlockers: [] });
    expect(
      getRowDefaultState({ ...voice, audioRoutes: [audioRoute()] }, []).availableUsages,
    ).toEqual([{ usage: 'voice', label: '语音' }]);
  });

  it('offers the music preset on hidden rows without opening runtime defaults', () => {
    const music = makeModel('sample-music', {
      category: 'music',
      videoRouteMeta: enabledRoute,
    });
    const item = { ...music, policy: { ...music.policy, userVisible: false } };
    const eligible = { availableUsages: [{ usage: 'music', label: '音乐' }], implicitBlockers: [] };
    expect(getRowDefaultState(item, [])).toEqual(eligible);
    expect(getRowDefaultState({ ...item, videoRouteMeta: null }, [])).toEqual(eligible);
  });

  it.each([
    ['voice', '语音'],
    ['music', '音乐'],
  ] as const)('marks the configured %s row and omits its shortcut', (usage, label) => {
    const item = makeModel('sample-current', { category: usage, audioRoutes: [audioRoute()] });
    const platformDefaults = [{ ...videoDefault, usage, rawModelId: item.rawModelId }];
    expect(
      renderToStaticMarkup(createElement(PlatformDefaultBadges, { item, platformDefaults })),
    ).toContain(`平台默认 · ${label}`);
    expect(
      getRowDefaultState(item, platformDefaults).availableUsages.map((entry) => entry.usage),
    ).toEqual(usage === 'music' ? ['voice'] : []);
  });
});
