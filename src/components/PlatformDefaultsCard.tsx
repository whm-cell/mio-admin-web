import { useState } from 'react';
import type { FormEvent } from 'react';
import type { AdminModelItem, AdminPlatformDefaultItem, PlatformDefaultUsage } from '../types';
import { readChatContextWindow } from './chatContextWindow';

const PLATFORM_DEFAULT_USAGES: readonly {
  usage: PlatformDefaultUsage;
  label: string;
  description?: string;
}[] = [
  { usage: 'chat', label: '对话' },
  { usage: 'image', label: '图片' },
  { usage: 'video', label: '视频' },
  { usage: 'voice', label: '语音', description: '用于文字转语音（配音）。' },
  { usage: 'music', label: '音乐', description: '仅供管理端记录，支持隐藏或无路由的音乐模型。' },
];

const HIDDEN_MODEL_REASON = '模型已隐藏，尚未上架';

function platformDefaultBlocker(item: AdminModelItem, usage: PlatformDefaultUsage): string | null {
  if (usage === 'music') return item.category === 'music' ? null : '仅适用于音乐分类模型';
  if (!item.policy.userVisible) return HIDDEN_MODEL_REASON;
  if (usage === 'voice') {
    const tts = item.audioRoutes.find(({ operation }) => operation === 'audio.tts');
    if (!tts) return '尚未配置配音路由（audio.tts）';
    if (!tts.enabled) return '配音路由未启用';
    return tts.runtimeAvailable === true ? null : '配音路由运行未就绪';
  }
  const route = item[`${usage}RouteMeta`];
  if (route?.enabled !== true) return route ? '路由未启用' : '尚未配置路由';
  if (usage === 'chat' && readChatContextWindow(item.chatRoute) === null) {
    return '缺少 contextWindow';
  }
  if (usage === 'image' && item.imageRouteMeta?.runtimeAvailable === false) {
    return '图片路由运行未就绪（含异步生图）';
  }
  if (usage === 'video' && item.videoRouteMeta?.runtimeAvailable === false) {
    return '视频运行未就绪';
  }
  return null;
}

export function isPlatformDefaultCandidate(item: AdminModelItem, usage: PlatformDefaultUsage) {
  return platformDefaultBlocker(item, usage) === null;
}

type ChangeDefault = (usage: PlatformDefaultUsage, rawModelId: string | null) => Promise<boolean>;

interface PlatformDefaultRowProps {
  item: AdminModelItem;
  platformDefaults: AdminPlatformDefaultItem[] | null;
}

export function PlatformDefaultBadges({ item, platformDefaults }: PlatformDefaultRowProps) {
  return PLATFORM_DEFAULT_USAGES.filter(({ usage }) =>
    platformDefaults?.some(
      (entry) => entry.usage === usage && entry.rawModelId === item.rawModelId,
    ),
  ).map(({ usage, label }) => (
    <span
      key={usage}
      className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[11px] font-medium"
    >
      平台默认 · {label}
    </span>
  ));
}

export function PlatformDefaultActions({
  item,
  platformDefaults,
  saving,
  onChange,
}: PlatformDefaultRowProps & { saving: boolean; onChange: ChangeDefault }) {
  const usageStates = PLATFORM_DEFAULT_USAGES.filter(({ usage }) => {
    if (item.category === usage) return true;
    if (usage === 'music') return false;
    if (usage === 'voice') return item.audioRoutes.length > 0;
    return item[`${usage}RouteMeta`] !== null;
  }).map(({ usage, label }) => ({ usage, label, blocker: platformDefaultBlocker(item, usage) }));
  const availableUsages = usageStates.filter(
    ({ usage, blocker }) =>
      blocker === null &&
      platformDefaults &&
      !platformDefaults.some(
        (entry) => entry.usage === usage && entry.rawModelId === item.rawModelId,
      ),
  );
  const modelBlocker =
    !item.policy.userVisible && item.category !== 'music'
      ? HIDDEN_MODEL_REASON
      : usageStates.length === 0
        ? '没有适用的已启用路由'
        : null;
  const blockedUsages = modelBlocker ? [] : usageStates.filter(({ blocker }) => blocker !== null);
  if (availableUsages.length === 0 && !modelBlocker && blockedUsages.length === 0) return null;

  return (
    <div className="mt-1.5 space-y-1.5">
      {availableUsages.length > 0 && (
        <div className="flex flex-wrap justify-end gap-1.5">
          {availableUsages.map(({ usage, label }) => (
            <button
              key={usage}
              type="button"
              disabled={saving}
              onClick={() => void onChange(usage, item.rawModelId)}
              className="rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-medium whitespace-nowrap text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 enabled:cursor-pointer"
            >
              设为默认 · {label}
            </button>
          ))}
        </div>
      )}
      {modelBlocker && (
        <p className="text-[11px] text-slate-600">不能设为平台默认：{modelBlocker}</p>
      )}
      {blockedUsages.map(({ usage, label, blocker }) => (
        <p key={usage} className="text-[11px] text-slate-600">
          {label}默认不可用：{blocker}
        </p>
      ))}
    </div>
  );
}

