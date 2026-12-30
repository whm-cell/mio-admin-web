import { useEffect, useRef, useState } from 'react';
import { ApiClientError, adminApi } from '../api';
import { voiceLibraryApi } from '../voiceLibrary';
import type {
  Voice,
  VoiceSyncJob,
  VoiceSyncScope,
  VoiceSyncStatus,
  VoiceSyncInput,
} from '../voiceLibrary';
import type { AdminModelItem } from '../types';
import { catalogErrorMessage } from './CreateModelModal';
import { VoiceDialog, voiceButton, voiceField, type DialogActions } from './VoiceDialog';

const terminal = new Set<VoiceSyncStatus>(['succeeded', 'partial', 'failed']);
const statusLabels: Record<VoiceSyncStatus, string> = {
  running: '进行中',
  succeeded: '已完成',
  partial: '部分完成',
  failed: '失败',
};
const stageLabels = { catalog: '目录', preview: '试听' } as const;
const modes: Array<{ value: VoiceSyncScope; label: string }> = [
  { value: 'catalog', label: '仅拉取上游目录（免费，仅新增/补空描述）' },
  { value: 'previews', label: '仅补全缺失试听与短样本（付费 TTS）' },
  { value: 'all', label: '目录 + 缺失试听' },
];
const defaultForm = {
  scope: 'catalog' as VoiceSyncScope,
  modelId: '',
  onlySelected: false,
  maxVoices: '20',
  previewText: '',
  apiKey: '',
  confirmPaidTts: false,
};

export interface VoiceSyncDialogProps extends DialogActions {
  selectedVoices?: Voice[];
  onCompletedRefresh: () => void;
  initialJob?: VoiceSyncJob | null;
  onJobChange?: (job: VoiceSyncJob | null) => void;
}

type FormState = typeof defaultForm;
type SyncErrors = NonNullable<VoiceSyncJob['summary']>['errors'];

function isTtsModel(model: AdminModelItem) {
  return model.audioRoutes.some(
    ({ operation, enabled, route }) =>
      operation === 'audio.tts' &&
      enabled &&
      route.driver === 'minimax-tts' &&
      route.vendor === 'minimax',
  );
}

function hasSyncChanges(summary: VoiceSyncJob['summary']) {
  return (
    !!summary &&
    summary.created + summary.enriched + summary.previewsBackfilled + summary.samplesBackfilled > 0
  );
}

