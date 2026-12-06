import { describe, expect, it } from 'vitest';
import {
  buildChatContextWindowRoutePatch,
  CHAT_CONTEXT_WINDOW_SHORTCUTS,
  formatContextWindowTokens,
  isChatRouteMissingContextWindow,
  isChatRouteMissingMaxOutputTokens,
  parseContextWindowInput,
  readChatContextWindow,
  readChatMaxOutputTokens,
} from '../src/components/chatContextWindow';
import type { AdminModelItem } from '../src/types';

function makeModel(overrides: Partial<AdminModelItem> = {}): AdminModelItem {
  return {
    rawModelId: 'sample-chat-model',
    displayLabel: null,
    vendorLabel: 'deepseek',
    category: 'chat',
    description: null,
    originSource: 'onelink-import',
    inBenchmarkCatalog: true,
    inLatestProbe: true,
    benchmarkMetadata: null,
    benchmarkLastSeenAt: null,
    userDiscoveredCount: 1,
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
    chatRoute: {
      providerType: 'onelink',
      rawModelId: 'sample-chat-model',
      operation: 'chat',
      vendor: 'deepseek',
      driver: 'openai-chat',
      classification: 'chat',
      submitPath: '/v1/chat/completions',
      sourceKind: 'protocol-reference',
      source: 'Existing Official Doc',
      sourceVersion: '2026-01-01',
      enabled: true,
      capabilityMetadata: {
        maxOutputTokens: 8192,
        inputModalities: ['text'],
      },
    },
    imageRoute: null,
    videoRoute: null,
    audioRoutes: [],
    chatRouteMeta: {
      enabled: true,
      declarationVersion: 1,
      driver: 'openai-chat',
      vendor: 'deepseek',
      updatedAt: '2026-11-30T00:00:00Z',
    },
    imageRouteMeta: null,
    videoRouteMeta: null,
    createdAt: '2026-11-30T00:00:00Z',
    updatedAt: '2026-11-30T00:00:00Z',
    ...overrides,
  };
}

