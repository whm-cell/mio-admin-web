import { routeFormatsSummary } from './inputMediaFormats';
import { Ellipsis, Eye, EyeOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { CODE_LABELS } from '../api';
import type {
  AdminModelItem,
  AdminPlatformDefaultItem,
  Category,
  PlatformDefaultUsage,
  RouteMeta,
} from '../types';
import {
  formatContextWindowTokens,
  isChatRouteMissingContextWindow,
  isChatRouteMissingMaxOutputTokens,
  readChatContextWindow,
} from './chatContextWindow';
import { OPERATION_LABELS } from './providerOperations';

export const MODEL_CATEGORY_LABELS: Record<Category, string> = {
  chat: '对话',
  image: '图片',
  video: '视频',
  voice: '语音',
  music: '音乐',
};

const PLATFORM_DEFAULT_USAGES: readonly {
  usage: PlatformDefaultUsage;
  label: string;
  description?: string;
}[] = [
  { usage: 'chat', label: MODEL_CATEGORY_LABELS.chat },
  { usage: 'image', label: MODEL_CATEGORY_LABELS.image },
  { usage: 'video', label: MODEL_CATEGORY_LABELS.video },
  { usage: 'voice', label: MODEL_CATEGORY_LABELS.voice, description: '用于文字转语音（配音）' },
  { usage: 'music', label: MODEL_CATEGORY_LABELS.music, description: '仅管理端记录，不触发生成' },
];

const HIDDEN_MODEL_REASON = '模型已隐藏，尚未上架';

function implicitDefaultBlocker(item: AdminModelItem, usage: PlatformDefaultUsage): string | null {
  switch (usage) {
    case 'chat': {
      const missingRouteBody = item.chatRoute === null && item.chatRouteMeta?.enabled === true;
      const missingContextWindow = missingRouteBody || isChatRouteMissingContextWindow(item);
      const missingMaxOutputTokens = missingRouteBody || isChatRouteMissingMaxOutputTokens(item);
      if (missingContextWindow) {
        return missingMaxOutputTokens ? '缺上下文与最大输出' : '缺上下文';
      }
      return missingMaxOutputTokens ? '缺最大输出' : null;
    }
    case 'image':
      return item.imageRouteMeta?.enabled && item.imageRouteMeta.runtimeAvailable === false
        ? '图片路由运行未就绪（含异步生图）'
        : null;
    case 'video':
      return item.videoRouteMeta?.enabled && item.videoRouteMeta.runtimeAvailable === false
        ? '视频运行未就绪'
        : null;
    case 'voice': {
      const tts = item.audioRoutes.find(({ operation }) => operation === 'audio.tts');
      if (!tts) {
        return item.audioRoutes.length > 0 ? '未配置配音路由' : null;
      }
      return tts.enabled && tts.runtimeAvailable !== true ? '配音路由运行未就绪' : null;
    }
    case 'music':
      return null;
  }
}

function explicitDefaultBlocker(item: AdminModelItem, usage: PlatformDefaultUsage): string | null {
  if (usage === 'music') return item.category === 'music' ? null : '仅适用于音乐分类模型';
  if (!item.policy.userVisible) return HIDDEN_MODEL_REASON;
  if (usage === 'voice') {
    const tts = item.audioRoutes.find(({ operation }) => operation === 'audio.tts');
    if (!tts) return '未配置配音路由';
    if (!tts.enabled) return '配音路由未启用';
  } else {
    const route = item[`${usage}RouteMeta`];
    if (route?.enabled !== true) return route ? '路由未启用' : '尚未配置路由';
  }
  return null;
}

export function isPlatformDefaultCandidate(item: AdminModelItem, usage: PlatformDefaultUsage) {
  return (explicitDefaultBlocker(item, usage) ?? implicitDefaultBlocker(item, usage)) === null;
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
      className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-100 text-slate-700 text-[11px] font-medium"
    >
      平台默认 · {label}
    </span>
  ));
}

