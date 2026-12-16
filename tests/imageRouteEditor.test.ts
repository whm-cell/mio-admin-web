import { HookFrame, button, element, fire, textContent } from './componentHarness';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RouteEditorDrawer } from '../src/components/RouteEditorDrawer';
import type { Category } from '../src/types';
import {
  rawModelId,
  declaration,
  model,
  drawer,
  selectOperation,
  jsonField,
  numberInput,
} from './routeEditorFixtures';

afterEach(() => vi.unstubAllGlobals());

describe('image polling and outpaint', () => {
  it.each([false, true])(
    'publishes the image polling boundaries with default polling count 120 (has async spec: %s)',
    async (hasAsyncSpec) => {
      const imageRoute = declaration('image.generate');
      const paramSpec = {
        ...imageRoute.paramSpec,
        maxReferenceImages: 0,
        supportedOperations: ['generate'],
        allowGenerateReferences: false,
        allowMaskPng: false,
        allowOutpaintGeometry: false,
      };
      const ui = drawer({
        ...model,
        imageRoute: {
          ...imageRoute,
          paramSpec: {
            ...paramSpec,
            ...(hasAsyncSpec && { requiresAsync: true, async: {} }),
          },
        },
      });
      if (!hasAsyncSpec) {
        const label = element(
          ui.view(),
          (node) => node.type === 'label' && textContent(node.props.children).includes('异步模式'),
        );
        fire(
          element(label, (node) => node.type === 'input'),
          'onChange',
          {
            target: { checked: true },
          },
        );
      }
      const queries = () => numberInput(ui.view(), '最大轮询次数');
      const age = () => numberInput(ui.view(), '最长异步等待秒数');
      expect(queries().props).toMatchObject({ min: 1, max: 200, value: 120 });
      expect(age().props).toMatchObject({ min: 1, max: 86400, value: 600 });
      fire(age(), 'onChange', { target: { value: '1' } });
      expect(queries().props.value).toBe(120);
      fire(queries(), 'onChange', { target: { value: '200' } });
      for (const value of ['201', '0', '1.5', '']) {
        fire(queries(), 'onChange', { target: { value } });
      }
      for (const value of ['86401', '0', '1.5', '']) {
        fire(age(), 'onChange', { target: { value } });
      }
      expect(queries().props.value).toBe(200);
      expect(age().props.value).toBe(1);
      fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
      fire(button(ui.view(), '确认发布并写入版本历史'), 'onClick');
      await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledTimes(1));
      expect(ui.requests()).toEqual([
        {
          path: '/api/v1/admin/routes',
          method: 'POST',
          body: {
            route: {
              ...imageRoute,
              requestDefaults: {},
              paramSpec: {
                ...paramSpec,
                requiresAsync: true,
                async: {
                  operations: ['generate'],
                  maxQueries: 200,
                  maxAgeSeconds: 1,
                },
              },
            },
          },
        },
      ]);
    },
  );

  it('publishes a native Kling expand route and restores generation settings on endpoint change', async () => {
    const standard = '/kling/v1/images/generations';
    const omni = '/kling/v1/images/omni-image';
    const expand = '/kling/v1/images/editing/expand';
    const limits = { maxQueries: 47, maxAgeSeconds: 760 };
    const imageRoute = {
      ...declaration('image.generate'),
      operation: 'image.generate' as const,
      providerType: 'onelink',
      classification: 'image',
      driver: 'kling-images',
      vendor: 'kling',
      submitPath: omni,
      queryPathTemplate: omni + '/{task_id}',
      paramSpec: {
        supportedOperations: ['generate'],
        requiresAsync: true,
        maxN: 2,
        allowExplicitN: true,
        allowedSizes: ['1K'],
        allowedAspectRatios: ['1:1'],
        allowCustomDimensions: false,
        maxReferenceImages: 4,
        allowGenerateReferences: true,
        allowedInputImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
        allowMaskPng: false,
        allowOutpaintGeometry: false,
        allowedQualities: [],
        allowedBackgrounds: [],
        allowedModerations: [],
        allowedOutputFormats: [],
        allowWatermarkOverride: false,
        async: { operations: ['generate'], ...limits },
      },
      requestDefaults: { defaultSize: '1K', referenceFormat: 'image_list' },
      outputSpec: { fixedOutputFormat: null },
    };
    const ui = drawer({ ...model, imageRoute }, []);
    selectOperation(ui.view(), 'image.generate');
    const control = (label: string) =>
      element(ui.view(), (node) => node.props['aria-label'] === label);
    const choose = (value: string) =>
      fire(control('可灵接口端点'), 'onChange', { target: { value } });
    const draft = () => {
      fire(button(ui.view(), 'JSON'), 'onClick');
      const value: unknown = JSON.parse(String(jsonField(ui.view()).props.value));
      fire(button(ui.view(), '表单'), 'onClick');
      return value;
    };
    const expandOption = element(
      ui.view(),
      (node) => node.type === 'option' && node.props.value === expand,
    );
    expect(textContent(expandOption.props.children)).toBe(
      '原生扩图 (/kling/v1/images/editing/expand)',
    );
    choose(expand);
    expect(control('最大参考图张数').props).toMatchObject({
      value: 1,
      min: 1,
      max: 1,
      readOnly: true,
    });
    const expanded = {
      ...imageRoute,
      submitPath: expand,
      queryPathTemplate: expand + '/{task_id}',
      paramSpec: {
        ...imageRoute.paramSpec,
        supportedOperations: ['outpaint'],
        maxReferenceImages: 1,
        allowGenerateReferences: false,
        allowOutpaintGeometry: true,
        async: { operations: ['outpaint'], ...limits },
      },
      requestDefaults: { defaultSize: '1K', referenceFormat: 'image' },
    };
    expect(draft()).toEqual(expanded);

    choose(standard);
    expect(control('最大参考图张数').props).toMatchObject({ min: 0, max: 1, readOnly: false });
    expect(draft()).toMatchObject({
      submitPath: standard,
      queryPathTemplate: standard + '/{task_id}',
      paramSpec: {
        supportedOperations: ['generate'],
        allowGenerateReferences: true,
        allowOutpaintGeometry: false,
        async: { operations: ['generate'], ...limits },
      },
      requestDefaults: { referenceFormat: 'image' },
    });
    fire(control('最大参考图张数'), 'onChange', { target: { value: '0' } });
    choose(expand);
    expect(draft()).toEqual(expanded);

    choose(omni);
    expect(control('最大参考图张数').props).toMatchObject({ min: 0, max: 16, readOnly: false });
    fire(control('最大参考图张数'), 'onChange', { target: { value: '4' } });
    expect(draft()).toEqual(imageRoute);
    choose(expand);

    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    fire(button(ui.view(), '确认发布并写入版本历史'), 'onClick');
    await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledOnce());
    expect(ui.requests()).toEqual([
      { path: '/api/v1/admin/routes', method: 'POST', body: { route: expanded } },
    ]);
  });
});

