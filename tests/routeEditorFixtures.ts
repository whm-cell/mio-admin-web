import { HookFrame, allElements, element, fire, textContent } from './componentHarness';
import type { ReactNode } from 'react';
import { expect, vi } from 'vitest';
import { RouteEditorDrawer } from '../src/components/RouteEditorDrawer';
import { PROVIDER_OPERATIONS } from '../src/types';
import type { AdminModelItem, Category, ProviderOperation, RouteTemplateItem } from '../src/types';
import type { MediaProtocol } from '../src/types';
export const rawModelId = 'fixture/multiple-routes';
export const timestamp = '2026-12-05T05:00:00.000Z';

export function declaration(operation: ProviderOperation) {
  return {
    rawModelId,
    operation,
    driver: `fixture-driver-${operation}`,
    vendor: 'fixture-vendor',
    enabled: true,
    submitPath: `/fixture/${operation}`,
    sourceKind: 'protocol-reference',
    source: 'fixture-doc',
    sourceVersion: 'stored-2',
    ...(operation === 'image.generate'
      ? {
          paramSpec: {
            allowedSizes: ['1024x1024'],
            allowedAspectRatios: ['1:1'],
            allowedOutputFormats: ['png'],
            allowedInputImageTypes: [],
          },
        }
      : {}),
    ...(operation === 'audio.clone'
      ? { paramSpec: { allowedSampleTypes: ['audio/mpeg', 'audio/wav', 'audio/mp4'] } }
      : {}),
  };
}

export function template(operation: ProviderOperation): RouteTemplateItem {
  const stored = declaration(operation);
  const routeTemplate: Record<string, unknown> = { ...stored, sourceVersion: 'template-3' };
  delete routeTemplate.rawModelId;
  return {
    id: `fixture-${operation}`,
    templateKey: `template-${operation}`,
    operation,
    label: `数据库模板：${operation}`,
    description: '',
    vendor: stored.vendor,
    driver: stored.driver,
    routeTemplate,
    uiHints: {},
    sortOrder: 100,
    updatedBy: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function chatTemplate(capabilityMetadata: Record<string, unknown>): RouteTemplateItem {
  const base = template('chat');
  const driver = 'fixture-template-chat';
  return {
    ...base,
    driver,
    routeTemplate: {
      ...base.routeTemplate,
      driver,
      submitPath: '/fixture/template-chat',
      capabilityMetadata,
    },
  };
}

export const model: AdminModelItem = {
  rawModelId,
  displayLabel: '多操作型号',
  vendorLabel: 'fixture-vendor',
  category: 'image',
  description: null,
  originSource: 'route-import',
  inBenchmarkCatalog: false,
  inLatestProbe: false,
  benchmarkMetadata: null,
  benchmarkLastSeenAt: null,
  userDiscoveredCount: 5,
  userVerifiedChatCount: 1,
  userVerifiedImageCount: 2,
  userVerifiedVideoCount: 3,
  policy: {
    userVisible: true,
    displayLabel: null,
    callNotes: null,
    updatedBy: null,
    updatedAt: null,
  },
  chatRoute: declaration('chat'),
  imageRoute: declaration('image.generate'),
  videoRoute: declaration('video.generate'),
  audioRoutes: (['audio.voices.list', 'audio.tts', 'audio.clone'] as const).map(
    (operation, index) => ({
      operation,
      route: declaration(operation),
      enabled: true,
      declarationVersion: 2,
      verifiedUserCount: index + 4,
      updatedAt: timestamp,
    }),
  ),
  chatRouteMeta: null,
  imageRouteMeta: null,
  videoRouteMeta: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};

export const unroutedModel = {
  ...model,
  chatRoute: null,
  imageRoute: null,
  videoRoute: null,
  audioRoutes: [],
};

export function drawer(
  currentModel: AdminModelItem = model,
  templates = PROVIDER_OPERATIONS.map(template),
  autofillResponse?: () => Promise<Response>,
  mediaProtocols?: MediaProtocol[],
) {
  const frame = new HookFrame();
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const onTemplateSaved = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const props = {
    model: currentModel,
    templates,
    mediaProtocols,
    drivers: {
      chat: [declaration('chat').driver],
      image: [declaration('image.generate').driver],
      video: [declaration('video.generate').driver],
      audio: [
        declaration('audio.voices.list').driver,
        declaration('audio.tts').driver,
        declaration('audio.clone').driver,
      ],
    },
    categories: ['chat', 'image', 'video', 'voice', 'music'] satisfies Category[],
    catalogRefreshAlert: null,
    onClose,
    onSaved,
    onTemplateSaved,
  };
  const view = () => frame.render(() => RouteEditorDrawer(props));
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const endpoint = `${init?.method} ${String(input)}`;
    switch (endpoint) {
      case 'POST /api/v1/admin/models/autofill':
        if (autofillResponse) return autofillResponse();
        throw new Error('Unexpected autofill request');
      case 'POST /api/v1/admin/routes':
        return new Response(JSON.stringify({ total: 1, inserted: 0, updated: 1, unchanged: 0 }));
      case 'DELETE /api/v1/admin/routes':
        return new Response(JSON.stringify({ deleted: { id: 'fixture-deletion' } }));
      case 'POST /api/v1/admin/templates':
        return new Response(JSON.stringify({ template: { id: 'fixture-template' } }));
      default:
        throw new Error(`Unexpected endpoint: ${endpoint}`);
    }
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    view,
    fetchMock,
    onClose,
    onSaved,
    onTemplateSaved,
    requests: () =>
      fetchMock.mock.calls.map(([path, init]) => ({
        path,
        method: init?.method,
        body: JSON.parse(String(init?.body)) as unknown,
      })),
  };
}

export function operationSelect(tree: ReactNode) {
  return element(
    tree,
    (node) => node.type === 'select' && node.props['aria-label'] === '切换路由操作',
  );
}

export function selectOperation(tree: ReactNode, operation: ProviderOperation) {
  fire(operationSelect(tree), 'onChange', { target: { value: operation } });
}

export function templateButton(tree: ReactNode, tpl: RouteTemplateItem) {
  return element(
    tree,
    (node) => node.type === 'button' && textContent(node.props.children).includes(tpl.label),
  );
}

export function jsonField(tree: ReactNode) {
  return element(
    tree,
    (node) => node.type === 'textarea' && node.props['aria-label'] === '路由 JSON',
  );
}

export function numberInput(tree: ReactNode, name: string) {
  const label = element(
    tree,
    (node) => node.type === 'label' && textContent(node.props.children).trim() === name,
  );
  expect(typeof label.props.htmlFor).toBe('string');
  return element(
    tree,
    (node) =>
      node.type === 'input' &&
      node.props.type === 'number' &&
      node.props.id === label.props.htmlFor,
  );
}

export function entersVisualMode(tree: ReactNode) {
  return allElements(tree).some(
    (node) => node.type === 'button' && textContent(node.props.children).trim() === '表单',
  );
}

export function snapshots(tree: ReactNode) {
  return allElements(tree)
    .filter((node) => node.type === 'pre')
    .map((node) => textContent(node.props.children));
}

export function chatModel(capabilityMetadata: Record<string, unknown>): AdminModelItem {
  return { ...model, category: 'chat', chatRoute: { ...declaration('chat'), capabilityMetadata } };
}