export function getRowDefaultState(
  item: AdminModelItem,
  platformDefaults: AdminPlatformDefaultItem[] | null,
) {
  const availableUsages = PLATFORM_DEFAULT_USAGES.filter(
    ({ usage }) =>
      platformDefaults !== null &&
      isPlatformDefaultCandidate(item, usage) &&
      !platformDefaults.some(
        (entry) => entry.usage === usage && entry.rawModelId === item.rawModelId,
      ),
  ).map(({ usage, label }) => ({ usage, label }));
  const implicitBlockers = PLATFORM_DEFAULT_USAGES.flatMap(({ usage }) => {
    const message = implicitDefaultBlocker(item, usage);
    return message ? [message] : [];
  });
  for (const { operation, enabled, runtimeAvailable } of item.audioRoutes) {
    if (operation !== 'audio.tts' && enabled && runtimeAvailable === false) {
      implicitBlockers.push(OPERATION_LABELS[operation] + '路由运行未就绪');
    }
  }
  return { availableUsages, implicitBlockers };
}

interface PlatformDefaultsCardProps {
  items: AdminModelItem[] | null;
  platformDefaults: AdminPlatformDefaultItem[] | null;
  candidatesError: string | null;
  saving: boolean;
  error: string | null;
  onChange: ChangeDefault;
}

interface DefaultModelOption {
  rawModelId: string;
  displayLabel: string | null;
  blocker: string | null;
}

function modelOptionsForUsage(
  items: AdminModelItem[],
  usage: PlatformDefaultUsage,
): DefaultModelOption[] {
  return items.flatMap((item) => {
    if (explicitDefaultBlocker(item, usage)) return [];
    const blocker = implicitDefaultBlocker(item, usage);
    if (blocker && (usage !== 'chat' || item.chatRoute === null)) return [];
    return [{ rawModelId: item.rawModelId, displayLabel: item.displayLabel, blocker }];
  });
}

