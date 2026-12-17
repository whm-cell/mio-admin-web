import type { MediaProtocol, RouteTemplateItem, TemplatesListResponse } from '../types';
import { VIDEO_MODE_OPTIONS } from './routeFormHelpers';

// A failed catalogue lookup must not be mistaken for an old API without preview support.
export const EMPTY_TEMPLATE_LIBRARY: TemplatesListResponse = {
  items: [],
  drivers: { chat: [], image: [], video: [], audio: [] },
  categories: ['chat', 'image', 'video', 'voice', 'music'],
  mediaProtocols: [],
};

export function mediaModeLabel(mode: string) {
  if (mode === 'generate') return '生图';
  if (mode === 'edit') return '图片编辑';
  if (mode === 'outpaint') return '扩图';
  if (mode === 'avatar') return '数字人';
  return VIDEO_MODE_OPTIONS.find((option) => option.value === mode)?.label ?? mode;
}

export function isMediaOperation(value: unknown) {
  return value === 'video.generate' || value === 'image.generate';
}

export function matchesProtocol(route: Record<string, unknown>, protocol: MediaProtocol) {
  return (
    route.operation === protocol.operation &&
    route.driver === protocol.driver &&
    route.submitPath === protocol.submitPath &&
    (route.queryPathTemplate ?? null) === protocol.queryPathTemplate
  );
}

// Match a declared identity, never a vendor name or a model ID prefix. Keep compatible
// user-created copies, but never suggest another model's dedicated preset.
export function templatesForModels(
  templates: RouteTemplateItem[],
  protocols: MediaProtocol[] | undefined,
  targets: { rawModelId: string }[],
) {
  if (!protocols?.length) return templates;
  const rules = protocols.filter((p) => targets.some((t) => p.modelIds.includes(t.rawModelId)));
  if (!rules.length) {
    return templates.filter(
      (tpl) =>
        !protocols.some(
          (p) => p.templateKey === tpl.templateKey || matchesProtocol(tpl.routeTemplate, p),
        ),
    );
  }
  const shared = rules.find((p) => targets.every((t) => p.modelIds.includes(t.rawModelId)));
  if (!shared) return [];
  const compatible = templates.filter((tpl) => {
    if (!matchesProtocol(tpl.routeTemplate, shared)) return false;
    if (tpl.templateKey === shared.templateKey) return true;
    if (protocols.some((p) => p.templateKey === tpl.templateKey)) return false;
    if (shared.operation === 'image.generate') return true;
    const spec = tpl.routeTemplate.paramSpec as Record<string, unknown> | undefined;
    return (
      Array.isArray(spec?.supportedModes) &&
      spec.supportedModes.length > 0 &&
      spec.supportedModes.every((mode) => shared.supportedModes.includes(mode))
    );
  });
  return compatible.sort(
    (a, b) =>
      Number(b.templateKey === shared.templateKey) - Number(a.templateKey === shared.templateKey),
  );
}

export function templateAllowsAutomaticDuration(template: RouteTemplateItem | undefined) {
  const spec = template?.routeTemplate.paramSpec as Record<string, unknown> | undefined;
  const params = spec?.parameters as Record<string, unknown> | undefined;
  return Array.isArray(params?.durations) && params.durations.includes(-1);
}