describe('chatContextWindow helpers', () => {
  it('reads valid positive integer contextWindow and rejects invalid or missing values', () => {
    expect(readChatContextWindow(null)).toBeNull();
    expect(readChatContextWindow({})).toBeNull();
    expect(readChatContextWindow({ capabilityMetadata: { maxOutputTokens: 4096 } })).toBeNull();
    expect(readChatContextWindow({ capabilityMetadata: { contextWindow: 0 } })).toBeNull();
    expect(readChatContextWindow({ capabilityMetadata: { contextWindow: -128 } })).toBeNull();
    expect(readChatContextWindow({ capabilityMetadata: { contextWindow: 128.5 } })).toBeNull();
    expect(readChatContextWindow({ capabilityMetadata: { contextWindow: '128000' } })).toBeNull();
    expect(readChatContextWindow({ capabilityMetadata: { contextWindow: 1_048_576 } })).toBe(
      1_048_576,
    );
  });

  it('reads only positive safe integer output token limits', () => {
    expect(readChatMaxOutputTokens(null)).toBeNull();
    expect(readChatMaxOutputTokens({ capabilityMetadata: [] })).toBeNull();
    expect(
      readChatMaxOutputTokens({ capabilityMetadata: { contextWindow: 1_048_576 } }),
    ).toBeNull();
    for (const maxOutputTokens of [null, '384000', 0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(readChatMaxOutputTokens({ capabilityMetadata: { maxOutputTokens } })).toBeNull();
    }
    for (const maxOutputTokens of [1, 384_000, Number.MAX_SAFE_INTEGER]) {
      expect(readChatMaxOutputTokens({ capabilityMetadata: { maxOutputTokens } })).toBe(
        maxOutputTokens,
      );
    }
  });

  it('flags missing or invalid output limits only on declared chat routes', () => {
    expect(isChatRouteMissingMaxOutputTokens(makeModel())).toBe(false);
    expect(isChatRouteMissingMaxOutputTokens(makeModel({ chatRoute: {} }))).toBe(true);
    expect(
      isChatRouteMissingMaxOutputTokens(
        makeModel({ chatRoute: { capabilityMetadata: { maxOutputTokens: 0 } } }),
      ),
    ).toBe(true);
    expect(
      isChatRouteMissingMaxOutputTokens(
        makeModel({ category: 'image', chatRoute: null, imageRoute: {} }),
      ),
    ).toBe(false);
  });

  it('formats common binary/decimal K and M context window sizes cleanly', () => {
    expect(formatContextWindowTokens(65_536)).toBe('64K');
    expect(formatContextWindowTokens(128_000)).toBe('128K');
    expect(formatContextWindowTokens(131_072)).toBe('128K');
    expect(formatContextWindowTokens(200_000)).toBe('200K');
    expect(formatContextWindowTokens(272_000)).toBe('272K');
    expect(formatContextWindowTokens(1_048_576)).toBe('1M');
    expect(formatContextWindowTokens(2_000_000)).toBe('2M');
    expect(formatContextWindowTokens(96_500)).toBe('96,500');
  });

  it('only flags chat routes missing contextWindow and ignores non-chat modalities', () => {
    const missingChat = makeModel();
    expect(isChatRouteMissingContextWindow(missingChat)).toBe(true);

    const configuredChat = makeModel({
      chatRoute: {
        ...missingChat.chatRoute!,
        capabilityMetadata: { maxOutputTokens: 8192, contextWindow: 128_000 },
      },
    });
    expect(isChatRouteMissingContextWindow(configuredChat)).toBe(false);

    const imageModel = makeModel({
      rawModelId: 'sample-image-model',
      category: 'image',
      chatRoute: null,
      chatRouteMeta: null,
      imageRoute: { operation: 'image.generate', driver: 'openai-images' },
    });
    expect(isChatRouteMissingContextWindow(imageModel)).toBe(false);

    const videoModel = makeModel({
      rawModelId: 'sample-video-model',
      category: 'video',
      chatRoute: null,
      chatRouteMeta: null,
    });
    expect(isChatRouteMissingContextWindow(videoModel)).toBe(false);
  });

  it('strictly parses integer context window inputs', () => {
    expect(parseContextWindowInput('')).toBeNull();
    expect(parseContextWindowInput('0')).toBeNull();
    expect(parseContextWindowInput('-100')).toBeNull();
    expect(parseContextWindowInput('128k')).toBeNull();
    expect(parseContextWindowInput('128.5')).toBeNull();
    expect(parseContextWindowInput(' 1048576 ')).toBe(1_048_576);
    expect(
      CHAT_CONTEXT_WINDOW_SHORTCUTS.every(
        (s) => parseContextWindowInput(String(s.tokens)) === s.tokens,
      ),
    ).toBe(true);
  });

  it('builds batch route patches preserving existing route fields and supporting clear/source overrides', () => {
    const item = makeModel();
    const updated = buildChatContextWindowRoutePatch(item, 1_048_576);
    expect(updated.rawModelId).toBe('sample-chat-model');
    expect(updated.driver).toBe('openai-chat');
    expect(updated.source).toBe('Existing Official Doc');
    expect(updated.capabilityMetadata).toEqual({
      maxOutputTokens: 8192,
      inputModalities: ['text'],
      contextWindow: 1_048_576,
    });

    const overridden = buildChatContextWindowRoutePatch(item, 128_000, {
      sourceKind: 'runtime-observation',
      source: 'Official Spec 2026',
      sourceVersion: '2026-11-30',
    });
    expect(overridden.sourceKind).toBe('runtime-observation');
    expect(overridden.source).toBe('Official Spec 2026');
    expect(overridden.sourceVersion).toBe('2026-11-30');
    expect(readChatContextWindow(overridden)).toBe(128_000);

    const cleared = buildChatContextWindowRoutePatch(makeModel({ chatRoute: updated }), null);
    expect(cleared.capabilityMetadata).toEqual({
      maxOutputTokens: 8192,
      inputModalities: ['text'],
    });
    expect(readChatContextWindow(cleared)).toBeNull();
  });

  it('fails fast when target model has no chat route or receives invalid contextWindow', () => {
    const noChat = makeModel({ chatRoute: null, chatRouteMeta: null });
    expect(() => buildChatContextWindowRoutePatch(noChat, 128_000)).toThrow();
    expect(() => buildChatContextWindowRoutePatch(makeModel(), 0)).toThrow();
    expect(() => buildChatContextWindowRoutePatch(makeModel(), 12.3)).toThrow();
  });
});