interface UsageSettingsProps {
  usage: PlatformDefaultUsage;
  label: string;
  description?: string;
  current: AdminPlatformDefaultItem | undefined;
  modelOptions: DefaultModelOption[];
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
  modelOptions,
  saving,
  onChange,
}: UsageSettingsProps) {
  const selectId = `platform-default-${usage}`;
  const currentId = current?.rawModelId ?? '';
  const currentOption = modelOptions.find(({ rawModelId }) => rawModelId === currentId);
  const options =
    currentId && !currentOption
      ? [
          { rawModelId: currentId, displayLabel: current?.displayLabel ?? null, blocker: null },
          ...modelOptions,
        ]
      : modelOptions;
  const emptyLabel = options.length ? '未设置' : '暂无可选模型';
  const currentLabel = currentId
    ? modelOptionLabel(currentId, current?.displayLabel || currentOption?.displayLabel)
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
        {options.map(({ rawModelId, displayLabel, blocker }) => {
          const name =
            rawModelId === currentId ? currentLabel : modelOptionLabel(rawModelId, displayLabel);
          const optionLabel = blocker ? `${name} · ${blocker}` : name;
          return (
            <option
              key={rawModelId}
              value={rawModelId}
              title={optionLabel}
              disabled={blocker ? true : undefined}
            >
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
      className="@container min-w-0 space-y-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5"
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
              modelOptions={items && !candidatesError ? modelOptionsForUsage(items, usage) : []}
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

interface RouteSummary {
  label: string;
  compact?: string;
  details: string;
  meta: Pick<RouteMeta, 'enabled' | 'declarationVersion'>;
}

function imageDetails(route: AdminModelItem['imageRoute']) {
  const params = route?.paramSpec as Record<string, unknown> | undefined;
  const output = route?.outputSpec as Record<string, unknown> | undefined;
  const compact = params?.requiresAsync ? '异步' : '同步';
  const size =
    Array.isArray(params?.allowedSizes) && params.allowedSizes.length
      ? `尺寸 ${params.allowedSizes.join('/')}`
      : null;
  const ratio =
    Array.isArray(params?.allowedAspectRatios) && params.allowedAspectRatios.length
      ? `比例 ${params.allowedAspectRatios.join('/')}`
      : null;
  const format = output?.fixedOutputFormat
    ? `固定 ${String(output.fixedOutputFormat).toUpperCase()}`
    : Array.isArray(params?.allowedOutputFormats) && params.allowedOutputFormats.length
      ? `格式 ${params.allowedOutputFormats.join('/')}`
      : null;
  return {
    compact: route ? compact : undefined,
    details: route
      ? [
          compact,
          size,
          ratio,
          `输出 n≤${Number(params?.maxN ?? 1)}`,
          `参考图≤${Number(params?.maxReferenceImages ?? 0)}张`,
          format,
          routeFormatsSummary(route, 'image.generate'),
        ]
          .filter(Boolean)
          .join(' · ')
      : '',
  };
}

function routeSummaries(item: AdminModelItem): RouteSummary[] {
  const summaries: RouteSummary[] = [];
  if (item.chatRouteMeta) {
    const context = readChatContextWindow(item.chatRoute);
    const capability = item.chatRoute?.capabilityMetadata as Record<string, unknown> | undefined;
    const tokenBudget = capability?.maxOutputTokens ?? '未配置(默认1024)';
    const input = Array.isArray(capability?.inputModalities)
      ? capability.inputModalities.join('+')
      : 'text';
    const compact = context ? formatContextWindowTokens(context) : undefined;
    summaries.push({
      label: '对话',
      compact,
      meta: item.chatRouteMeta,
      details: [
        item.chatRouteMeta.driver,
        `maxTokens=${String(tokenBudget)}`,
        compact && `ctx=${compact}`,
        `输入=${input}`,
        routeFormatsSummary(item.chatRoute, 'chat'),
      ]
        .filter(Boolean)
        .join(' · '),
    });
  }
  if (item.imageRouteMeta)
    summaries.push({ label: '生图', meta: item.imageRouteMeta, ...imageDetails(item.imageRoute) });
  if (item.videoRouteMeta) {
    const params = item.videoRoute?.paramSpec as
      { supportedModes?: unknown; parameters?: { resolutions?: unknown } } | undefined;
    const modes = Array.isArray(params?.supportedModes) ? params.supportedModes.join('/') : '';
    const resolutions = params?.parameters?.resolutions;
    summaries.push({
      label: '视频',
      compact:
        Array.isArray(resolutions) && resolutions.length ? String(resolutions.at(-1)) : undefined,
      meta: item.videoRouteMeta,
      details: [
        item.videoRouteMeta.driver,
        modes && `模式 ${modes}`,
        routeFormatsSummary(item.videoRoute, 'video.generate'),
        Array.isArray(resolutions) && resolutions.length && `分辨率 ${resolutions.join('/')}`,
      ]
        .filter(Boolean)
        .join(' · '),
    });
  }
  for (const audio of item.audioRoutes) {
    summaries.push({
      label:
        audio.operation === 'audio.tts' && audio.enabled
          ? '配音 TTS'
          : OPERATION_LABELS[audio.operation],
      meta: audio,
      details: [
        `${String(audio.route.driver)} · ${String(audio.route.submitPath)} · ${audio.verifiedUserCount} 账号实测`,
        routeFormatsSummary(audio.route, audio.operation),
      ]
        .filter(Boolean)
        .join(' · '),
    });
  }
  return summaries;
}

function missingRouteLabel(item: AdminModelItem, hasRoutes: boolean) {
  const { category } = item;
  if (category === 'music') return '音乐生成未接入';
  if (!hasRoutes) return '未配路由';
  if (!category) return null;
  const configured =
    category === 'voice' ? item.audioRoutes.length > 0 : Boolean(item[`${category}RouteMeta`]);
  return configured ? null : `未配置${MODEL_CATEGORY_LABELS[category]}路由`;
}

function RouteCapabilitySummary({
  item,
  implicitBlockers,
}: {
  item: AdminModelItem;
  implicitBlockers: string[];
}) {
  const routes = routeSummaries(item);
  const missingRoute = missingRouteLabel(item, routes.length > 0);
  return (
    <>
      {missingRoute && <p className="font-medium text-amber-800">{missingRoute}</p>}
      {routes.map(({ label, compact, meta, details }) => {
        const text = meta.enabled
          ? [label, compact].filter(Boolean).join(' · ')
          : `${label} · 路由已停用`;
        return (
          <p
            key={label}
            title={[
              `${label} v${meta.declarationVersion}`,
              meta.enabled ? '已启用' : '已停用',
              details,
            ]
              .filter(Boolean)
              .join(' · ')}
            className={`truncate ${meta.enabled ? 'text-slate-700' : 'font-medium text-amber-800'}`}
          >
            {text}
          </p>
        );
      })}
      {implicitBlockers.map((blocker) => (
        <p
          key={blocker}
          title={
            blocker === '缺上下文' ? '普通对话可用，漫剧分块与自动压缩需配置上下文窗口' : blocker
          }
          className="truncate font-medium text-amber-800"
        >
          {blocker}
        </p>
      ))}
      {item.policy.callNotes && (
        <p title={item.policy.callNotes} className="truncate text-slate-500">
          调用备注 {item.policy.callNotes}
        </p>
      )}
    </>
  );
}
const checkboxClass = 'size-4 accent-indigo-600 focus-visible:outline-indigo-500';
const buttonLayout =
  'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-50';
const buttonClass = buttonLayout + ' border-slate-300 bg-white text-slate-700 hover:bg-slate-50';

interface MenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
}

export function CatalogMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<CSSProperties | null>(null);

  function toggle() {
    const rect = trigger.current?.getBoundingClientRect();
    if (position) setPosition(null);
    else if (rect) {
      const above =
        window.innerHeight - rect.bottom < items.length * 34 + 12 &&
        rect.top > window.innerHeight - rect.bottom;
      setPosition({
        right: Math.max(8, window.innerWidth - rect.right),
        ...(above ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      });
    } else setPosition({});
  }

  useEffect(() => {
    if (!position || !menu.current || !trigger.current) return;
    const root = trigger.current.parentElement;
    menu.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !root?.contains(event.target)) setPosition(null);
    }
    function closeOnResize() {
      setPosition(null);
    }
    document.addEventListener('pointerdown', closeOutside);
    window.addEventListener('resize', closeOnResize);
    window.addEventListener('scroll', closeOnResize, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      window.removeEventListener('resize', closeOnResize);
      window.removeEventListener('scroll', closeOnResize, true);
    };
  }, [position]);

  function closeAndRestoreFocus() {
    setPosition(null);
    trigger.current?.focus({ preventScroll: true });
  }

  function handleMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Tab') {
      closeAndRestoreFocus();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      closeAndRestoreFocus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const options = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
    );
    const current = options.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? options.length - 1
          : current + (event.key === 'ArrowDown' ? 1 : -1);
    event.preventDefault();
    options[(next + options.length) % options.length]?.focus();
  }

  return (
    <div className="inline-flex">
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={position !== null}
        title={label}
        onClick={toggle}
        className={buttonClass + ' px-2'}
      >
        <Ellipsis aria-hidden="true" className="size-4" />
      </button>
      {position && (
        <div
          ref={menu}
          role="menu"
          aria-label={label}
          onKeyDown={handleMenuKey}
          style={position}
          className="fixed z-30 w-max min-w-36 rounded-md border border-slate-200 bg-white p-1 text-left"
        >
          {items.map(({ label: itemLabel, disabled, danger, onSelect }) => (
            <button
              key={itemLabel}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={disabled}
              onClick={() => {
                closeAndRestoreFocus();
                onSelect();
              }}
              className={`block w-full rounded px-2.5 py-1.5 text-left text-xs whitespace-nowrap focus-visible:outline-indigo-500 enabled:cursor-pointer disabled:opacity-50 ${danger ? 'text-rose-700 hover:bg-rose-50' : 'text-slate-700 hover:bg-slate-50'}`}
            >
              {itemLabel}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface CatalogRowProps {
  item: AdminModelItem;
  platformDefaults: AdminPlatformDefaultItem[] | null;
  savingDefault: boolean;
  visibilityPending: boolean;
  selected: boolean | undefined;
  selectionDisabled: boolean;
  selectionMode?: 'chat' | 'all';
  onSelect: (checked: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onVisibility: () => void;
  onDefaultChange: (usage: PlatformDefaultUsage, rawModelId: string | null) => Promise<boolean>;
  onOpenRevisions?: () => void;
  onCopyModel?: () => void;
}

export function CatalogRow({
  item,
  platformDefaults,
  savingDefault,
  visibilityPending,
  selected,
  selectionDisabled,
  selectionMode = 'chat',
  onSelect,
  onEdit,
  onDelete,
  onVisibility,
  onDefaultChange,
  onOpenRevisions,
  onCopyModel,
}: CatalogRowProps) {
  const { rawModelId, benchmarkMetadata, policy } = item;
  const description =
    item.description ??
    (typeof benchmarkMetadata?.description === 'string' ? benchmarkMetadata.description : '');
  const vendorText =
    item.vendorLabel ??
    (typeof benchmarkMetadata?.owned_by === 'string' ? benchmarkMetadata.owned_by : '');
  const modelDetails = [
    item.displayLabel,
    item.category ? MODEL_CATEGORY_LABELS[item.category] : '未分类',
    vendorText,
  ]
    .filter(Boolean)
    .join(' · ');
  const { availableUsages, implicitBlockers } = getRowDefaultState(item, platformDefaults);
  const hasRoute = Boolean(
    item.chatRouteMeta || item.imageRouteMeta || item.videoRouteMeta || item.audioRoutes.length,
  );
  const verified =
    item.userVerifiedChatCount +
    item.userVerifiedImageCount +
    item.userVerifiedVideoCount +
    item.audioRoutes.reduce((count, route) => count + route.verifiedUserCount, 0);
  const cell = 'px-3 py-2.5 align-top';
  return (
    <tr className="hover:bg-slate-50">
      {selected !== undefined && (
        <td className="py-3 pl-3 align-top">
          {(selectionMode === 'all' || item.chatRoute) && (
            <input
              type="checkbox"
              aria-label={`选择 ${rawModelId}`}
              checked={selected}
              disabled={selectionDisabled}
              onChange={(event) => onSelect(event.target.checked)}
              className={checkboxClass}
            />
          )}
        </td>
      )}
      <td className={cell}>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onEdit}
            title={`打开 ${rawModelId} 配置抽屉`}
            className="max-w-full min-w-0 truncate text-left font-mono font-semibold text-slate-900 hover:text-indigo-700 hover:underline focus-visible:outline-indigo-500 cursor-pointer"
          >
            {rawModelId}
          </button>
          <PlatformDefaultBadges item={item} platformDefaults={platformDefaults} />
          {(item.sceneBindings ?? []).map((binding) => (
            <span
              key={`${binding.sceneKey}-${binding.priority}`}
              className={`px-1.5 py-0.5 rounded border text-[11px] font-medium ${
                binding.enabled
                  ? 'border-slate-200 bg-slate-100 text-slate-700'
                  : 'border-slate-200 bg-white text-slate-500'
              }`}
            >
              {binding.label} · {binding.role === 'primary' ? '主' : `降#${binding.priority}`}
            </span>
          ))}
          {item.originSource !== 'admin-manual' &&
            item.inBenchmarkCatalog &&
            !item.inLatestProbe && (
              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-medium">
                上游已消失
              </span>
            )}
          {item.originSource === 'admin-manual' && item.inLatestProbe && (
            <span className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-600 text-[11px]">
              已在 OneLink 出现
            </span>
          )}
        </div>
        <p title={modelDetails} className="mt-0.5 truncate text-slate-600">
          {modelDetails}
        </p>
        {description && (
          <p title={description} className="mt-0.5 truncate text-slate-500">
            {description}
          </p>
        )}
      </td>
      <td className={cell + ' space-y-0.5'}>
        <RouteCapabilitySummary item={item} implicitBlockers={implicitBlockers} />
      </td>
      <td className={cell}>
        <button
          type="button"
          aria-label={`切换 ${rawModelId} 可见性`}
          aria-pressed={policy.userVisible}
          disabled={visibilityPending}
          onClick={onVisibility}
          className={`inline-flex cursor-pointer items-center gap-1 rounded px-1 py-1 font-medium whitespace-nowrap hover:bg-slate-200/70 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-50 ${policy.userVisible ? 'text-slate-700' : 'text-slate-500'}`}
        >
          {policy.userVisible ? (
            <Eye aria-hidden="true" className="size-3.5" />
          ) : (
            <EyeOff aria-hidden="true" className="size-3.5" />
          )}
          {policy.userVisible ? '可见' : '已隐藏'}
        </button>
        {(item.userDiscoveredCount > 0 || verified > 0) && (
          <p className="text-[11px] text-slate-500 tabular-nums">
            {item.userDiscoveredCount} 发现 · {verified} 实测
          </p>
        )}
      </td>
      <td className={cell + ' text-right'}>
        <div className="inline-flex gap-1.5">
          <button
            type="button"
            onClick={onEdit}
            className={
              hasRoute
                ? buttonClass
                : buttonLayout +
                  ' border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
            }
          >
            {hasRoute ? '编辑' : '配路由'}
          </button>
          <CatalogMenu
            label={`更多操作 ${rawModelId}`}
            items={[
              ...availableUsages.map(({ usage, label }) => ({
                label: `设为默认 · ${label}`,
                disabled: savingDefault,
                onSelect: () => void onDefaultChange(usage, rawModelId),
              })),
              ...(onCopyModel ? [{ label: '复制新建手动模型', onSelect: onCopyModel }] : []),
              ...(onOpenRevisions ? [{ label: '查看变更历史', onSelect: onOpenRevisions }] : []),
              { label: '删除模型', danger: true, onSelect: onDelete },
            ]}
          />
        </div>
      </td>
    </tr>
  );
}
