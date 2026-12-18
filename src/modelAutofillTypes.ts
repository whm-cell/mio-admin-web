import type { InputMediaFormats, InputFormatTarget } from './inputFormatTypes';
import type { OneLinkSpecFailure, OneLinkSpecWarning } from './types';

export interface ModelAutofillDraft {
  vendor: string;
  driver: string;
  submitPath: string;
  acceptsReferences?: boolean;
  videoMediaKinds?: (keyof InputMediaFormats)[];
}

export interface ModelAutofillTarget extends InputFormatTarget {
  draft?: ModelAutofillDraft;
}

export interface ModelAutofillFields {
  contextWindow?: number;
  maxOutputTokens?: number;
  inputModalities?: ['text'] | ['text', 'image'];
  reasoningSupported?: true;
  inputFormats?: InputMediaFormats;
  maxReferenceImages?: number;
  resolutions?: string[];
}

export interface ModelAutofillItem extends InputFormatTarget {
  status: 'ok' | 'failed';
  fields: ModelAutofillFields;
  contextRange?: [number, number];
  maxOutputRange?: [number, number];
  commonResolutions?: string[];
  onelink:
    | { status: 'ok' }
    | { status: 'not_found' }
    | { status: 'failed'; errorCode: OneLinkSpecFailure };
  officialDocs:
    | { status: 'ok'; sourceUrl: string; sourceVersion: string }
    | { status: 'skipped'; reason: 'VISION_DISABLED_BY_ONELINK' }
    | { status: 'unsupported_vendor' | 'upstream_unreachable' | 'parse_failed'; reason: string };
  videoReferences?: { maxImages: number; maxVideos: number; maxAudios: number };
  ignoredFormats?: string[];
  warnings: (
    | OneLinkSpecWarning
    | 'CHANNEL_RESOLUTIONS_DIVERGED'
    | 'VISION_DISABLED_BY_ONELINK'
    | 'ONELINK_UNCONFIRMED'
    | 'ONELINK_REJECTS_IMAGE'
    | 'ONELINK_REJECTS_VIDEO'
    | 'ONELINK_REJECTS_AUDIO'
    | 'UPSTREAM_FORMATS_FILTERED'
  )[];
}

export interface ModelAutofillResponse {
  fetchedAt: string;
  items: ModelAutofillItem[];
}