function mountOpenAiImageRoute() {
  const openaiRoute = {
    rawModelId,
    operation: 'image.generate' as const,
    driver: 'openai-images',
    vendor: 'openai',
    enabled: true,
    submitPath: '/v1/images/generations',
    editPath: '/v1/images/edits',
    queryPathTemplate: '/v1/images/jobs/{task_id}',
    sourceKind: 'protocol-reference',
    source: 'fixture-doc',
    sourceVersion: '1',
    paramSpec: {
      supportedOperations: ['generate', 'edit', 'outpaint'],
      requiresAsync: true,
      maxN: 1,
      allowExplicitN: false,
      allowedSizes: ['1K'],
      resolutionSizeMap: { '1K': { '1:1': '1024x1024' } },
      allowCustomDimensions: false,
      maxReferenceImages: 4,
      allowGenerateReferences: false,
      allowMaskPng: true,
      allowOutpaintGeometry: true,
      allowedQualities: ['auto'],
      allowedBackgrounds: ['auto'],
      allowedModerations: ['auto'],
      allowedOutputFormats: ['png'],
      allowOutputCompression: false,
      allowUserField: false,
      allowedAspectRatios: ['1:1'],
      allowWatermarkOverride: false,
      async: {
        operations: ['generate', 'edit', 'outpaint'],
        maxQueries: 30,
        maxAgeSeconds: 600,
      },
    },
    requestDefaults: {
      defaultSize: '1K',
      responseFormat: 'url',
      sequentialImageGeneration: 'disabled',
      stream: false,
    },
    outputSpec: { fixedOutputFormat: null },
  };
  const frame = new HookFrame();
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const onTemplateSaved = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const props = {
    model: { ...model, imageRoute: openaiRoute },
    templates: [],
    drivers: {
      chat: ['openai-compatible'],
      image: ['openai-images', 'volcengine-ark-images', 'kling-images', 'vidu-images'],
      video: ['kling-videos'],
      audio: ['minimax-audio'],
    },
    categories: ['chat', 'image', 'video', 'voice', 'music'] satisfies Category[],
    catalogRefreshAlert: null,
    onClose,
    onSaved,
    onTemplateSaved,
  };
  const view = () => frame.render(() => RouteEditorDrawer(props));
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      new Response(JSON.stringify({ total: 1, inserted: 0, updated: 1, unchanged: 0 })),
    );
  vi.stubGlobal('fetch', fetchMock);

  return { view, fetchMock, onSaved };
}

