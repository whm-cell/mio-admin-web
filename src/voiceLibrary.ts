import { adminRequest } from './api';

interface VoiceMetadata {
  language: string | null;
  accent: string | null;
  gender: string | null;
  age: string | null;
  style: string | null;
  description: string | null;
  tags: string[];
}

export interface Voice extends VoiceMetadata {
  id: string;
  upstreamId: string;
  name: string;
  published: boolean;
  hasPreview: boolean;
  hasSample: boolean;
  updatedAt: string;
}

export interface VoiceFilterOptions {
  languages: string[];
  accents: string[];
  genders: string[];
  ages: string[];
  styles: string[];
  tags: string[];
}

export interface VoiceLibrary {
  items: Voice[];
  filterOptions: VoiceFilterOptions;
}

export type VoiceSyncScope = 'catalog' | 'previews' | 'all';
export type VoiceSyncStatus = 'running' | 'succeeded' | 'partial' | 'failed';

export interface VoiceSyncCatalogInput {
  scope: 'catalog';
  apiKey?: string;
}

export interface VoiceSyncPaidInput {
  scope: 'previews' | 'all';
  modelId: string;
  maxVoices: number;
  previewText?: string;
  voiceIds?: string[];
  apiKey?: string;
  confirmPaidTts: true;
}

export type VoiceSyncInput = VoiceSyncCatalogInput | VoiceSyncPaidInput;

export interface VoiceSyncProgress {
  phase: 'catalog' | 'previews' | 'done';
  processed: number;
  total: number | null;
}

export interface VoiceSyncSummary {
  catalogFetched: number;
  created: number;
  enriched: number;
  previewsBackfilled: number;
  samplesBackfilled: number;
  skipped: number;
  failed: number;
  errors: Array<{
    upstreamId: string;
    stage: 'catalog' | 'preview';
    code: string;
    message: string;
  }>;
}

export interface VoiceSyncJob {
  id: string;
  scope: VoiceSyncScope;
  status: VoiceSyncStatus;
  actorName: string;
  progress: VoiceSyncProgress;
  summary: VoiceSyncSummary | null;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export type VoiceInput = Pick<Voice, 'upstreamId' | 'name'> & Partial<VoiceMetadata>;
export type VoicePatch = Partial<VoiceMetadata & Pick<Voice, 'name' | 'published'>>;

export interface VoiceReceipt {
  index: number;
  status: 'created' | 'duplicate' | 'failed';
  reason?: string;
}

export interface VoiceAudit {
  actorName: string;
  action: string;
  createdAt: string;
  before: unknown;
  after: unknown;
}

interface PreviewInput {
  mp3Base64: string;
}

const voicePath = (id: string) => `/voice-library/${encodeURIComponent(id)}`;

export const voiceLibraryApi = {
  list: () => adminRequest<VoiceLibrary>('/voice-library', { cache: 'no-store' }),

  startSync: (input: VoiceSyncInput) =>
    adminRequest<{ job: VoiceSyncJob }>('/voice-library/sync', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  getLatestSync: () =>
    adminRequest<{ job: VoiceSyncJob | null }>('/voice-library/sync/latest', { cache: 'no-store' }),

  getSyncJob: (jobId: string, signal?: AbortSignal) =>
    adminRequest<{ job: VoiceSyncJob }>(`/voice-library/sync/${encodeURIComponent(jobId)}`, {
      signal,
      cache: 'no-store',
    }),

  create: (input: VoiceInput) =>
    adminRequest<Voice>('/voice-library', { method: 'POST', body: JSON.stringify(input) }),

  // Preserve bad rows and their indices so the server can issue per-item receipts.
  importJson: async (items: unknown[], published: boolean) => {
    const body = JSON.stringify({ items, published });
    if (new TextEncoder().encode(body).length > 1024 * 1024)
      throw new Error('包含上架状态的导入请求超过 1 MiB，请分批导入。');
    return adminRequest<{ items: VoiceReceipt[] }>('/voice-library/import', {
      method: 'POST',
      body,
    });
  },

  batch: (ids: string[], published: boolean) =>
    adminRequest<{ updated: number }>('/voice-library/batch', {
      method: 'POST',
      body: JSON.stringify({ ids, published }),
    }),

  update: (id: string, patch: VoicePatch) =>
    adminRequest<Voice>(voicePath(id), { method: 'PATCH', body: JSON.stringify(patch) }),

  uploadPreview: (id: string, input: PreviewInput) =>
    adminRequest<Voice>(`${voicePath(id)}/preview`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  getPreview: (id: string, signal: AbortSignal) =>
    adminRequest(`${voicePath(id)}/preview`, { signal, cache: 'no-store' }, (response) =>
      response.blob(),
    ),

  audit: (id: string) =>
    adminRequest<{ items: VoiceAudit[] }>(`${voicePath(id)}/audit`, { cache: 'no-store' }),
};
