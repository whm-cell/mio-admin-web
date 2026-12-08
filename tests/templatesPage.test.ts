import { HookFrame, button, dialog, element, fire, textContent } from './componentHarness';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TemplatesPage } from '../src/components/TemplatesPage';
import { OPERATION_LABELS } from '../src/components/providerOperations';
import { PROVIDER_OPERATIONS } from '../src/types';
import type { ProviderOperation, RouteTemplateItem, TemplatesListResponse } from '../src/types';

const timestamp = '2026-12-05T05:00:00.000Z';

function databaseTemplate(operation: ProviderOperation): RouteTemplateItem {
  return {
    id: `id-${operation}`,
    templateKey: `template-${operation.replaceAll('.', '-')}`,
    label: `数据库模板 ${operation}`,
    description: '数据库原描述',
    operation,
    vendor: 'fixture-vendor',
    driver: `fixture-driver-${operation}`,
    routeTemplate: {
      operation,
      providerType: 'onelink',
      vendor: 'fixture-vendor',
      driver: `fixture-driver-${operation}`,
      submitPath: `/fixture/${operation}`,
      sourceVersion: 'db-1',
      requestDefaults: { dynamicParameter: false },
    },
    uiHints: {
      recommendedSizes: [],
      recommendedAspectRatios: ['16:9'],
      recommendedQualities: ['high', 'standard'],
      recommendedBackgrounds: ['opaque'],
    },
    updatedBy: 'fixture-admin',
    createdAt: timestamp,
    updatedAt: timestamp,
    sortOrder: 50,
  };
}

async function mountTemplates(items: RouteTemplateItem[]) {
  const reads: TemplatesListResponse = {
    drivers: {
      chat: ['fixture-dynamic-chat'],
      image: ['fixture-dynamic-image'],
      video: ['fixture-dynamic-video'],
      audio: ['fixture-dynamic-audio'],
    },
    categories: ['chat', 'image', 'video', 'voice', 'music'],
    items,
  };
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    if (input !== '/api/v1/admin/templates')
      throw new Error(`Unexpected request: ${String(input)}`);
    const result = init?.method ? { template: { id: 'receipt-1' } } : reads;
    return new Response(JSON.stringify(result));
  });
  vi.stubGlobal('fetch', fetchMock);
  const frame = new HookFrame();
  const view = () => frame.render(TemplatesPage);
  view();
  await vi.waitFor(() => expect(renderToStaticMarkup(view())).toContain(items[0]!.label));
  const modal = () => dialog(view(), 'route-template-title');
  return {
    view,
    modal,
    submit: () =>
      fire(
        element(modal(), (node) => node.type === 'form'),
        'onSubmit',
        {
          preventDefault() {},
        },
      ),
    writes: () =>
      fetchMock.mock.calls
        .filter(([, init]) => init?.method)
        .map(([path, init]) => ({
          path,
          method: init?.method,
          body: JSON.parse(String(init?.body)) as unknown,
        })),
  };
}

describe('route templates page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('renders every operation badge and starts a new template with an empty JSON editor', async () => {
    const ui = await mountTemplates(PROVIDER_OPERATIONS.map(databaseTemplate));
    for (const operation of PROVIDER_OPERATIONS) {
      const badge = element(
        ui.view(),
        (node) => node.type === 'span' && node.props.title === operation,
      );
      expect(textContent(badge.props.children)).toBe(
        `${OPERATION_LABELS[operation]} (${operation})`,
      );
    }
    fire(button(ui.view(), '新建快捷模板'), 'onClick');
    const textarea = () => element(ui.modal(), (node) => node.type === 'textarea');
    expect(textarea().props.value).toBe('');
    expect(renderToStaticMarkup(ui.modal())).not.toContain('fixture-dynamic-image');

    const invalid = '{"operation":"audio.music"}';
    fire(textarea(), 'onChange', { target: { value: invalid } });
    ui.submit();
    expect(textarea().props.value).toBe(invalid);
    expect(renderToStaticMarkup(ui.modal())).toMatch(
      /role="alert"[^>]*>路由 JSON 的 operation 无效/,
    );
    expect(ui.writes()).toEqual([]);
  });

  it.each(['编辑', '复制'] as const)(
    'preserves the declaration and all original hints on %s',
    async (action) => {
      const source = databaseTemplate('image.generate');
      const ui = await mountTemplates([source]);
      if (action === '复制') {
        fire(
          element(
            ui.view(),
            (node) =>
              node.type === 'button' && node.props['aria-label'] === `更多操作 ${source.label}`,
          ),
          'onClick',
        );
      }
      fire(button(ui.view(), action), 'onClick');
      const isEdit = action === '编辑';
      if (isEdit) {
        const description = element(ui.modal(), (node) => node.props.value === source.description);
        fire(description, 'onChange', { target: { value: '只修改描述' } });
      }
      ui.submit();
      await vi.waitFor(() => expect(renderToStaticMarkup(ui.view())).toContain('快捷配置模板「'));
      expect(ui.writes()).toEqual([
        {
          path: '/api/v1/admin/templates',
          method: isEdit ? 'PUT' : 'POST',
          body: {
            ...(isEdit ? { id: source.id } : {}),
            templateKey: isEdit ? source.templateKey : `${source.templateKey}-copy`,
            label: isEdit ? source.label : `${source.label} (副本)`,
            description: isEdit ? '只修改描述' : source.description,
            sortOrder: isEdit ? source.sortOrder : source.sortOrder + 5,
            routeTemplate: source.routeTemplate,
            uiHints: source.uiHints,
          },
        },
      ]);
    },
  );

  it('overlays intentionally edited hints on a non-image template and preserves unshown keys', async () => {
    const source = databaseTemplate('audio.tts');
    const ui = await mountTemplates([source]);
    fire(button(ui.view(), '编辑'), 'onClick');
    const ratios = element(
      ui.modal(),
      (node) => node.type === 'input' && node.props.value === '16:9',
    );
    fire(ratios, 'onChange', { target: { value: '4:3,  21:9' } });
    ui.submit();
    await vi.waitFor(() => expect(renderToStaticMarkup(ui.view())).toContain('已更新快捷配置模板'));
    expect(ui.writes()).toEqual([
      {
        path: '/api/v1/admin/templates',
        method: 'PUT',
        body: {
          id: source.id,
          templateKey: source.templateKey,
          label: source.label,
          description: source.description,
          sortOrder: source.sortOrder,
          routeTemplate: source.routeTemplate,
          uiHints: { ...source.uiHints, recommendedAspectRatios: ['4:3', '21:9'] },
        },
      },
    ]);
  });

  it('filters templates by modality tabs and switches modal between JSON and visual form', async () => {
    const ui = await mountTemplates(PROVIDER_OPERATIONS.map(databaseTemplate));
    fire(button(ui.view(), '视频 (1)'), 'onClick');
    const videoHtml = renderToStaticMarkup(ui.view());
    expect(videoHtml).toContain('数据库模板 video.generate');
    expect(videoHtml).not.toContain('数据库模板 chat');

    fire(button(ui.view(), '语音 (3)'), 'onClick');
    const voiceHtml = renderToStaticMarkup(ui.view());
    expect(voiceHtml).toContain('数据库模板 audio.tts');
    expect(voiceHtml).toContain('数据库模板 audio.clone');
    expect(voiceHtml).not.toContain('数据库模板 video.generate');

    fire(button(ui.view(), '新建快捷模板'), 'onClick');
    fire(button(ui.modal(), '表单'), 'onClick');
    expect(renderToStaticMarkup(ui.modal())).toContain('模板协议操作类型');
  });
});