function FailureTable({ errors }: { errors: SyncErrors }) {
  return (
    <table className="mt-2 w-full text-left">
      <caption className="sr-only">失败明细</caption>
      <thead>
        <tr>
          <th>上游 ID</th>
          <th>阶段</th>
          <th>原因</th>
        </tr>
      </thead>
      <tbody>
        {errors.map((error, index) => (
          <tr key={`${error.upstreamId}:${error.stage}:${index}`}>
            <td>{error.upstreamId}</td>
            <td>{stageLabels[error.stage]}</td>
            <td>
              {error.code} · {error.message}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface VoiceSyncControlsProps {
  form: FormState;
  missingSelected: Voice[];
  eligibleModels: AdminModelItem[];
  onScopeChange: (scope: VoiceSyncScope) => void;
  onTextChange: (key: 'modelId' | 'maxVoices' | 'previewText' | 'apiKey', value: string) => void;
  onCheckedChange: (key: 'onlySelected' | 'confirmPaidTts', checked: boolean) => void;
}

function VoiceSyncControls({
  form,
  missingSelected,
  eligibleModels,
  onScopeChange,
  onTextChange,
  onCheckedChange,
}: VoiceSyncControlsProps) {
  const paid = form.scope !== 'catalog';
  return (
    <div className="space-y-4">
      <label className="block space-y-1">
        <span>回填模式</span>
        <select
          className={voiceField}
          aria-label="回填模式"
          value={form.scope}
          onChange={(event) => onScopeChange(event.target.value as VoiceSyncScope)}
        >
          {modes.map((mode) => (
            <option key={mode.value} value={mode.value}>
              {mode.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-1">
        <span>临时 OneLink Key</span>
        <input
          className={voiceField}
          aria-label="临时 OneLink Key"
          type="password"
          value={form.apiKey}
          onChange={(event) => onTextChange('apiKey', event.target.value)}
        />
      </label>
      {paid && (
        <>
          <label className="block space-y-1">
            <span>同步型号</span>
            <select
              className={voiceField}
              aria-label="同步型号"
              value={form.modelId}
              onChange={(event) => onTextChange('modelId', event.target.value)}
            >
              <option value="">
                {eligibleModels.length
                  ? '选择启用的 MiniMax TTS 型号'
                  : '没有可用的 MiniMax TTS 型号'}
              </option>
              {eligibleModels.map((model) => (
                <option key={model.rawModelId} value={model.rawModelId}>
                  {model.displayLabel || model.rawModelId}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span>单次上限</span>
            <input
              className={voiceField}
              aria-label="单次上限"
              type="number"
              min={1}
              max={50}
              step={1}
              value={form.maxVoices}
              onChange={(event) => onTextChange('maxVoices', event.target.value)}
            />
          </label>
          <label className="block space-y-1">
            <span>试听文案</span>
            <textarea
              className={voiceField}
              aria-label="试听文案"
              value={form.previewText}
              onChange={(event) => onTextChange('previewText', event.target.value)}
            />
          </label>
          {missingSelected.length > 0 && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                aria-label="仅补缺试听"
                checked={form.onlySelected}
                onChange={(event) => onCheckedChange('onlySelected', event.target.checked)}
              />
              <span>仅补缺试听</span>（{missingSelected.length} 条）
            </label>
          )}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              aria-label="付费确认"
              checked={form.confirmPaidTts}
              onChange={(event) => onCheckedChange('confirmPaidTts', event.target.checked)}
            />
            <span>付费确认</span>（我确认此同步可能产生上游费用且已手动确认）
          </label>
        </>
      )}
    </div>
  );
}

function VoiceSyncReceipt({
  job,
  error,
  onRetry,
}: {
  job: VoiceSyncJob;
  error: string;
  onRetry: () => void;
}) {
  const summary = job.summary;
  return (
    <div className="rounded border border-slate-200 p-3">
      <p role="status">
        任务{statusLabels[job.status]}（{job.progress.processed}/{job.progress.total ?? '—'}）
      </p>
      {summary && terminal.has(job.status) && (
        <p>
          {statusLabels[job.status]} · 新增 {summary.created} · 补空描述 {summary.enriched} · 补试听{' '}
          {summary.previewsBackfilled} · 补短样本 {summary.samplesBackfilled} · 跳过{' '}
          {summary.skipped} · 失败 {summary.failed}
        </p>
      )}
      {job.errorMessage && <p role="alert">{job.errorMessage}</p>}
      {error && (
        <div className="mt-2 space-y-2">
          <p role="alert" className="text-rose-700">
            {error}
          </p>
          {job.status === 'running' && (
            <button type="button" className={voiceButton} onClick={onRetry}>
              重试读取状态
            </button>
          )}
        </div>
      )}
      {summary?.errors.length ? <FailureTable errors={summary.errors} /> : null}
    </div>
  );
}

export function VoiceSyncDialog({
  onClose,
  onSessionExpired,
  selectedVoices = [],
  onCompletedRefresh,
  initialJob = null,
  onJobChange,
}: VoiceSyncDialogProps) {
  const [form, setForm] = useState<FormState>(defaultForm);
  const [models, setModels] = useState<AdminModelItem[]>([]);
  const [job, setJob] = useState<VoiceSyncJob | null>(initialJob);
  const [hasSavedKey, setHasSavedKey] = useState(false);
  const [error, setError] = useState('');
  const [pollNonce, setPollNonce] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const paid = form.scope !== 'catalog';
  const missingSelected = selectedVoices.filter((voice) => !voice.hasPreview);
  const eligibleModels = models.filter(isTtsModel);
  const runningJobId = job?.status === 'running' ? job.id : null;

  useEffect(() => {
    let active = true;
    adminApi
      .getProbeStatus()
      .then((probe) => {
        if (active) setHasSavedKey(probe.hasSavedKey);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        if (reason instanceof ApiClientError && reason.status === 401) {
          onSessionExpired();
          return;
        }
        setError(catalogErrorMessage(reason, '无法加载音色同步配置，请重试。'));
      });
    return () => {
      active = false;
    };
  }, [onSessionExpired]);

  useEffect(() => {
    if (!paid) {
      setModels([]);
      return;
    }
    let active = true;
    adminApi
      .listModels({ category: 'voice', status: 'enabled' })
      .then((result) => {
        if (active) setModels(result.items);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        if (reason instanceof ApiClientError && reason.status === 401) {
          onSessionExpired();
          return;
        }
        setError(catalogErrorMessage(reason, '无法加载可用的 MiniMax TTS 型号，请重试。'));
      });
    return () => {
      active = false;
    };
  }, [paid, onSessionExpired]);

  useEffect(() => {
    if (!job && initialJob) {
      setJob(initialJob);
      onJobChange?.(initialJob);
    }
  }, [initialJob, job, onJobChange]);

  useEffect(() => {
    if (!runningJobId) {
      if (timer.current) clearTimeout(timer.current);
      return;
    }
    const controller = new AbortController();
    const poll = async () => {
      try {
        const next = (await voiceLibraryApi.getSyncJob(runningJobId, controller.signal)).job;
        if (controller.signal.aborted) return;
        setJob(next);
        onJobChange?.(next);
        if (terminal.has(next.status)) {
          if (hasSyncChanges(next.summary)) onCompletedRefresh();
        } else timer.current = setTimeout(poll, 2000);
      } catch (reason: unknown) {
        if (controller.signal.aborted) return;
        if (reason instanceof ApiClientError && reason.status === 401) {
          onSessionExpired();
          return;
        }
        setError(catalogErrorMessage(reason, '同步状态读取失败，请重试。'));
      }
    };
    timer.current = setTimeout(poll, 2000);
    return () => {
      controller.abort();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [runningJobId, onCompletedRefresh, onJobChange, onSessionExpired, pollNonce]);

  function updateText(key: 'modelId' | 'maxVoices' | 'previewText' | 'apiKey', value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function updateChecked(key: 'onlySelected' | 'confirmPaidTts', checked: boolean) {
    setForm((current) => ({ ...current, [key]: checked }));
  }

  function updateScope(scope: VoiceSyncScope) {
    setError('');
    setForm((current) => ({ ...current, scope }));
  }

  function retryPolling() {
    setError('');
    setPollNonce((value) => value + 1);
  }

  async function start() {
    setError('');
    if (form.scope === 'catalog') {
      const input: VoiceSyncInput = {
        scope: 'catalog',
        ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
      };
      const result = await voiceLibraryApi.startSync(input);
      setJob(result.job);
      onJobChange?.(result.job);
      if (terminal.has(result.job.status) && hasSyncChanges(result.job.summary)) {
        onCompletedRefresh();
      }
      return;
    }
    const maxVoices = Number(form.maxVoices);
    if (
      !/^\d+$/.test(form.maxVoices) ||
      !Number.isInteger(maxVoices) ||
      maxVoices < 1 ||
      maxVoices > 50
    ) {
      setError('单次上限必须是 1–50 的整数。');
      return;
    }
    if (!form.modelId || !eligibleModels.length || !form.confirmPaidTts) return;
    const input: VoiceSyncInput = {
      scope: form.scope,
      modelId: form.modelId,
      maxVoices,
      confirmPaidTts: true,
      ...(form.previewText.trim() ? { previewText: form.previewText.trim() } : {}),
      ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
      ...(form.onlySelected && missingSelected.length
        ? { voiceIds: missingSelected.map((voice) => voice.id) }
        : {}),
    };
    const result = await voiceLibraryApi.startSync(input);
    setJob(result.job);
    onJobChange?.(result.job);
    if (terminal.has(result.job.status) && hasSyncChanges(result.job.summary)) {
      onCompletedRefresh();
    }
  }

  const submitDisabled =
    job?.status === 'running' ||
    (paid && (!form.modelId || !eligibleModels.length || !form.confirmPaidTts));
  return (
    <VoiceDialog
      title="拉取回填"
      onClose={onClose}
      onSessionExpired={onSessionExpired}
      submit={{ label: '开始同步', disabled: submitDisabled, run: start }}
    >
      <p role="status">OneLink 探测 Key：{hasSavedKey ? '已保存' : '未保存'}</p>
      {error && job?.status !== 'running' && (
        <p role="alert" className="rounded bg-rose-50 p-2 text-rose-700">
          {error}
        </p>
      )}
      <VoiceSyncControls
        form={form}
        missingSelected={missingSelected}
        eligibleModels={eligibleModels}
        onScopeChange={updateScope}
        onTextChange={updateText}
        onCheckedChange={updateChecked}
      />
      {job && <VoiceSyncReceipt job={job} error={error} onRetry={retryPolling} />}
    </VoiceDialog>
  );
}
