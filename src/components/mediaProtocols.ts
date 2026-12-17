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

// A shared endpoint does not imply shared limits. Only the server-bound key
// identifies a model's template and its recommended values.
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
  const otherOperations = templates.filter((tpl) => !isMediaOperation(tpl.operation));
  if (!shared) return otherOperations;
  const exact = templates.find(
    (tpl) => tpl.templateKey === shared.templateKey && matchesProtocol(tpl.routeTemplate, shared),
  );
  return exact ? [exact, ...otherOperations] : otherOperations;
}

export function templateAllowsAutomaticDuration(template: RouteTemplateItem | undefined) {
  const spec = template?.routeTemplate.paramSpec as Record<string, unknown> | undefined;
  const params = spec?.parameters as Record<string, unknown> | undefined;
  return Array.isArray(params?.durations) && params.durations.includes(-1);
}
