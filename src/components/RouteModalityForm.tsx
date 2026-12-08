import type { ProviderOperation } from '../types';
import { AudioRouteForm } from './AudioRouteForm';
import { ChatRouteForm } from './ChatRouteForm';
import type { ChatSpecPull } from './ChatRouteForm';
import { ImageRouteForm } from './ImageRouteForm';
import type { RouteDraft, RouteFormDrivers } from './routeFormHelpers';
import { VideoRouteForm } from './VideoRouteForm';

interface RouteModalityFormProps {
  operation: ProviderOperation;
  routeDraft: RouteDraft;
  drivers: RouteFormDrivers;
  dynamicUiHints: {
    sizes: string[];
    ratios: string[];
    formats: string[];
  };
  onChange: (next: RouteDraft) => void;
  specPull?: ChatSpecPull;
}

export function RouteModalityForm({
  operation,
  routeDraft,
  drivers,
  dynamicUiHints,
  onChange,
  specPull,
}: RouteModalityFormProps) {
  return (
    <div className="space-y-4 text-xs">
      {operation === 'chat' && (
        <ChatRouteForm
          routeDraft={routeDraft}
          drivers={drivers.chat}
          onChange={onChange}
          specPull={specPull}
        />
      )}
      {operation === 'image.generate' && (
        <ImageRouteForm
          routeDraft={routeDraft}
          drivers={drivers.image}
          dynamicUiHints={dynamicUiHints}
          onChange={onChange}
        />
      )}
      {operation === 'video.generate' && (
        <VideoRouteForm routeDraft={routeDraft} drivers={drivers.video ?? []} onChange={onChange} />
      )}
      {(operation === 'audio.voices.list' ||
        operation === 'audio.tts' ||
        operation === 'audio.clone') && (
        <AudioRouteForm
          operation={operation}
          routeDraft={routeDraft}
          drivers={drivers.audio ?? []}
          onChange={onChange}
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-slate-100">
        <div>
          <label className="block font-medium text-slate-700 mb-1">依据类型</label>
          <select
            value={String(routeDraft.sourceKind ?? 'protocol-reference')}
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
            value={String(routeDraft.source ?? '')}
            onChange={(e) => onChange({ ...routeDraft, source: e.target.value })}
            placeholder="如 OneLink 接入文档或实测批次"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">依据版本</label>
          <input
            type="text"
            value={String(routeDraft.sourceVersion ?? '')}
            onChange={(e) => onChange({ ...routeDraft, sourceVersion: e.target.value })}
            placeholder="如 2026-12"
            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 font-mono"
          />
        </div>
      </div>
    </div>
  );
}
