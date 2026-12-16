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

afterEach(() => vi.unstubAllGlobals());

describe('route templates page', () => {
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
      const markup = renderToStaticMarkup(ui.modal());
      expect(markup).toContain('可选尺寸 / 分辨率白名单');
      expect(markup).not.toMatch(/推荐(?:尺寸|比例|输出格式)（逗号分隔）/);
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

describe('image template protocols', () => {
  it.each([
    {
      driver: 'vidu-images',
      vendor: 'vidu',
      submitPath: '/vidu/ent/v2/reference2image',
      queryPathTemplate: '/vidu/ent/v2/tasks/{task_id}/creations',
      maxN: 2,
      allowExplicitN: false,
      allowedSizes: ['1080p', '2K', '4K'],
    },
    {
      driver: 'volcengine-ark-images',
      vendor: 'volcengine',
      submitPath: '/volc/api/v3/images/generations',
      maxN: 15,
      allowExplicitN: true,
      allowedSizes: ['2K', '3K'],
    },
  ])(
    'preserves the declaration on open and applies deterministic protocol rules for $driver',
    async (route) => {
      const source = databaseTemplate('image.generate');
      const { driver, vendor, submitPath, queryPathTemplate, maxN, allowExplicitN, allowedSizes } =
        route;
      const routeTemplate = {
        ...source.routeTemplate,
        driver,
        vendor,
        submitPath,
        queryPathTemplate,
        classification: 'image',
        sourceKind: 'protocol-reference',
        source: 'fixture',
        enabled: true,
        paramSpec: {
          supportedOperations: ['generate'],
          requiresAsync: Boolean(queryPathTemplate),
          maxN,
          allowExplicitN,
          allowedSizes,
          allowedAspectRatios: ['16:9'],
          maxReferenceImages: 1,
          allowGenerateReferences: true,
          allowMaskPng: false,
          allowOutpaintGeometry: false,
          allowCustomDimensions: false,
          allowedQualities: [],
          allowedBackgrounds: [],
          allowedModerations: [],
          allowedOutputFormats: [],
          allowWatermarkOverride: false,
          async: queryPathTemplate
            ? { operations: ['generate'], maxQueries: 120, maxAgeSeconds: 600 }
            : null,
        },
        requestDefaults: {
          defaultSize: '2K',
          sequentialImageGeneration: 'disabled',
          stream: false,
        },
        outputSpec: { fixedOutputFormat: null },
      };
      const ui = await mountTemplates([{ ...source, driver, vendor, routeTemplate }]);
      expect(renderToStaticMarkup(ui.view())).toContain(`≤${maxN} 张`);

      fire(button(ui.view(), '编辑'), 'onClick');
      const readDraft = () => {
        fire(button(ui.modal(), 'JSON'), 'onClick');
        return String(element(ui.modal(), (node) => node.type === 'textarea').props.value);
      };
      expect(readDraft()).toBe(JSON.stringify(routeTemplate, null, 2));
      fire(button(ui.modal(), '表单'), 'onClick');

      if (driver === 'vidu-images') {
        expect(renderToStaticMarkup(ui.modal())).not.toContain('最大输出张数');
      } else {
        const maxNInput = element(
          ui.modal(),
          (node) => node.type === 'input' && node.props['aria-label'] === '最大输出张数',
        );
        expect(maxNInput.props).toMatchObject({ value: maxN, min: 1, max: 16 });
        fire(maxNInput, 'onChange', { target: { value: '2' } });
        fire(button(ui.modal(), '2K'), 'onClick');
        expect(
          element(ui.modal(), (node) => node.props['aria-label'] === '默认尺寸').props.value,
        ).toBe('');
      }

      ui.submit();
      await vi.waitFor(() =>
        expect(renderToStaticMarkup(ui.view())).toContain('已更新快捷配置模板'),
      );
      const payload = ui.writes()[0]!.body as {
        routeTemplate: {
          paramSpec: Record<string, unknown>;
          requestDefaults: Record<string, unknown>;
        };
      };
      if (driver === 'vidu-images') {
        expect(payload.routeTemplate.paramSpec).toMatchObject({
          maxN: 1,
          allowExplicitN: false,
          allowedSizes,
          allowedAspectRatios: ['16:9'],
        });
        expect(payload.routeTemplate.requestDefaults).toEqual({ defaultSize: '2K' });
      } else {
        expect(payload.routeTemplate.paramSpec).toMatchObject({
          allowExplicitN: true,
          maxN: 2,
          allowedSizes: ['3K'],
          allowedAspectRatios: [],
          allowWatermarkOverride: true,
        });
        expect(payload.routeTemplate.requestDefaults).toEqual({ watermark: false });
      }
    },
  );

  it('saves an edited native Kling expand template with its fixed operation and exact paths', async () => {
    const base = databaseTemplate('image.generate');
    const submitPath = '/kling/v1/images/editing/expand';
    const routeTemplate = {
      operation: base.operation,
      providerType: 'onelink',
      classification: 'image',
      vendor: 'kling',
      driver: 'kling-images',
      enabled: true,
      sourceKind: 'protocol-reference',
      source: 'fixture',
      sourceVersion: '2026-12',
      submitPath,
      queryPathTemplate: submitPath + '/{task_id}',
      paramSpec: {
        supportedOperations: ['outpaint'],
        requiresAsync: true,
        maxN: 1,
        allowExplicitN: true,
        allowedSizes: null,
        allowCustomDimensions: false,
        maxReferenceImages: 1,
        allowGenerateReferences: false,
        allowMaskPng: false,
        allowOutpaintGeometry: true,
        allowedQualities: [],
        allowedBackgrounds: [],
        allowedModerations: [],
        allowedOutputFormats: [],
        allowedAspectRatios: [],
        allowWatermarkOverride: false,
        async: { operations: ['outpaint'], maxQueries: 120, maxAgeSeconds: 600 },
      },
      requestDefaults: { referenceFormat: 'image' },
      outputSpec: { fixedOutputFormat: null },
    };
    const source = {
      ...base,
      templateKey: 'kling-expand',
      label: '可灵 Kling 原生扩图异步模板',
      vendor: routeTemplate.vendor,
      driver: routeTemplate.driver,
      routeTemplate,
    };
    const ui = await mountTemplates([source]);
    fire(button(ui.view(), '编辑'), 'onClick');
    const queries = element(ui.modal(), (node) => node.props.id === 'route-image-max-queries');
    expect(queries.props).toMatchObject({ value: 120, min: 1, max: 200 });
    fire(queries, 'onChange', { target: { value: '200' } });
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
          routeTemplate: {
            ...routeTemplate,
            paramSpec: {
              ...routeTemplate.paramSpec,
              allowedInputImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
              async: { operations: ['outpaint'], maxQueries: 200, maxAgeSeconds: 600 },
            },
          },
          uiHints: source.uiHints,
        },
      },
    ]);
  });
});

