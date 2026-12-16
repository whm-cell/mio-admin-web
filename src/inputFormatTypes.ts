import type { ProviderOperation } from './types';

export interface InputMediaFormats {
  image: string[];
  video: string[];
  audio: string[];
}

export interface InputFormatTarget {
  rawModelId: string;
  operation: ProviderOperation;
}

export type InputFormatFetchItem = InputFormatTarget &
  (
    | {
        status: 'ok';
        suggestedFormats: InputMediaFormats;
        source: string;
        sourceVersion: string;
        sourceUrl: string;
        ignoredUpstreamFormats: string[];
        warnings: string[];
      }
    | {
        status: 'unsupported_vendor' | 'upstream_unreachable' | 'parse_failed';
        reason: string;
      }
  );

export interface FormatPatchItem extends InputFormatTarget {
  vendor: string;
  driver: string;
  inputFormats: InputMediaFormats;
  source?: string;
  sourceVersion?: string;
}

export interface InputFormatsPatch {
  schemaVersion: 1;
  items: FormatPatchItem[];
}

export interface FormatPreviewItem extends InputFormatTarget {
  status:
    | 'ready_to_update'
    | 'unchanged'
    | 'skipped_not_found'
    | 'skipped_driver_mismatch'
    | 'invalid_formats';
  declarationVersion: number | null;
  currentFormats: InputMediaFormats | null;
  nextFormats: InputMediaFormats | null;
}

export interface FormatPublishItem extends FormatPatchItem {
  expectedDeclarationVersion: number;
}
