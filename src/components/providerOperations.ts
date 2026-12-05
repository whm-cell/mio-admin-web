import type { ProviderOperation } from '../types';

export const OPERATION_LABELS: Record<ProviderOperation, string> = {
  chat: '对话',
  'image.generate': '生图',
  'video.generate': '视频',
  'audio.voices.list': '音色查询',
  'audio.tts': '配音',
  'audio.clone': '声音复刻',
};
