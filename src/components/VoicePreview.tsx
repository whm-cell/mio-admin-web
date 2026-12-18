import { useEffect, useState } from 'react';
import { ApiClientError } from '../api';
import { voiceLibraryApi } from '../voiceLibrary';
import type { Voice } from '../voiceLibrary';
import { catalogErrorMessage } from './CreateModelModal';
import { VoiceDialog } from './VoiceDialog';
import type { DialogActions, VoiceActionProps } from './VoiceDialog';

export function VoicePlayer({
  voice,
  onSessionExpired,
  onClose,
}: DialogActions & { voice: Voice }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let source = '';
    voiceLibraryApi
      .getPreview(voice.id, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        source = URL.createObjectURL(blob);
        setUrl(source);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiClientError && err.status === 401) onSessionExpired();
        setError(catalogErrorMessage(err, '试听加载失败，请稍后重试。'));
      });
    return () => {
      controller.abort();
      if (source) URL.revokeObjectURL(source);
    };
  }, [voice.id, onSessionExpired]);

  return (
    <VoiceDialog title="试听" voice={voice} onClose={onClose} onSessionExpired={onSessionExpired}>
      {url && (
        <audio
          controls
          autoPlay
          className="w-full"
          src={url}
          onError={() => setError('浏览器无法播放此试听，请检查音频文件。')}
        />
      )}
      {!url && !error && <p role="status">正在加载试听…</p>}
      {error && (
        <p role="alert" className="text-rose-700">
          {error}
        </p>
      )}
    </VoiceDialog>
  );
}

function mp3Base64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('无法读取文件，请重新选择。'));
    reader.onload = () => {
      const data = reader.result;
      if (typeof data !== 'string' || !data.includes(';base64,')) {
        reject(new Error('无法读取 MP3 文件。'));
        return;
      }
      resolve(data.slice(data.indexOf(',') + 1));
    };
    reader.readAsDataURL(file);
  });
}

export function VoiceUploadDialog({ voice, onSaved, ...actions }: VoiceActionProps) {
  const [file, setFile] = useState<File | null>(null);
  const [playback, setPlayback] = useState(false);
  const [generation, setGeneration] = useState(false);
  const issue =
    file && (!file.size || file.size > 5 * 1024 * 1024)
      ? '请选择非空且不超过 5 MiB 的文件。'
      : file && !file.name.toLowerCase().endsWith('.mp3') && file.type !== 'audio/mpeg'
        ? '仅支持 MP3 文件。'
        : '';

  async function upload() {
    if (!file || !playback || issue) return;
    const updated = await voiceLibraryApi.uploadPreview(voice.id, {
      mp3Base64: await mp3Base64(file),
      playbackAuthorized: playback,
      generationAuthorized: generation,
    });
    onSaved(
      updated,
      `「${updated.name}」试听已更新，${updated.hasSample ? '短样本可用' : '无短样本'}。`,
    );
  }

  return (
    <VoiceDialog
      {...actions}
      voice={voice}
      title={voice.hasPreview ? '替换试听' : '上传试听'}
      submit={{
        label: voice.hasPreview ? '确认替换' : '确认上传',
        disabled: !file || !!issue || !playback,
        run: upload,
      }}
    >
      <p className="leading-relaxed">
        请上传 5 分钟内、不超过 5 MiB 的官方 MP3。获生成授权后，2–5
        秒的录音可直接用作漫剧短样本，更长的录音会截短。录音不足 2 秒时仅提供试听。
      </p>
      <input
        type="file"
        accept=".mp3,audio/mpeg"
        aria-label="选择试听 MP3 文件"
        className="w-full text-slate-600 file:mr-3 file:cursor-pointer file:rounded-md file:border file:border-slate-300 file:px-3 file:py-2 file:font-medium"
        onChange={(event) => {
          setFile(event.target.files?.[0] ?? null);
          setPlayback(false);
          setGeneration(false);
        }}
      />
      {issue && (
        <p role="alert" className="text-rose-700">
          {issue}
        </p>
      )}
      <div className="space-y-3 rounded-lg bg-slate-50 p-3">
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            aria-label="播放授权"
            className="size-3.5 accent-indigo-600"
            required
            disabled={!file || !!issue}
            checked={playback}
            onChange={(event) => {
              setPlayback(event.target.checked);
              if (!event.target.checked) setGeneration(false);
            }}
          />
          我确认此录音已获平台播放授权（必选）
        </label>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            aria-label="生成授权"
            className="size-3.5 accent-indigo-600"
            disabled={!playback}
            checked={generation}
            onChange={(event) => setGeneration(event.target.checked)}
          />
          我确认此录音另获生成参考授权，可作为漫剧短样本
        </label>
      </div>
      {!generation && (
        <p className="text-amber-800">
          {voice.hasSample ? '替换后，原短样本将不再用于新生成。' : '仅授权播放时不提供生成样本。'}
        </p>
      )}
    </VoiceDialog>
  );
}