interface PlatformDefaultsCardProps {
  items: AdminModelItem[] | null;
  platformDefaults: AdminPlatformDefaultItem[] | null;
  candidatesError: string | null;
  saving: boolean;
  error: string | null;
  onChange: ChangeDefault;
}

interface UsageSettingsProps {
  label: string;
  description?: string;
  current: AdminPlatformDefaultItem | undefined;
  candidates: AdminModelItem[] | null;
  saving: boolean;
  onChange: (rawModelId: string | null) => Promise<boolean>;
}

function UsageSettings({
  label,
  description,
  current,
  candidates,
  saving,
  onChange,
}: UsageSettingsProps) {
  const [selection, setSelection] = useState('');
  const selectedModel = candidates?.find((item) => item.rawModelId === selection);
  const canSetDefault = !saving && selectedModel && selection !== current?.rawModelId;

  async function changeDefault(rawModelId: string | null) {
    if (await onChange(rawModelId)) setSelection('');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSetDefault) void changeDefault(selection);
  }

  return (
    <form
      onSubmit={submit}
      className="flex min-w-0 flex-col space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3"
    >
      <div>
        <div className="text-xs font-semibold text-slate-900">{label}</div>
        {description && <p className="mt-1 text-[11px] text-slate-500">{description}</p>}
      </div>
      <div aria-live="polite" className="min-h-12 flex-1 text-xs text-slate-600">
        当前默认：{' '}
        {current?.rawModelId ? (
          <>
            <span className="font-medium break-all text-slate-900">
              {current.displayLabel || current.rawModelId}
            </span>
            {current.displayLabel && current.displayLabel !== current.rawModelId && (
              <div className="break-all font-mono text-[11px] text-slate-500">
                {current.rawModelId}
              </div>
            )}
            <div className="break-words text-[11px] text-slate-500">
              最近更新人：{current.updatedBy ?? '—'} · 最近更新时间：
              {current.updatedAt ? (
                <time dateTime={current.updatedAt}>
                  {new Date(current.updatedAt).toLocaleString('zh-CN')}
                </time>
              ) : (
                '—'
              )}
            </div>
          </>
        ) : (
          <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-medium">
            未设置
          </span>
        )}
      </div>
      <select
        aria-label={`${label}默认模型`}
        value={selectedModel?.rawModelId ?? ''}
        onChange={(event) => setSelection(event.target.value)}
        disabled={saving || !candidates?.length}
        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 disabled:opacity-50"
      >
        <option value="">
          {candidates
            ? candidates.length > 0
              ? '选择模型'
              : '暂无可设为默认的模型'
            : '完整候选暂不可用'}
        </option>
        {candidates?.map((item) => (
          <option key={item.rawModelId} value={item.rawModelId}>
            {item.displayLabel && item.displayLabel !== item.rawModelId
              ? `${item.displayLabel} (${item.rawModelId})`
              : item.rawModelId}
          </option>
        ))}
      </select>
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={!canSetDefault}
          aria-label={`设为${label}默认模型`}
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50 enabled:cursor-pointer"
        >
          设为默认
        </button>
        <button
          type="button"
          disabled={saving || !current?.rawModelId}
          aria-label={`清空${label}默认模型`}
          onClick={() => void changeDefault(null)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 enabled:cursor-pointer"
        >
          清空
        </button>
      </div>
    </form>
  );
}

export function PlatformDefaultsCard({
  items,
  platformDefaults,
  candidatesError,
  saving,
  error,
  onChange,
}: PlatformDefaultsCardProps) {
  return (
    <section
      aria-labelledby="platform-defaults-title"
      aria-busy={saving}
      className="@container space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
    >
      <h2 id="platform-defaults-title" className="text-sm font-semibold text-slate-900">
        平台默认模型
      </h2>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {error}
        </p>
      )}
      {candidatesError && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          完整候选加载失败，请刷新目录。{candidatesError}
        </p>
      )}
      {platformDefaults ? (
        <div className="grid gap-3 @sm:grid-cols-2 @2xl:grid-cols-3 @min-[58rem]:grid-cols-5">
          {PLATFORM_DEFAULT_USAGES.map(({ usage, label, description }) => (
            <UsageSettings
              key={usage}
              label={label}
              description={description}
              current={platformDefaults.find((entry) => entry.usage === usage)}
              candidates={
                items && !candidatesError
                  ? items.filter((item) => isPlatformDefaultCandidate(item, usage))
                  : null
              }
              saving={saving}
              onChange={(rawModelId) => onChange(usage, rawModelId)}
            />
          ))}
        </div>
      ) : (
        !candidatesError && (
          <p className="text-xs text-slate-500">
            {items ? '当前服务未返回平台默认模型配置。' : '正在加载平台默认模型…'}
          </p>
        )
      )}
    </section>
  );
}
