import type { AdminModelItem } from '../types';

export interface ContextWindowShortcut {
  readonly label: string;
  readonly tokens: number;
}

export const CHAT_CONTEXT_WINDOW_SHORTCUTS: readonly ContextWindowShortcut[] = [
  { label: '64K', tokens: 65_536 },
  { label: '128K', tokens: 128_000 },
  { label: '200K', tokens: 200_000 },
  { label: '272K', tokens: 272_000 },
  { label: '1M', tokens: 1_048_576 },
];

export interface ChatContextPatchSourceOptions {
  readonly sourceKind?: 'protocol-reference' | 'runtime-observation';
  readonly source?: string;
  readonly sourceVersion?: string;
}

export function readChatContextWindow(route: Record<string, unknown> | null): number | null {
  if (!route) return null;
  const meta = route.capabilityMetadata;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const value = (meta as Record<string, unknown>).contextWindow;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    return null;
  }
  return value;
}

export function readChatMaxOutputTokens(route: Record<string, unknown> | null): number | null {
  if (!route) return null;
  const meta = route.capabilityMetadata;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const value = (meta as Record<string, unknown>).maxOutputTokens;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    return null;
  }
  return value;
}

export function formatContextWindowTokens(tokens: number): string {
  if (tokens === 1_048_576) return '1M';
  if (tokens >= 1_000_000 && tokens % 1_000_000 === 0) {
    return `${tokens / 1_000_000}M`;
  }
  if (tokens >= 1_048_576 && tokens % 1_048_576 === 0) {
    return `${tokens / 1_048_576}M`;
  }
  if (tokens >= 1_000 && tokens % 1_000 === 0) {
    return `${tokens / 1_000}K`;
  }
  if (tokens >= 1_024 && tokens % 1_024 === 0) {
    return `${tokens / 1_024}K`;
  }
  return tokens.toLocaleString('en-US');
}

export function isChatRouteMissingContextWindow(item: AdminModelItem): boolean {
  return item.chatRoute !== null && readChatContextWindow(item.chatRoute) === null;
}

export function isChatRouteMissingMaxOutputTokens(item: AdminModelItem): boolean {
  return item.chatRoute !== null && readChatMaxOutputTokens(item.chatRoute) === null;
}

export function parseContextWindowInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return null;
  return parsed;
}

export function buildChatContextWindowRoutePatch(
  item: AdminModelItem,
  contextWindow: number | null,
  options?: ChatContextPatchSourceOptions,
): Record<string, unknown> {
  if (!item.chatRoute) {
    throw new Error(`模型 ${item.rawModelId} 尚未配置对话 (chat) 路由，无法批量更新上下文窗口`);
  }
  if (contextWindow !== null && (!Number.isSafeInteger(contextWindow) || contextWindow < 1)) {
    throw new Error('上下文窗口必须为正整数');
  }

  const baseMeta =
    item.chatRoute.capabilityMetadata &&
    typeof item.chatRoute.capabilityMetadata === 'object' &&
    !Array.isArray(item.chatRoute.capabilityMetadata)
      ? { ...(item.chatRoute.capabilityMetadata as Record<string, unknown>) }
      : {};

  if (contextWindow === null) {
    delete baseMeta.contextWindow;
  } else {
    baseMeta.contextWindow = contextWindow;
  }

  const patched: Record<string, unknown> = {
    ...item.chatRoute,
    rawModelId: item.rawModelId,
    capabilityMetadata: baseMeta,
  };

  const trimmedSource = options?.source?.trim();
  if (trimmedSource) {
    patched.source = trimmedSource;
    if (options?.sourceKind) {
      patched.sourceKind = options.sourceKind;
    }
  }
  const trimmedVersion = options?.sourceVersion?.trim();
  if (trimmedVersion) {
    patched.sourceVersion = trimmedVersion;
  }

  return patched;
}
