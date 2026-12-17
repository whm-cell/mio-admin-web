import { useEffect, useMemo, useState } from 'react';
import { parseRouteJson } from '../api';
import type { AdminModelItem, MediaProtocol, ProviderOperation, RouteTemplateItem } from '../types';
import { isMediaOperation, templatesForModels } from './mediaProtocols';
import { normalizeInputFormats, readChatCapabilities } from './inputMediaFormats';
import { normalizeImageRouteDraft } from './ImageRouteForm';
import type { RouteDraft, RouteFormDrivers } from './routeFormHelpers';
import {
  createScaffoldRoute,
  ensureRouteProvenance,
  validateChatOutputBudget,
} from './routeFormHelpers';

interface EditorState {
  operation: ProviderOperation;
  templateId: string | null;
  mode: 'visual' | 'json';
  route: RouteDraft | null;
  text: string;
}

export function routeForOperation(model: AdminModelItem, operation: ProviderOperation) {
  if (operation === 'chat') return model.chatRoute;
  if (operation === 'image.generate') return model.imageRoute;
  if (operation === 'video.generate') return model.videoRoute;
  return model.audioRoutes.find((item) => item.operation === operation)?.route ?? null;
}

function preferredOperation(model: AdminModelItem): ProviderOperation {
  if (model.category === 'video') return 'video.generate';
  if (model.category === 'voice') return model.audioRoutes[0]?.operation ?? 'audio.tts';
  if (model.category === 'chat' && model.chatRoute) return 'chat';
  if (model.category === 'image' && model.imageRoute) return 'image.generate';
  if (model.videoRoute) return 'video.generate';
  if (model.audioRoutes[0]) return model.audioRoutes[0].operation;
  if (model.imageRoute) return 'image.generate';
  if (model.chatRoute || model.category === 'chat') return 'chat';
  return 'image.generate';
}

function routeFromTemplate(
  template: RouteTemplateItem,
  rawModelId: string,
  draft: RouteDraft | null = null,
): RouteDraft {
  const route: RouteDraft = {
    ...structuredClone(template.routeTemplate),
    rawModelId,
    operation: template.operation,
  };
  if (route.operation !== 'chat') return route;

  const capabilities = readChatCapabilities(route);
  const capacityFields = ['contextWindow', 'maxOutputTokens'];
  const draftCapabilities = draft?.operation === 'chat' ? readChatCapabilities(draft) : {};
  if (!capacityFields.some((field) => Object.hasOwn(draftCapabilities, field))) {
    delete capabilities.maxOutputTokens;
    return route;
  }

  for (const field of capacityFields) {
    if (Object.hasOwn(draftCapabilities, field)) capabilities[field] = draftCapabilities[field];
    else delete capabilities[field];
  }
  route.capabilityMetadata = capabilities;
  return route;
}

function startingEditor(
  model: AdminModelItem,
  operation: ProviderOperation,
  templates: RouteTemplateItem[],
): EditorState {
  const baseline = routeForOperation(model, operation);
  const template = baseline ? undefined : templates.find((item) => item.operation === operation);
  const route = baseline
    ? { ...structuredClone(baseline), rawModelId: model.rawModelId, operation }
    : template
      ? routeFromTemplate(template, model.rawModelId)
      : null;
  return {
    operation,
    templateId: template?.id ?? null,
    mode: route ? 'visual' : 'json',
    route,
    text: route ? JSON.stringify(route, null, 2) : '',
  };
}