describe('image resolution matrix', () => {
  it('renders matrix toggle chips with in-session pixel memory, folds raw pixel table, and strips obsolete OpenAI defaults', async () => {
    const matrixTemplate: RouteTemplateItem = {
      ...databaseTemplate('image.generate'),
      id: 'id-openai-matrix',
      templateKey: 'openai-images',
      label: 'OpenAI GPT-Image 2 / 2.5 / 2.6 生图',
      vendor: 'openai',
      driver: 'openai-images',
      routeTemplate: {
        operation: 'image.generate',
        providerType: 'onelink',
        vendor: 'openai',
        driver: 'openai-images',
        submitPath: '/v1/images/generations',
        editPath: '/v1/images/edits',
        sourceVersion: '1',
        paramSpec: {
          supportedOperations: ['generate', 'edit'],
          requiresAsync: false,
          maxN: 10,
          allowExplicitN: true,
          allowedSizes: ['1K', '2K', 'auto'],
          resolutionSizeMap: {
            '1K': { '1:1': '1024x1024', '16:9': '1376x768' },
            '2K': { '1:1': '2048x2048', '16:9': '2752x1536' },
          },
          allowCustomDimensions: true,
          maxReferenceImages: 16,
          allowGenerateReferences: false,
          allowMaskPng: true,
          allowOutpaintGeometry: false,
          allowedQualities: ['auto', 'high'],
          allowedBackgrounds: ['auto', 'transparent'],
          allowedModerations: ['auto'],
          allowedOutputFormats: ['png', 'webp'],
          allowOutputCompression: true,
          allowUserField: true,
          allowedAspectRatios: ['1:1', '16:9'],
          allowWatermarkOverride: false,
          async: null,
        },
        requestDefaults: {
          defaultSize: '2K',
          responseFormat: 'b64_json',
        },
        outputSpec: { fixedOutputFormat: null },
      },
    };
    const ui = await mountTemplates([matrixTemplate]);
    const cardHtml = renderToStaticMarkup(ui.view());
    expect(cardHtml).toContain('矩阵 1K/2K');
    expect(cardHtml).not.toContain('矩阵 1K/2K/auto');
    expect(cardHtml).toContain('2 种比例');
    expect(cardHtml).toContain('≤10 张');
    expect(cardHtml).toContain('≤16 参考图');
    expect(cardHtml).toContain('同步');

    fire(button(ui.view(), '编辑'), 'onClick');
    const modalHtml = renderToStaticMarkup(ui.modal());
    expect(button(ui.modal(), '表单').props['aria-pressed']).toBe(true);
    expect(modalHtml).toContain('分辨率档位 × 画幅比例像素矩阵');
    expect(modalHtml).not.toMatch(/推荐(?:尺寸|比例|输出格式)（逗号分隔）/);
    expect(modalHtml).not.toContain('额外放行 auto 尺寸');
    const pixelDetails = element(
      ui.modal(),
      (node) =>
        node.type === 'details' &&
        textContent(node.props.children).includes('像素明细与自定义档位'),
    );
    expect(pixelDetails.props.open).toBe(false);

    // Quick chip toggle off & back on restores remembered WxH pixels in-session
    fire(
      element(
        ui.modal(),
        (node) => node.type === 'button' && node.props['aria-label'] === '切换档位 2K',
      ),
      'onClick',
    );
    expect(
      element(
        ui.modal(),
        (node) => node.type === 'button' && node.props['aria-label'] === '切换档位 2K',
      ).props['aria-pressed'],
    ).toBe(false);
    fire(
      element(
        ui.modal(),
        (node) => node.type === 'button' && node.props['aria-label'] === '切换档位 2K',
      ),
      'onClick',
    );
    expect(
      element(
        ui.modal(),
        (node) => node.type === 'input' && node.props['aria-label'] === '像素 2K 16:9',
      ).props.value,
    ).toBe('2752x1536');

    ui.submit();
    await vi.waitFor(() => expect(renderToStaticMarkup(ui.view())).toContain('已更新快捷配置模板'));
    expect(ui.writes()[0]!.body).toMatchObject({
      routeTemplate: {
        paramSpec: { allowedSizes: ['1K', '2K'], allowedAspectRatios: ['1:1', '16:9'] },
        requestDefaults: {},
      },
      uiHints: matrixTemplate.uiHints,
    });
    expect(
      (ui.writes()[0]!.body as { routeTemplate: { requestDefaults: Record<string, unknown> } })
        .routeTemplate.requestDefaults.responseFormat,
    ).toBeUndefined();

    fire(button(ui.view(), '编辑'), 'onClick');
    // Removing the defaultSize tier ('2K') must auto-sync allowedSizes and clear stale defaultSize
    fire(
      element(
        ui.modal(),
        (node) => node.type === 'button' && node.props['aria-label'] === '移除档位 2K',
      ),
      'onClick',
    );
    // Add a new tier '4K' and fill 16:9 pixel (auto-opens pixel details)
    fire(
      element(
        ui.modal(),
        (node) => node.type === 'input' && node.props['aria-label'] === '新增分辨率档位',
      ),
      'onChange',
      { target: { value: '4K' } },
    );
    fire(button(ui.modal(), '档位'), 'onClick');
    expect(
      element(
        ui.modal(),
        (node) =>
          node.type === 'details' &&
          textContent(node.props.children).includes('像素明细与自定义档位'),
      ).props.open,
    ).toBe(true);
    fire(
      element(
        ui.modal(),
        (node) => node.type === 'input' && node.props['aria-label'] === '像素 4K 16:9',
      ),
      'onChange',
      { target: { value: '5504x3072' } },
    );
    ui.submit();
    await vi.waitFor(() => expect(ui.writes()).toHaveLength(2));
    const saved = ui.writes()[1]!.body as {
      routeTemplate: {
        paramSpec: Record<string, unknown>;
        requestDefaults: Record<string, unknown>;
      };
    };
    expect(saved.routeTemplate.paramSpec.resolutionSizeMap).toEqual({
      '1K': { '1:1': '1024x1024', '16:9': '1376x768' },
      '4K': { '16:9': '5504x3072' },
    });
    expect(saved.routeTemplate.paramSpec.allowedSizes).toEqual(['1K', '4K']);
    expect(saved.routeTemplate.paramSpec.allowedAspectRatios).toEqual(['1:1', '16:9']);
    expect(saved.routeTemplate.requestDefaults.defaultSize).toBeUndefined();
  });
});

