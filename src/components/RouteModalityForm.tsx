import type { MediaProtocol, ProviderOperation, RouteTemplateItem } from '../types';
import { AudioRouteForm } from './AudioRouteForm';
import { ChatRouteForm } from './ChatRouteForm';
import type { RouteDraftPull } from './RouteDraftPullAction';
import { ImageRouteForm } from './ImageRouteForm';
import type { RouteDraft, RouteFormDrivers } from './routeFormHelpers';
import { defaultRouteSourceVersion } from './routeFormHelpers';
import { VideoRouteForm } from './VideoRouteForm';

interface RouteModalityFormProps {
  operation: ProviderOperation;
  routeDraft: RouteDraft;
  drivers: RouteFormDrivers;
  protocol?: MediaProtocol;
  protocolTemplate?: RouteTemplateItem;
  dynamicUiHints: {
    sizes: string[];
    ratios: string[];
    formats: string[];
  };
  onChange: (next: RouteDraft) => void;
  specPull?: RouteDraftPull;
  formatPull?: RouteDraftPull;
}

export function RouteModalityForm({
  operation,
  routeDraft,
  drivers,
  protocol,
  protocolTemplate,
  dynamicUiHints,
  onChange,
  specPull,
  formatPull,
}: RouteModalityFormProps) {
  const sourceKind =
    routeDraft.sourceKind === 'runtime-observation' ? 'runtime-observation' : 'protocol-reference';
  const sourceText = String(routeDraft.source ?? '').trim() || 'admin-console';
  const sourceVersionText =
    String(routeDraft.sourceVersion ?? '').trim() || defaultRouteSourceVersion();
  const sourceSummary = `${sourceKind === 'runtime-observation' ? '实测观察' : '协议文档'} · ${sourceText} · ${sourceVersionText}`;

  return (
    <div className="space-y-4 text-xs">
      {operation === 'chat' && (
        <ChatRouteForm
          formatPull={formatPull}
          routeDraft={routeDraft}
          drivers={drivers.chat}
          onChange={onChange}
          specPull={specPull}
        />
      )}
      {operation === 'image.generate' && (
        <ImageRouteForm
          formatPull={formatPull}
          routeDraft={routeDraft}
          drivers={protocol ? [protocol.driver] : drivers.image}
          protocol={protocol}
          protocolTemplate={protocolTemplate}
          dynamicUiHints={dynamicUiHints}
          onChange={onChange}
        />
      )}
      {operation === 'video.generate' && (
        <VideoRouteForm
          formatPull={formatPull}
          routeDraft={routeDraft}
          drivers={protocol ? [protocol.driver] : (drivers.video ?? [])}
          protocol={protocol}
          protocolTemplate={protocolTemplate}
          onChange={onChange}
        />
      )}
      {(operation === 'audio.voices.list' ||
        operation === 'audio.tts' ||
        operation === 'audio.clone') && (
        <AudioRouteForm
          operation={operation}
          formatPull={formatPull}
          routeDraft={routeDraft}
          drivers={drivers.audio ?? []}
          onChange={onChange}
        />
      )}

      <details className="rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2">
        <summary className="cursor-pointer select-none flex items-center justify-between gap-2 text-xs text-slate-600">
          <span className="font-medium text-slate-700">依据与来源设置</span>
          <span className="font-mono text-[11px] text-slate-400 truncate">{sourceSummary}</span>
        </summary>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3">
          <div>
            <label className="block font-medium text-slate-700 mb-1">依据类型</label>
            <select
              aria-label="依据类型"
              value={sourceKind}
              onChange={(e) => onChange({ ...routeDraft, sourceKind: e.target.value })}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
            >
              <option value="protocol-reference">协议文档</option>
              <option value="runtime-observation">实测观察</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">依据来源说明</label>
            <input
              type="text"
              aria-label="依据来源说明"
              value={String(routeDraft.source ?? '')}
              onChange={(e) => onChange({ ...routeDraft, source: e.target.value })}
              placeholder="默认 admin-console"
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">依据版本</label>
            <input
              type="text"
              aria-label="依据版本"
              value={String(routeDraft.sourceVersion ?? '')}
              onChange={(e) => onChange({ ...routeDraft, sourceVersion: e.target.value })}
              placeholder={`默认 ${defaultRouteSourceVersion()}`}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
            />
          </div>
        </div>
      </details>
    </div>
  );
}