export function useRouteEditor(
  model: AdminModelItem,
  templates: RouteTemplateItem[],
  drivers: RouteFormDrivers,
  mediaProtocols?: MediaProtocol[],
) {
  const targetModelId = model.rawModelId;
  const registered = mediaProtocols?.find((p) => p.modelIds.includes(targetModelId));
  const availableTemplates = useMemo(
    () => [
      ...templatesForModels(
        templates.filter((t) => isMediaOperation(t.operation)),
        mediaProtocols,
        [model],
      ),
      ...templates.filter((t) => !isMediaOperation(t.operation)),
    ],
    [model, templates, mediaProtocols],
  );

  const [editor, setEditor] = useState(() =>
    startingEditor(
      model,
      registered?.operation ?? preferredOperation(model),
      model.category === 'music' ? [] : availableTemplates,
    ),
  );
  const {
    operation: activeOperation,
    templateId: selectedTemplateId,
    mode: editorMode,
    text: jsonText,
  } = editor;
  const routeDraft: RouteDraft = editor.route ?? { operation: activeOperation };
  const protocol = registered?.operation === activeOperation ? registered : undefined;
  const [jsonError, setJsonError] = useState<string | null>(null);

  const [publishPreview, setPublishPreview] = useState<RouteDraft | null>(null);
  useEffect(() => setPublishPreview(null), [model]);

  const replaceEditor = (next: EditorState) => {
    setEditor(next);
    setJsonError(null);
    setPublishPreview(null);
  };

  const switchOperation = (operation: ProviderOperation) => {
    if (operation !== activeOperation) {
      replaceEditor(startingEditor(model, operation, availableTemplates));
    }
  };

  const syncDraft = (next: RouteDraft) => {
    replaceEditor({ ...editor, route: next, text: JSON.stringify(next, null, 2) });
  };

  const applyFetchedDraft = (expected: RouteDraft, route: RouteDraft) => {
    setEditor((current) =>
      current.mode === 'visual' && current.route === expected
        ? { ...current, route, text: JSON.stringify(route, null, 2) }
        : current,
    );
    setPublishPreview(null);
  };

  const applyTemplate = (tpl: RouteTemplateItem) => {
    let draft = editor.route;
    const wasEmptyFallbackJson = editorMode === 'json' && editor.route === null && !jsonText.trim();
    if (tpl.operation === 'chat' && editorMode === 'json' && jsonText.trim()) {
      // Applying a template can recover unfinished JSON from the last available draft.
      draft = readEditorJson() ?? draft;
    }
    const route = normalizeInputFormats(routeFromTemplate(tpl, targetModelId, draft));
    replaceEditor({
      ...editor,
      mode: wasEmptyFallbackJson ? 'visual' : editorMode,
      templateId: tpl.id,
      route,
      text: JSON.stringify(route, null, 2),
    });
  };

  const currentBaselineRoute = routeForOperation(
    model,
    publishPreview?.operation ?? activeOperation,
  );
  const matchingTemplates = useMemo(
    () => availableTemplates.filter((template) => template.operation === activeOperation),
    [availableTemplates, activeOperation],
  );

  const protocolTemplate = matchingTemplates.find(
    (tpl) => tpl.templateKey === protocol?.templateKey,
  );
  const dynamicUiHints = useMemo(() => {
    const activeDriver = String(routeDraft.driver ?? '');
    const selectedTpl = matchingTemplates.find((t) => t.id === selectedTemplateId);
    const driverTemplates = selectedTpl
      ? [
          selectedTpl,
          ...matchingTemplates.filter((t) => t.driver === activeDriver && t.id !== selectedTpl.id),
        ]
      : matchingTemplates.filter((t) => t.driver === activeDriver);
    const sizes = new Set<string>();
    const ratios = new Set<string>();
    const formats = new Set<string>();
    for (const t of driverTemplates) {
      for (const s of t.uiHints.recommendedSizes ?? []) sizes.add(s);
      for (const r of t.uiHints.recommendedAspectRatios ?? []) ratios.add(r);
      for (const f of t.uiHints.recommendedOutputFormats ?? []) formats.add(f);
    }
    return { sizes: [...sizes], ratios: [...ratios], formats: [...formats] };
  }, [matchingTemplates, selectedTemplateId, routeDraft.driver]);

  const readEditorJson = () => {
    try {
      return parseRouteJson(jsonText);
    } catch (err) {
      setJsonError(`JSON 解析失败：${err instanceof Error ? err.message : 'JSON 语法错误'}`);
      return null;
    }
  };

  const readRouteForWrite = () => {
    const route = editorMode === 'json' ? readEditorJson() : editor.route;
    if (!route) return null;
    const error = validateChatOutputBudget(route);
    if (error && editorMode === 'json') setJsonError(error);
    if (error) return null;
    setJsonError(null);
    if (editorMode === 'visual' && route.operation === 'image.generate')
      return normalizeImageRouteDraft(route);
    return normalizeInputFormats(route);
  };

  const applyParsedRoute = (route: RouteDraft, mode: EditorState['mode']) => {
    replaceEditor({
      ...editor,
      operation: route.operation,
      templateId: route.operation === activeOperation ? selectedTemplateId : null,
      mode,
      route,
      ...(mode === 'visual' ? { text: JSON.stringify(route, null, 2) } : {}),
    });
  };

  const switchToVisual = () => {
    if (editorMode === 'visual') return;
    if (!jsonText.trim()) {
      const scaffold = createScaffoldRoute(
        activeOperation,
        {
          chat: drivers.chat,
          image: drivers.image,
          video: drivers.video ?? [],
          audio: drivers.audio ?? [],
        },
        targetModelId,
        protocol,
      );
      replaceEditor({
        ...editor,
        mode: 'visual',
        route: scaffold,
        text: JSON.stringify(scaffold, null, 2),
      });
      return;
    }
    const route = readEditorJson();
    if (route) applyParsedRoute(normalizeInputFormats(route), 'visual');
  };

  const preparePublish = () => {
    const raw = readRouteForWrite();
    if (!raw) return;
    let route: RouteDraft = { ...raw, rawModelId: targetModelId };
    if (editorMode === 'json') {
      applyParsedRoute(raw, 'json');
    } else {
      route = ensureRouteProvenance(route);
    }
    setPublishPreview(route);
  };

  return {
    editor,
    protocol,
    protocolTemplate,
    supportsPreview: mediaProtocols !== undefined,
    activeOperation,
    selectedTemplateId,
    matchingTemplates,
    applyTemplate,
    currentBaselineRoute,
    publishPreview,
    setPublishPreview,
    preparePublish,
    readRouteForWrite,
    switchOperation,
    switchToVisual,
    replaceEditor,
    jsonError,
    routeDraft,
    dynamicUiHints,
    syncDraft,
    applyFetchedDraft,
  };
}
