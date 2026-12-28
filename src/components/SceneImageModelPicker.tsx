import { X } from 'lucide-react';
import { useRef, useState } from 'react';
import { adminApi, ApiClientError } from '../api';
import type { AdminDynamicSceneModelState, AdminModelItem } from '../types';
import { catalogErrorMessage, useCatalogDialog } from './CreateModelModal';
import { chatSupportsVision, readChatCapabilities } from './inputMediaFormats';

export type SceneDomain = 'image' | 'video' | 'chat';

export const sceneModelKind = { image: '图片', video: '视频', chat: '视觉理解' } as const;

type SceneModel = Pick<
  AdminModelItem,
  'rawModelId' | 'displayLabel' | 'originSource' | 'vendorLabel'
> & {
  userVisible: boolean;
  image: AdminModelItem['imageRouteMeta'];
  video: AdminModelItem['videoRouteMeta'];
  chat: AdminModelItem['chatRouteMeta'];
  chatSupportsVision: boolean;
  chatMaxOutputTokens: number | null;
  chatSupportsJpeg: boolean;
  upstreamMissing: boolean;
};

export type SceneCatalog = ReadonlyMap<string, SceneModel>;

export function sceneCatalog(items: AdminModelItem[]): SceneCatalog {
  const models = new Map<string, SceneModel>();
  for (const item of items) {
    const { rawModelId, displayLabel, originSource, vendorLabel, imageRouteMeta } = item;
    const capabilities = readChatCapabilities(item.chatRoute ?? {});
    const { maxOutputTokens, allowedInputImageTypes } = capabilities;
    models.set(rawModelId, {
      rawModelId,
      displayLabel,
      originSource,
      vendorLabel,
      userVisible: item.policy.userVisible,
      image: imageRouteMeta,
      video: item.videoRouteMeta,
      chat: item.chatRouteMeta,
      chatSupportsVision: chatSupportsVision(capabilities),
      chatMaxOutputTokens: typeof maxOutputTokens === 'number' ? maxOutputTokens : null,
      chatSupportsJpeg:
        allowedInputImageTypes == null ||
        (Array.isArray(allowedInputImageTypes) && allowedInputImageTypes.includes('image/jpeg')),
      upstreamMissing:
        originSource !== 'admin-manual' && item.inBenchmarkCatalog && !item.inLatestProbe,
    });
  }
  return models;
}

const issueLabels: Record<string, string> = {
  MODEL_NOT_FOUND: '模型已删除',
  MODEL_ROUTE_DISABLED: '路由已停用',
  MODEL_USAGE_UNSUPPORTED: '不支持当前用途',
  ADAPTER_PENDING: '路由未就绪',
  MODEL_CONTEXT_WINDOW_REQUIRED: '缺少上下文窗口配置',
  MODEL_MAX_OUTPUT_TOKENS_REQUIRED: '缺少最大输出配置',
  SCENE_MODEL_UNAVAILABLE: '场景模型不可用，请检查模型路由',
  SCENE_MODEL_CAPABILITY_MISMATCH: '模型路由不支持该场景所需能力',
};

export function sceneErrorMessage(error: unknown, fallback: string) {
  const message = catalogErrorMessage(error, fallback);
  const code = error instanceof ApiClientError ? error.code : message;
  return issueLabels[code] ?? (/^[A-Z][A-Z0-9_]*_[A-Z0-9_]+$/.test(message) ? fallback : message);
}

interface ModelLabelProps {
  domain: SceneDomain;
  id: string;
  model?: SceneModel;
  saved?: Pick<
    AdminDynamicSceneModelState,
    'displayLabel' | 'originSource' | 'userVisible' | 'status' | 'reason'
  >;
}

function modelIssue(
  domain: SceneDomain,
  model: ModelLabelProps['model'],
  saved?: ModelLabelProps['saved'],
) {
  const savedIssue =
    saved?.status === 'unavailable' ? (issueLabels[saved.reason ?? ''] ?? '当前不可用') : undefined;
  if (!model || (domain !== 'chat' && savedIssue)) return savedIssue;
  const route = model[domain];
  if (!route) return domain === 'chat' ? '未配置对话路由' : `未配置${sceneModelKind[domain]}路由`;
  if (route.enabled !== true) return issueLabels.MODEL_ROUTE_DISABLED;
  if (domain === 'video' && model.video?.runtimeAvailable === false)
    return issueLabels.ADAPTER_PENDING;
  if (domain === 'chat') {
    if (!model.chatSupportsVision) return '未启用图片输入能力';
    if ((model.chatMaxOutputTokens ?? 1024) < 512) return '最大输出不足 512 个 Token';
    if (!model.chatSupportsJpeg) return '不支持 JPEG 图片输入';
  }
  return savedIssue;
}

