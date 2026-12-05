import { CODE_LABELS } from '../api';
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
  { usage: 'voice', label: '语音', description: '用于文字转语音（配音）' },
  { usage: 'music', label: '音乐', description: '仅管理端记录，不触发生成' },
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
  usage: PlatformDefaultUsage;
  label: string;
  description?: string;
  current: AdminPlatformDefaultItem | undefined;
  candidates: AdminModelItem[] | null;
  saving: boolean;
  onChange: ChangeDefault;
}

function modelOptionLabel(rawModelId: string, displayLabel: string | null | undefined) {
  return displayLabel && displayLabel !== rawModelId
    ? `${displayLabel} (${rawModelId})`
    : rawModelId;
}

function UsageSettings({
  usage,
  label,
  description,
  current,
  candidates,
  saving,
  onChange,
}: UsageSettingsProps) {
  const selectId = `platform-default-${usage}`;
  const currentId = current?.rawModelId ?? '';
  const currentCandidate = candidates?.find(({ rawModelId }) => rawModelId === currentId);
  const options =
    currentId && !currentCandidate
      ? [{ rawModelId: currentId, displayLabel: current?.displayLabel }, ...(candidates ?? [])]
      : (candidates ?? []);
  const emptyLabel = options.length ? '未设置' : '暂无可选模型';
  const currentLabel = currentId
    ? modelOptionLabel(currentId, current?.displayLabel || currentCandidate?.displayLabel)
    : emptyLabel;

  return (
    <div className="min-w-0 space-y-1">
      <div className="flex h-4 items-center gap-1 text-xs font-medium whitespace-nowrap text-slate-700">
        <label htmlFor={selectId}>{label}</label>
        {description && (
          <span
            role="img"
            aria-label={description}
            title={description}
            className="inline-grid size-3.5 cursor-help place-items-center rounded-full border border-slate-300 text-[10px] leading-none text-slate-500"
          >
            ?
          </span>
        )}
      </div>
      <select
        aria-label={`${label}默认模型`}
        id={selectId}
        value={current?.rawModelId ?? ''}
        title={currentLabel}
        onChange={(event) => void onChange(usage, event.target.value || null)}
        disabled={saving || options.length === 0}
        className="h-8 w-full min-w-0 truncate rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-800 enabled:cursor-pointer focus-visible:outline-indigo-500 disabled:bg-slate-50 disabled:text-slate-500"
      >
        <option value="">{emptyLabel}</option>
        {options.map(({ rawModelId, displayLabel }) => {
          const optionLabel =
            rawModelId === currentId ? currentLabel : modelOptionLabel(rawModelId, displayLabel);
          return (
            <option key={rawModelId} value={rawModelId} title={optionLabel}>
              {optionLabel}
            </option>
          );
        })}
      </select>
    </div>
  );
}

function readableError(message: string, fallback: string) {
  const code = message.trim();
  if (Object.hasOwn(CODE_LABELS, code)) return CODE_LABELS[code];
  return /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(code) ? fallback : message;
}

export function PlatformDefaultsCard({
  items,
  platformDefaults,
  candidatesError,
  saving,
  error,
  onChange,
}: PlatformDefaultsCardProps) {
  const alert = [
    error && readableError(error, '更新平台默认模型失败，请重试。'),
    candidatesError && `完整候选加载失败，请刷新目录。${readableError(candidatesError, '')}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section
      aria-labelledby="platform-defaults-title"
      aria-busy={saving}
      className="@container min-w-0 space-y-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-2xs"
    >
      <div className="flex h-5 min-w-0 items-center gap-3">
        <h2 id="platform-defaults-title" className="shrink-0 text-sm font-semibold text-slate-900">
          平台默认模型
        </h2>
        {alert && (
          <p role="alert" title={alert} className="min-w-0 truncate text-xs text-rose-700">
            {alert}
          </p>
        )}
      </div>
      {platformDefaults ? (
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 @lg:grid-cols-3 @min-[54rem]:grid-cols-5">
          {PLATFORM_DEFAULT_USAGES.map(({ usage, label, description }) => (
            <UsageSettings
              key={usage}
              usage={usage}
              label={label}
              description={description}
              current={platformDefaults.find((entry) => entry.usage === usage)}
              candidates={
                items && !candidatesError
                  ? items.filter((item) => isPlatformDefaultCandidate(item, usage))
                  : null
              }
              saving={saving}
              onChange={onChange}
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
