import { useEffect, useState } from 'react';
import { adminApi } from '../api';
import type { AdminModelItem, MediaProtocol, MediaRoutePreview, ProviderOperation } from '../types';
import { isMediaOperation, matchesProtocol, mediaModeLabel } from './mediaProtocols';
import type { RouteDraft } from './routeFormHelpers';

export function ProtocolPaths({ protocol }: { protocol: MediaRoutePreview }) {
  return (
    <div className="space-y-1 text-xs leading-relaxed break-words">
      <p className="font-mono text-[11px] break-all">POST {protocol.submitPath}</p>
      {protocol.queryPathTemplate && (
        <p className="font-mono text-[11px] break-all">GET {protocol.queryPathTemplate}</p>
      )}
      {protocol.supportedModes.length > 0 && (
        <p>支持模式 · {protocol.supportedModes.map(mediaModeLabel).join('、')}</p>
      )}
      {protocol.requiredInputs.length > 0 && <p>输入要求 · {protocol.requiredInputs.join('，')}</p>}
    </div>
  );
}

export function MediaRouteStatus({
  model,
  operation,
  protocol,
  draft,
  missingTemplate,
}: {
  model: AdminModelItem;
  operation: ProviderOperation;
  protocol?: MediaProtocol;
  draft: RouteDraft;
  missingTemplate: boolean;
}) {
  if (!isMediaOperation(operation)) return null;
  const image = operation === 'image.generate';
  const meta = image ? model.imageRouteMeta : model.videoRouteMeta;
  const baseline = image ? model.imageRoute : model.videoRoute;
  const verified = image ? model.userVerifiedImageCount : model.userVerifiedVideoCount;
  const spec = draft.paramSpec as Record<string, unknown> | undefined;
  const modes = Array.isArray(spec?.supportedModes) ? spec.supportedModes : [];
  const inconsistent =
    protocol &&
    draft.driver &&
    (!matchesProtocol(draft, protocol) ||
      (!image && (!modes.length || modes.some((m) => !protocol.supportedModes.includes(m)))));
  return (
    <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-slate-800">当前配置</strong>
        {baseline ? (
          <>
            <span>
              {(meta?.enabled ?? baseline.enabled) === false ? '路由已停用' : '路由已启用'}
            </span>
            {meta?.runtimeAvailable !== undefined && (
              <span className={meta.runtimeAvailable ? 'text-emerald-700' : 'text-amber-800'}>
                {meta.runtimeAvailable ? '驱动可执行' : '驱动未就绪'}
              </span>
            )}
          </>
        ) : (
          <span>已录入，待配置</span>
        )}
        <span>已验证用户 {verified} 人</span>
        {verified === 0 && <span className="text-amber-800">暂无有效实测记录</span>}
      </div>
      {protocol && (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-indigo-700">匹配协议</span>
          <span className="font-mono break-all">{protocol.driver}</span>
          <span>{protocol.requiredInputs.join('，')}</span>
        </div>
      )}
      {missingTemplate && (
        <p className="text-amber-800">缺少对应快捷模板，请核对模板标识或手动填写路由。</p>
      )}
      {!!inconsistent && (
        <p role="alert" className="text-amber-800">
          当前草稿与型号要求不符，请核对驱动、路径和模式
          {!missingTemplate && '，或重新套用左侧匹配模板'}。
        </p>
      )}
    </div>
  );
}

type PreviewResult =
  { route: RouteDraft; data: MediaRoutePreview } | { route: RouteDraft; error: string };

export function useMediaPreview(draft: RouteDraft | null, supported: boolean) {
  const route = supported && isMediaOperation(draft?.operation) ? draft : null;
  const [result, setResult] = useState<PreviewResult | null>(null);
  useEffect(() => {
    if (!route) return;
    const controller = new AbortController();
    void adminApi.previewRoute(route, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ route, data });
      },
      (err) => {
        if (!controller.signal.aborted)
          setResult({ route, error: err instanceof Error ? err.message : '请检查网络并重试' });
      },
    );
    return () => controller.abort();
  }, [route]);
  // Publishing is only unlocked by the response for this exact, immutable preview.
  if (!route) return { blocked: false, feedback: null };
  if (result?.route !== route)
    return {
      blocked: true,
      feedback: (
        <p role="status" className="text-xs text-indigo-700">
          正在预检协议，未调用生成接口…
        </p>
      ),
    };
  if ('error' in result)
    return {
      blocked: true,
      feedback: (
        <p role="alert" className="text-xs text-rose-700">
          预检未通过。{result.error}
        </p>
      ),
    };
  const { data } = result;
  return {
    blocked: false,
    feedback: (
      <div
        role="status"
        className="space-y-1 rounded-lg border border-indigo-100 bg-white px-3 py-2 text-xs text-slate-700"
      >
        <div className="flex flex-wrap gap-x-2">
          <strong className="text-emerald-700">协议预检通过</strong>
          <span>{data.driver}</span>
          <span>仅校验配置，未调用生成接口，无扣费</span>
        </div>
        {!data.runtimeAvailable && <p className="text-amber-800">驱动未就绪，保存后仍无法生成。</p>}
        <ProtocolPaths protocol={data} />
      </div>
    ),
  };
}