describe('template input formats', () => {
  it.each(PROVIDER_OPERATIONS)(
    'saves a %s scaffold without a live-route pull action',
    async (operation) => {
      const ui = await mountTemplates([databaseTemplate('chat')]);
      fire(button(ui.view(), '新建快捷模板'), 'onClick');
      fire(button(ui.modal(), '表单'), 'onClick');
      const change = (label: string, value: string) =>
        fire(
          element(ui.modal(), (node) => node.props['aria-label'] === label),
          'onChange',
          { target: { value } },
        );
      change('模板协议操作类型', operation);
      let expected: Record<string, unknown> = {};
      if (operation === 'chat') {
        const vision = element(
          ui.modal(),
          (node) => node.type === 'label' && textContent(node).includes('支持视觉图片输入'),
        );
        fire(
          element(vision, (node) => node.type === 'input'),
          'onChange',
          { target: { checked: true } },
        );
        fire(button(ui.modal(), 'PNG'), 'onClick');
        expected = { capabilityMetadata: { allowedInputImageTypes: ['image/jpeg', 'image/webp'] } };
      } else if (operation === 'image.generate') {
        change('最大参考图张数', '1');
        fire(button(ui.modal(), 'WebP'), 'onClick');
        expected = { paramSpec: { allowedInputImageTypes: ['image/jpeg', 'image/png'] } };
      } else if (operation === 'video.generate') {
        change('参考视频上限', '1');
        fire(button(ui.modal(), 'WebM'), 'onClick');
        expected = {
          paramSpec: {
            parameters: {
              maxInputs: 1,
              allowedInputMedia: {
                image: [],
                video: ['video/mp4', 'video/quicktime', 'video/webm'],
                audio: [],
              },
            },
          },
        };
      } else if (operation === 'audio.clone') {
        fire(button(ui.modal(), 'MP3'), 'onClick');
        expected = { paramSpec: { allowedSampleTypes: ['audio/wav', 'audio/mp4'] } };
      } else {
        expect(textContent(ui.modal())).not.toContain('允许输入文件格式');
      }
      expect(textContent(ui.modal())).not.toContain('拉取官方格式');
      ui.submit();
      await vi.waitFor(() => expect(textContent(ui.view())).toContain('已新建快捷配置模板'));
      expect(ui.writes()).toHaveLength(1);
      expect(ui.writes()[0]).toMatchObject({
        method: 'POST',
        body: { routeTemplate: { operation, ...expected } },
      });
      if (operation === 'audio.tts' || operation === 'audio.voices.list') {
        expect(ui.writes()[0].body).not.toHaveProperty(
          'routeTemplate.paramSpec.allowedSampleTypes',
        );
      }
    },
  );
});
