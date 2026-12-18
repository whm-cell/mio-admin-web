import { adminRequest } from './api';

interface ModelIdentity {
  modelId: string;
  catalogModelKey: string;
}

export interface VoiceModel extends ModelIdentity {
  name: string;
  enabled: boolean;
}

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
  models: (ModelIdentity & { evidence: string })[];
  published: boolean;
  hasPreview: boolean;
  hasSample: boolean;
  updatedAt: string;
  linkedCount: number;
  unlinkedCount: number;
  unlinkedReasons: { reason: string; count: number }[];
}

export interface VoiceLibrary {
  items: Voice[];
  models: VoiceModel[];
}

export type VoiceInput = Pick<Voice, 'upstreamId' | 'name'> & Partial<VoiceMetadata>;
export type VoicePatch = Partial<VoiceMetadata & Pick<Voice, 'name' | 'published' | 'models'>>;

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
  playbackAuthorized: true;
  generationAuthorized: boolean;
}

const voicePath = (id: string) => `/voice-library/${encodeURIComponent(id)}`;

export const voiceLibraryApi = {
  list: () => adminRequest<VoiceLibrary>('/voice-library', { cache: 'no-store' }),

  create: (input: VoiceInput) =>
    adminRequest<Voice>('/voice-library', { method: 'POST', body: JSON.stringify(input) }),

  // Preserve bad rows and their indices so the server can issue per-item receipts.
  importJson: (body: string) =>
    adminRequest<{ items: VoiceReceipt[] }>('/voice-library/import', { method: 'POST', body }),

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