describe('image driver changes', () => {
  it.each([
    { referenceCount: 0, edit: true },
    { referenceCount: 16, edit: true },
    { referenceCount: 4, edit: false },
  ])(
    'converges OpenAI image protocol deterministically and removes driver-specific options ($referenceCount refs, edited: $edit)',
    async ({ referenceCount, edit }) => {
      const { view, fetchMock, onSaved } = mountOpenAiImageRoute();
      const markup = renderToStaticMarkup(view());
      expect(markup).not.toMatch(
        /原厂标识|OpenAI 默认返回格式|火山方舟 Ark 协议参数|可灵 Kling 协议参数|支持操作|允许调用方指定输出张数|允许文生图带参考图|允许自定义像素尺寸|允许用户水印偏好覆盖|允许画质|允许背景|允许审核级别|可选输出格式|allowMaskPng|允许输出压缩率|允许透传 user 标识/,
      );
      expect(markup).toContain('高级协议与路径设置');
      if (edit) {
        const maxNInput = () =>
          element(
            view(),
            (node) => node.type === 'input' && node.props['aria-label'] === '最大输出张数',
          );
        expect(maxNInput().props).toMatchObject({ value: 1, min: 1, max: 16 });
        for (const value of ['', '0', '1.5', '17']) {
          fire(maxNInput(), 'onChange', { target: { value } });
          expect(maxNInput().props.value).toBe(1);
        }
        fire(maxNInput(), 'onChange', { target: { value: '16' } });
        expect(maxNInput().props.value).toBe(16);
        fire(maxNInput(), 'onChange', { target: { value: '2' } });
        fire(
          element(
            view(),
            (node) => node.type === 'input' && node.props['aria-label'] === '最大参考图张数',
          ),
          'onChange',
          { target: { value: String(referenceCount) } },
        );
        if (referenceCount > 0) {
          fire(
            element(
              view(),
              (node) => node.type === 'input' && node.props['aria-label'] === '编辑路径',
            ),
            'onChange',
            { target: { value: '/v1/images/edits-v2' } },
          );
        }
      }

      fire(button(view(), '预览差异并发布路由'), 'onClick');
      fire(button(view(), '确认发布并写入版本历史'), 'onClick');
      await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      const published = (
        JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)) as {
          route: Record<string, unknown>;
        }
      ).route;
      expect(published.queryPathTemplate).toBeUndefined();
      expect(published.editPath).toBe(
        edit ? (referenceCount > 0 ? '/v1/images/edits-v2' : undefined) : '/v1/images/edits',
      );
      expect(published.requestDefaults).toEqual({ defaultSize: '1K' });
      const operations = (edit ? referenceCount : 4) > 0 ? ['generate', 'edit'] : ['generate'];
      expect(published.paramSpec).toMatchObject({
        supportedOperations: operations,
        allowedInputImageTypes: operations.includes('edit')
          ? ['image/jpeg', 'image/png', 'image/webp']
          : [],
        requiresAsync: false,
        async: null,
        maxN: edit ? 2 : 1,
        maxReferenceImages: edit ? referenceCount : 4,
        allowGenerateReferences: false,
        allowMaskPng: (edit ? referenceCount : 4) > 0,
        allowOutpaintGeometry: false,
      });

      // Switch to volcengine-ark-images: auto vendor/path/watermark, no DriverSpecificOptions, direct mode hides & clears aspect ratios
      const driverSelect = () =>
        element(
          view(),
          (node) => node.type === 'select' && node.props['aria-label'] === '协议驱动',
        );
      fire(driverSelect(), 'onChange', { target: { value: 'volcengine-ark-images' } });
      const arkHtml = renderToStaticMarkup(view());
      expect(arkHtml).not.toContain('火山方舟 Ark 协议参数');
      expect(arkHtml).toContain('分辨率档位 × 画幅比例像素矩阵');
      fire(button(view(), '直传尺寸与比例'), 'onClick');
      const arkDirectHtml = renderToStaticMarkup(view());
      expect(arkDirectHtml).not.toContain('可选画幅比例');
      expect(arkDirectHtml).toContain('不支持独立画幅比例');
      fire(button(view(), 'JSON'), 'onClick');
      const arkJson = JSON.parse(String(jsonField(view()).props.value)) as Record<string, unknown>;
      expect(arkJson).toMatchObject({
        vendor: 'volcengine',
        submitPath: '/volc/api/v3/images/generations',
        requestDefaults: { defaultSize: '1K', watermark: false },
        paramSpec: {
          requiresAsync: false,
          async: null,
          allowedAspectRatios: [],
          allowWatermarkOverride: true,
        },
      });
      expect(arkJson.editPath).toBeUndefined();
      fire(button(view(), '表单'), 'onClick');

      // Switch to kling-images: closed endpoint selector derives queryPathTemplate & referenceFormat, clamps standard refs to 1
      fire(driverSelect(), 'onChange', { target: { value: 'kling-images' } });
      const klingHtml = renderToStaticMarkup(view());
      expect(klingHtml).not.toContain('可灵 Kling 协议参数');
      expect(klingHtml).not.toContain('分辨率档位 × 画幅比例像素矩阵');
      fire(
        element(
          view(),
          (node) => node.type === 'input' && node.props['aria-label'] === '最大参考图张数',
        ),
        'onChange',
        { target: { value: '4' } },
      );
      fire(button(view(), 'JSON'), 'onClick');
      expect(JSON.parse(String(jsonField(view()).props.value))).toMatchObject({
        vendor: 'kling',
        submitPath: '/kling/v1/images/generations',
        queryPathTemplate: '/kling/v1/images/generations/{task_id}',
        paramSpec: { requiresAsync: true, maxReferenceImages: 1 },
        requestDefaults: { referenceFormat: 'image' },
      });
      fire(button(view(), '表单'), 'onClick');
      fire(
        element(
          view(),
          (node) => node.type === 'select' && node.props['aria-label'] === '可灵接口端点',
        ),
        'onChange',
        { target: { value: '/kling/v1/images/omni-image' } },
      );
      fire(
        element(
          view(),
          (node) => node.type === 'input' && node.props['aria-label'] === '最大参考图张数',
        ),
        'onChange',
        { target: { value: '4' } },
      );
      fire(button(view(), 'JSON'), 'onClick');
      expect(JSON.parse(String(jsonField(view()).props.value))).toMatchObject({
        submitPath: '/kling/v1/images/omni-image',
        queryPathTemplate: '/kling/v1/images/omni-image/{task_id}',
        paramSpec: { maxReferenceImages: 4 },
        requestDefaults: { referenceFormat: 'image_list' },
      });

      // Unknown custom Kling path does not guess referenceFormat
      fire(button(view(), '表单'), 'onClick');
      fire(
        element(
          view(),
          (node) => node.type === 'input' && node.props['aria-label'] === '最大参考图张数',
        ),
        'onChange',
        { target: { value: '0' } },
      );
      fire(
        element(view(), (node) => node.type === 'input' && node.props['aria-label'] === '提交路径'),
        'onChange',
        { target: { value: '/kling/v2/custom-images' } },
      );
      fire(
        element(
          view(),
          (node) => node.type === 'input' && node.props['aria-label'] === '最大参考图张数',
        ),
        'onChange',
        { target: { value: '2' } },
      );
      fire(button(view(), 'JSON'), 'onClick');
      const customKling = JSON.parse(String(jsonField(view()).props.value)) as {
        requestDefaults: Record<string, unknown>;
      };
      expect(customKling.requestDefaults.referenceFormat).toBeUndefined();

      // Switch to vidu-images: hides maxN input and locks maxN=1, allowExplicitN=false
      fire(button(view(), '表单'), 'onClick');
      fire(driverSelect(), 'onChange', { target: { value: 'vidu-images' } });
      expect(renderToStaticMarkup(view())).not.toContain('最大输出张数');
      fire(button(view(), 'JSON'), 'onClick');
      expect(JSON.parse(String(jsonField(view()).props.value))).toMatchObject({
        vendor: 'vidu',
        submitPath: '/vidu/ent/v2/reference2image',
        queryPathTemplate: '/vidu/ent/v2/tasks/{task_id}/creations',
        paramSpec: { requiresAsync: true, maxN: 1, allowExplicitN: false },
      });
    },
  );
});