export function SceneModelLabel({ domain, id, model, saved }: ModelLabelProps) {
  const info = model ?? saved;
  const name = info?.displayLabel && info.displayLabel !== id ? `${info.displayLabel} (${id})` : id;
  const meta = info?.originSource
    ? [
        info.originSource === 'admin-manual' ? '手动' : 'OneLink',
        info.userVisible ? '公开' : '隐藏',
        model?.[domain]?.driver,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const issue = modelIssue(domain, model, saved);

  return (
    <span className="min-w-0 flex-1 text-left">
      <span className="block truncate font-medium text-slate-900" title={name}>
        {name}
      </span>
      <span className="flex items-center gap-2 text-[11px] text-slate-500">
        {meta && (
          <span className="truncate" title={meta}>
            {meta}
          </span>
        )}
        {issue && (
          <span title={issue} className="truncate text-rose-700">
            {issue}
          </span>
        )}
        {model?.upstreamMissing && <span className="shrink-0 text-amber-800">上游已消失</span>}
      </span>
    </span>
  );
}

type Target = 'primary' | 'fallback';

export function useSceneModelPicker(domain: SceneDomain, onLoaded: (models: SceneCatalog) => void) {
  const [picker, setPicker] = useState<{ target: Target; loading: boolean; error?: string } | null>(
    null,
  );
  const request = useRef(0);

  function close() {
    request.current++;
    setPicker(null);
  }

  async function open(target: Target) {
    if (picker?.loading) return;
    const current = ++request.current;
    setPicker({ target, loading: true });
    try {
      const { items } = await adminApi.listModels();
      if (current !== request.current) return;
      onLoaded(sceneCatalog(items));
      setPicker({ target, loading: false });
    } catch (error) {
      if (current !== request.current) return;
      setPicker({
        target,
        loading: false,
        error: sceneErrorMessage(error, `加载${sceneModelKind[domain]}模型失败`),
      });
    }
  }

  return { picker, open, close };
}

interface SceneModelPickerProps {
  domain: SceneDomain;
  models: SceneCatalog | null;
  excludedIds?: string[];
  loading: boolean;
  error?: string;
  onRetry: () => void;
  onSelect: (id: string) => void;
  onClose: () => void;
}

export function SceneModelPicker({
  domain,
  models,
  excludedIds,
  loading,
  error,
  onRetry,
  onSelect,
  onClose,
}: SceneModelPickerProps) {
  const [query, setQuery] = useState('');
  const kind = sceneModelKind[domain];
  const titleId = `scene-${domain}-model-title`;
  const dialog = useCatalogDialog(titleId, onClose, false, 'max-w-lg');
  const keyword = query.trim().toLowerCase();
  const matches = Array.from(models?.values() ?? []).filter((item) => {
    if (excludedIds?.includes(item.rawModelId) || modelIssue(domain, item)) return false;
    return [item.displayLabel, item.rawModelId, item.vendorLabel, item[domain]?.driver].some(
      (field) => field?.toLowerCase().includes(keyword),
    );
  });

  return (
    <dialog {...dialog}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id={titleId} className="font-semibold text-sm text-slate-900">
          {excludedIds ? '添加降级模型' : `选择${kind}模型`}
        </h2>
        {loading && (
          <span role="status" className="text-slate-500">
            正在加载{kind}模型…
          </span>
        )}
        <button
          type="button"
          aria-label={`关闭${kind}模型选择器`}
          onClick={onClose}
          className="cursor-pointer rounded-md p-1 text-slate-500 hover:bg-slate-100 focus-visible:outline-indigo-500"
        >
          <X className="size-4" />
        </button>
      </div>
      <label className="block">
        <span className="sr-only">搜索{kind}模型</span>
        <input
          type="text"
          aria-label={`搜索${kind}模型`}
          placeholder={`搜索${kind}模型的名称、ID、厂商或驱动`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
        />
      </label>
      <div className="mt-2 flex h-[min(21rem,48dvh)] flex-col" aria-busy={loading}>
        {error && (
          <div
            role="alert"
            className="flex shrink-0 items-center justify-between gap-2 py-2 text-rose-700"
          >
            <span className="wrap-anywhere">{error}</span>
            <button
              type="button"
              disabled={loading}
              onClick={onRetry}
              className="shrink-0 cursor-pointer rounded px-2 py-1 font-medium hover:bg-rose-50 focus-visible:outline-indigo-500"
            >
              重试
            </button>
          </div>
        )}
        {!loading && !error && matches.length === 0 && (
          <p className="py-6 text-center text-slate-500">
            {keyword ? `没有匹配的${kind}模型` : `暂无可选的${kind}模型`}
          </p>
        )}
        <div className="overflow-y-auto">
          {matches.map((item) => (
            <button
              type="button"
              key={item.rawModelId}
              disabled={loading}
              onClick={() => onSelect(item.rawModelId)}
              className="flex w-full rounded-md px-2.5 py-2 hover:bg-indigo-50 focus-visible:outline-indigo-500 focus-visible:-outline-offset-2 enabled:cursor-pointer disabled:opacity-60"
            >
              <SceneModelLabel domain={domain} id={item.rawModelId} model={item} />
            </button>
          ))}
        </div>
      </div>
    </dialog>
  );
}
