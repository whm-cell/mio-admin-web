import { allElements, button, element, fire, textContent } from './componentHarness';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelAutofillItem } from '../src/modelAutofillTypes';
import { PROVIDER_OPERATIONS } from '../src/types';
import {
  rawModelId,
  declaration,
  template,
  model,
  unroutedModel,
  drawer,
  operationSelect,
  selectOperation,
  templateButton,
  jsonField,
  entersVisualMode,
  numberInput,
  snapshots,
  timestamp,
} from './routeEditorFixtures';

afterEach(() => vi.unstubAllGlobals());

describe('model route drawer', () => {
  it.each(PROVIDER_OPERATIONS)(
    'diffs and deletes only the selected %s declaration',
    async (operation) => {
      const ui = drawer();
      const confirm = vi.fn(() => true);
      vi.stubGlobal('window', { confirm });
      selectOperation(ui.view(), operation);
      expect(operationSelect(ui.view()).props.value).toBe(operation);
      const html = renderToStaticMarkup(ui.view());
      for (const other of PROVIDER_OPERATIONS) {
        expect(html.includes(template(other).label)).toBe(other === operation);
      }
      expect(entersVisualMode(ui.view())).toBe(true);
      fire(button(ui.view(), 'JSON'), 'onClick');
      expect(JSON.parse(String(jsonField(ui.view()).props.value))).toEqual(declaration(operation));

      fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
      expect(snapshots(ui.view()).map((json) => JSON.parse(json) as unknown)).toEqual([
        declaration(operation),
        declaration(operation),
      ]);
      fire(button(ui.view(), '返回继续编辑'), 'onClick');
      fire(button(ui.view(), '删除当前路由'), 'onClick');

      await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledTimes(1));
      expect(ui.onClose).toHaveBeenCalledTimes(1);
      expect(confirm).toHaveBeenCalledWith(
        expect.stringContaining(`${rawModelId} 的 ${operation}`),
      );
      expect(confirm).not.toHaveBeenCalledWith(expect.stringContaining('ADAPTER_PENDING'));
      expect(ui.requests()).toEqual([
        {
          path: '/api/v1/admin/routes',
          method: 'DELETE',
          body: { rawModelId, operation, summary: `后台手动删除 ${operation} 路由` },
        },
      ]);
    },
  );

  it('chooses video and configured voice operations and keeps left sidebar focused on templates and upstream description', () => {
    const video = drawer({ ...model, category: 'video' });
    expect(operationSelect(video.view()).props.value).toBe('video.generate');
    const videoHtml = renderToStaticMarkup(video.view());
    expect(videoHtml).not.toContain('人发现');
    expect(videoHtml).not.toContain('route-import');
    expect(videoHtml).not.toContain('上游原始描述');

    const withDesc = drawer({
      ...model,
      category: 'video',
      benchmarkMetadata: { description: '官方文生视频模型说明' },
    });
    expect(renderToStaticMarkup(withDesc.view())).toContain('上游原始描述');
    expect(renderToStaticMarkup(withDesc.view())).toContain('官方文生视频模型说明');

    const voice = drawer({ ...model, category: 'voice', audioRoutes: model.audioRoutes.slice(-1) });
    expect(operationSelect(voice.view()).props.value).toBe('audio.clone');
    fire(button(voice.view(), 'JSON'), 'onClick');
    expect(JSON.parse(String(jsonField(voice.view()).props.value))).toEqual(
      declaration('audio.clone'),
    );
  });

  it('starts unconfigured voice with the matching database template, or leaves the JSON blank', () => {
    const voice = { ...unroutedModel, category: 'voice' } as const;
    const matching = drawer(voice, [template('image.generate'), template('audio.tts')]);
    expect(operationSelect(matching.view()).props.value).toBe('audio.tts');
    fire(button(matching.view(), 'JSON'), 'onClick');
    expect(JSON.parse(String(jsonField(matching.view()).props.value))).toEqual({
      ...template('audio.tts').routeTemplate,
      rawModelId,
    });
    fire(button(matching.view(), '预览差异并发布路由'), 'onClick');
    expect(snapshots(matching.view())[0]).toBe('（当前未配置此操作的路由）');

    const unmatched = drawer(voice, [template('image.generate')]);
    expect(jsonField(unmatched.view()).props.value).toBe('');
    const music = drawer({ ...unroutedModel, category: 'music' });
    expect(jsonField(music.view()).props.value).toBe('');
  });

  it.each(['{', '[]', 'null', '"chat"', '42', '{}', '{"operation":"audio.music"}'])(
    'keeps invalid %s in the JSON editor and blocks preview and the visual form',
    (text) => {
      const ui = drawer();
      fire(button(ui.view(), 'JSON'), 'onClick');
      fire(jsonField(ui.view()), 'onChange', { target: { value: text } });
      fire(button(ui.view(), '表单'), 'onClick');
      expect(jsonField(ui.view()).props.value).toBe(text);
      expect(renderToStaticMarkup(ui.view())).toMatch(/role="alert"[^>]*>JSON 解析失败/);
      fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
      expect(snapshots(ui.view())).toEqual([]);
      expect(ui.requests()).toEqual([]);
    },
  );

  it('switches a hand-edited video declaration from JSON into the video visual form', () => {
    const ui = drawer();
    fire(button(ui.view(), 'JSON'), 'onClick');
    const text = `  ${JSON.stringify(declaration('video.generate'), null, 4)}\n`;
    fire(jsonField(ui.view()), 'onChange', { target: { value: text } });
    fire(button(ui.view(), 'JSON'), 'onClick');
    fire(button(ui.view(), '表单'), 'onClick');
    expect(operationSelect(ui.view()).props.value).toBe('video.generate');
    expect(entersVisualMode(ui.view())).toBe(true);
    expect(renderToStaticMarkup(ui.view())).toContain('支持视频模式');
  });

  it('previews the operation in the raw JSON and publishes only a freshly confirmed snapshot', async () => {
    const ui = drawer();
    fire(button(ui.view(), 'JSON'), 'onClick');
    const videoDraft = {
      ...declaration('video.generate'),
      rawModelId: 'fixture/other-id',
      sourceVersion: 'edited-3',
    };
    const rawVideo = `  ${JSON.stringify(videoDraft, null, 4)}\n`;
    fire(jsonField(ui.view()), 'onChange', { target: { value: rawVideo } });
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(operationSelect(ui.view()).props.value).toBe('video.generate');
    expect(jsonField(ui.view()).props.value).toBe(rawVideo);
    expect(snapshots(ui.view()).map((json) => JSON.parse(json) as unknown)).toEqual([
      declaration('video.generate'),
      { ...videoDraft, rawModelId },
    ]);

    const voiceDraft = {
      ...declaration('audio.tts'),
      rawModelId: 'fixture/other-id',
      sourceVersion: 'edited-4',
    };
    fire(jsonField(ui.view()), 'onChange', { target: { value: JSON.stringify(voiceDraft) } });
    expect(snapshots(ui.view())).toEqual([]);
    expect(ui.requests()).toEqual([]);
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(operationSelect(ui.view()).props.value).toBe('audio.tts');
    expect(snapshots(ui.view()).map((json) => JSON.parse(json) as unknown)).toEqual([
      declaration('audio.tts'),
      { ...voiceDraft, rawModelId },
    ]);
    fire(button(ui.view(), '确认发布并写入版本历史'), 'onClick');
    await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledTimes(1));
    expect(ui.requests()).toEqual([
      {
        path: '/api/v1/admin/routes',
        method: 'POST',
        body: { route: { ...voiceDraft, rawModelId } },
      },
    ]);
  });

  it('requires another preview after editing the form or applying a template', () => {
    const ui = drawer();
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    const path = element(
      ui.view(),
      (node) => node.type === 'input' && node.props.value === model.imageRoute?.submitPath,
    );
    fire(path, 'onChange', { target: { value: '/fixture/changed' } });
    expect(snapshots(ui.view())).toEqual([]);
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    const imageTemplate = template('image.generate');
    fire(templateButton(ui.view(), imageTemplate), 'onClick');
    expect(snapshots(ui.view())).toEqual([]);
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    const previewHtml = renderToStaticMarkup(ui.view());
    expect(previewHtml).toContain('查看前后 JSON 差异');
    expect(previewHtml).not.toMatch(/<details[^>]*open[^>]*>[^]*查看前后 JSON 差异/);
    expect(snapshots(ui.view()).map((json) => JSON.parse(json) as unknown)).toEqual([
      declaration('image.generate'),
      {
        ...imageTemplate.routeTemplate,
        rawModelId,
        requestDefaults: {},
        paramSpec: {
          ...(imageTemplate.routeTemplate.paramSpec as Record<string, unknown>),
          supportedOperations: ['generate'],
          allowGenerateReferences: false,
          allowMaskPng: false,
          allowOutpaintGeometry: false,
          async: null,
        },
      },
    ]);
    expect(ui.requests()).toEqual([]);
  });
});

describe('template and provenance', () => {
  it.each(['image.generate', 'audio.clone'] as const)(
    'saves the edited %s as a template and sends image hints only for image routes',
    async (operation) => {
      const ui = drawer();
      fire(button(ui.view(), 'JSON'), 'onClick');
      const snapshot = {
        ...declaration(operation),
        ...(operation === 'image.generate'
          ? {
              paramSpec: {
                allowedSizes: ['2048x2048'],
                allowedAspectRatios: ['3:2'],
                allowedOutputFormats: ['webp'],
                allowedInputImageTypes: [],
              },
            }
          : {}),
      };
      fire(jsonField(ui.view()), 'onChange', { target: { value: JSON.stringify(snapshot) } });
      fire(button(ui.view(), '另存为快捷模板'), 'onClick');
      const saveModalHtml = renderToStaticMarkup(ui.view());
      expect(saveModalHtml).not.toContain('templateKey');
      expect(saveModalHtml).not.toContain('确认存入模板表');
      for (const [label, value] of [
        ['模板标识', 'fixture-template'],
        ['模板名称', '测试模板'],
      ]) {
        fire(
          element(ui.view(), (node) => node.type === 'input' && node.props['aria-label'] === label),
          'onChange',
          { target: { value } },
        );
      }
      fire(button(ui.view(), '保存模板'), 'onClick');
      await vi.waitFor(() => expect(ui.onTemplateSaved).toHaveBeenCalledTimes(1));
      const routeTemplate: Record<string, unknown> = { ...snapshot };
      delete routeTemplate.rawModelId;
      expect(ui.requests()).toEqual([
        {
          path: '/api/v1/admin/templates',
          method: 'POST',
          body: {
            templateKey: 'fixture-template',
            label: '测试模板',
            description: `从模型 ${rawModelId} 提取的协议模板`,
            routeTemplate,
            ...(operation === 'image.generate'
              ? {
                  uiHints: {
                    recommendedSizes: ['2048x2048'],
                    recommendedAspectRatios: ['3:2'],
                    recommendedOutputFormats: ['webp'],
                  },
                }
              : {}),
          },
        },
      ]);
    },
  );

  it('offers one-click visual form entry and auto-switches to visual mode when applying a template from empty JSON', () => {
    const voice = { ...unroutedModel, category: 'voice' } as const;
    const unmatched = drawer(voice, [template('image.generate')]);
    expect(renderToStaticMarkup(unmatched.view())).toContain('进入可视化表单配置');
    fire(button(unmatched.view(), '进入可视化表单配置'), 'onClick');
    expect(button(unmatched.view(), '表单').props['aria-pressed']).toBe(true);

    // Starting empty on music and clicking a matching template auto-switches to visual mode
    const music = drawer({ ...unroutedModel, category: 'music' }, [template('image.generate')]);
    expect(button(music.view(), 'JSON').props['aria-pressed']).toBe(true);
    fire(templateButton(music.view(), template('image.generate')), 'onClick');
    expect(button(music.view(), '表单').props['aria-pressed']).toBe(true);
    expect(renderToStaticMarkup(music.view())).toContain('协议驱动');
  });

  it('auto-fills missing provenance defaults in visual mode while keeping source inputs collapsed', async () => {
    const bareChat = {
      rawModelId,
      operation: 'chat' as const,
      driver: 'openai-compatible',
      vendor: 'openai',
      enabled: true,
      submitPath: '/v1/chat/completions',
      source: '',
      sourceVersion: '',
    };
    const ui = drawer({ ...model, category: 'chat', chatRoute: bareChat });
    const html = renderToStaticMarkup(ui.view());
    expect(html).toContain('依据与来源设置');
    expect(html).toContain('admin-console');
    const sourceDetails = element(
      ui.view(),
      (node) =>
        node.type === 'details' && textContent(node.props.children).includes('依据与来源设置'),
    );
    expect(sourceDetails.props.open).toBeUndefined();

    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    fire(button(ui.view(), '确认发布并写入版本历史'), 'onClick');
    await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledTimes(1));
    expect(ui.requests()[0]!.body).toMatchObject({
      route: {
        sourceKind: 'protocol-reference',
        source: 'admin-console',
        sourceVersion: expect.stringMatching(/^\d{4}-\d{2}$/),
      },
    });
  });
});

describe('route input formats', () => {
  const image = ['image/jpeg', 'image/png', 'image/webp'];

  function scaffold(operation: (typeof PROVIDER_OPERATIONS)[number]) {
    const ui = drawer(unroutedModel, []);
    selectOperation(ui.view(), operation);
    fire(button(ui.view(), '表单'), 'onClick');
    const read = () => {
      fire(button(ui.view(), 'JSON'), 'onClick');
      const draft: unknown = JSON.parse(String(jsonField(ui.view()).props.value));
      fire(button(ui.view(), '表单'), 'onClick');
      return draft;
    };
    const limit = (label: string, value: string) =>
      fire(
        element(ui.view(), (node) => node.props['aria-label'] === label),
        'onChange',
        { target: { value } },
      );
    return { ...ui, read, limit };
  }

  it('enables a nonempty visual subset, clears it on disable and never fetches for a scaffold', () => {
    const ui = scaffold('chat');
    const vision = (checked: boolean) => {
      const label = element(
        ui.view(),
        (node) => node.type === 'label' && textContent(node).includes('支持视觉图片输入'),
      );
      fire(
        element(label, (node) => node.type === 'input'),
        'onChange',
        { target: { checked } },
      );
    };
    expect(textContent(ui.view())).not.toContain('允许输入文件格式');
    vision(true);
    expect(ui.read()).toMatchObject({ capabilityMetadata: { allowedInputImageTypes: image } });
    expect(textContent(ui.view())).not.toContain('拉取官方格式');
    expect(textContent(ui.view())).not.toContain('GIF');
    fire(button(ui.view(), 'WebP'), 'onClick');
    fire(button(ui.view(), 'PNG'), 'onClick');
    expect(button(ui.view(), 'JPG').props).toMatchObject({
      'aria-pressed': true,
      'aria-disabled': true,
    });
    fire(button(ui.view(), 'JPG'), 'onClick');
    expect(ui.read()).toMatchObject({
      capabilityMetadata: { allowedInputImageTypes: ['image/jpeg'] },
    });
    vision(false);
    expect(textContent(ui.view())).not.toContain('允许输入文件格式');
    expect(ui.read()).not.toHaveProperty('capabilityMetadata.allowedInputImageTypes');
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(JSON.parse(snapshots(ui.view())[1])).not.toHaveProperty(
      'capabilityMetadata.allowedInputImageTypes',
    );
  });

  it('adds and clears image formats with reference support', () => {
    const ui = scaffold('image.generate');
    expect(ui.read()).toHaveProperty('paramSpec.allowedInputImageTypes', []);
    expect(textContent(ui.view())).not.toContain('允许输入文件格式');
    ui.limit('最大参考图张数', '2');
    expect(ui.read()).toHaveProperty('paramSpec.allowedInputImageTypes', image);
    fire(button(ui.view(), 'JPG'), 'onClick');
    expect(ui.read()).toHaveProperty('paramSpec.allowedInputImageTypes', image.slice(1));
    ui.limit('最大参考图张数', '0');
    expect(ui.read()).toHaveProperty('paramSpec.allowedInputImageTypes', []);
    expect(textContent(ui.view())).not.toContain('允许输入文件格式');
  });

  it('shows exactly the enabled video inputs and restores only the base types after zero', () => {
    const ui = scaffold('video.generate');
    const key = 'paramSpec.parameters.allowedInputMedia';
    const empty = { image: [], video: [], audio: [] };
    expect(ui.read()).toHaveProperty(key, empty);
    expect(textContent(ui.view())).not.toContain('允许输入文件格式');
    const limits = ['参考图上限', '参考视频上限', '参考音频上限'];
    for (const label of limits) ui.limit(label, '1');
    expect(ui.read()).toHaveProperty('paramSpec.parameters.maxInputs', 1);
    ui.limit('媒体总输入上限 (0..16)', '4');
    ui.limit('参考图上限', '3');
    const defaults = {
      image,
      video: ['video/mp4', 'video/quicktime'],
      audio: ['audio/mpeg', 'audio/wav'],
    };
    expect(ui.read()).toHaveProperty(key, defaults);
    const labels = [
      'JPG',
      'PNG',
      'WebP',
      'GIF',
      'TIFF',
      'BMP',
      'HEIC',
      'HEIF',
      'MP4',
      'MOV',
      'WebM',
      'MKV',
      'AVI',
      'MP3',
      'WAV',
      'M4A',
      'FLAC',
      'AAC',
      'OGG',
    ];
    for (const label of labels)
      expect(button(ui.view(), label).props['aria-pressed']).toBeTypeOf('boolean');
    for (const label of ['GIF', 'MKV', 'OGG']) fire(button(ui.view(), label), 'onClick');
    expect(ui.read()).toHaveProperty(key, {
      image: [...image, 'image/gif'],
      video: [...defaults.video, 'video/x-matroska'],
      audio: [...defaults.audio, 'audio/ogg'],
    });
    expect(ui.read()).toHaveProperty('paramSpec.parameters.maxInputs', 4);
    ui.limit(limits[1], '0');
    expect(textContent(ui.view())).not.toContain('MKV');
    expect(ui.read()).toHaveProperty(key + '.video', []);
    expect(button(ui.view(), 'OGG').props['aria-pressed']).toBe(true);
    for (const label of limits) ui.limit(label, '0');
    expect(textContent(ui.view())).not.toContain('允许输入文件格式');
    expect(ui.read()).toHaveProperty(key, empty);
    for (const label of limits) ui.limit(label, '2');
    expect(ui.read()).toHaveProperty(key, defaults);
  });

  it.each(['audio.clone', 'audio.tts', 'audio.voices.list'] as const)(
    'scopes sample types to clone for %s',
    (operation) => {
      const ui = scaffold(operation);
      if (operation === 'audio.clone') {
        expect(ui.read()).toHaveProperty('paramSpec.allowedSampleTypes', [
          'audio/mpeg',
          'audio/wav',
          'audio/mp4',
        ]);
        fire(button(ui.view(), 'M4A'), 'onClick');
        expect(ui.read()).toHaveProperty('paramSpec.allowedSampleTypes', [
          'audio/mpeg',
          'audio/wav',
        ]);
        expect(textContent(ui.view())).not.toContain('OGG');
      } else {
        expect(textContent(ui.view())).not.toContain('音频样本');
        expect(ui.read()).not.toHaveProperty('paramSpec.allowedSampleTypes');
      }
    },
  );
});

describe('single-route autofill', () => {
  const target = { rawModelId, operation: 'chat' as const };
  const chatRoute = {
    ...declaration('chat'),
    capabilityMetadata: {
      inputModalities: ['text', 'image'],
      allowedInputImageTypes: ['image/jpeg', 'image/webp'],
      contextWindow: 8000,
    },
  };
  const success: ModelAutofillItem = {
    ...target,
    status: 'ok',
    fields: {
      contextWindow: 32_000,
      maxOutputTokens: 8_000,
      inputModalities: ['text', 'image'],
      inputFormats: { image: ['image/png'], video: [], audio: [] },
    },
    onelink: { status: 'ok' },
    officialDocs: {
      status: 'ok',
      sourceUrl: 'https://example.org/docs',
      sourceVersion: 'sha256-fixture',
    },
    warnings: ['UPSTREAM_FORMATS_FILTERED'],
    ignoredFormats: ['image/gif', 'image/avif'],
  };
  const respond = (item: ModelAutofillItem) =>
    Response.json({ fetchedAt: timestamp, items: [item] });
  const mount = () => drawer({ ...model, category: 'chat', chatRoute });
  function checkbox(ui: ReturnType<typeof drawer>, label: string) {
    return element(
      ui.view(),
      (node) => node.props.type === 'checkbox' && node.props['aria-label'] === label,
    );
  }

  it('fills OneLink limits and document formats in one request and requires manual publish', async () => {
    const ui = mount();
    ui.fetchMock.mockResolvedValueOnce(respond(success));
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    expect(button(ui.view(), '一键回填官方配置').props.disabled).toBe(true);
    await vi.waitFor(() => expect(textContent(ui.view())).toContain('已忽略 GIF/AVIF'));
    expect(renderToStaticMarkup(ui.view())).not.toMatch(
      /image\/(gif|avif|png)|UPSTREAM_FORMATS_FILTERED|sha256-fixture|example.org\/docs/,
    );
    expect(button(ui.view(), 'PNG').props['aria-pressed']).toBe(false);
    expect(button(ui.view(), 'JPG').props['aria-pressed']).toBe(true);
    expect(numberInput(ui.view(), '上下文窗口（可选）').props.value).toBe(8_000);
    expect(textContent(ui.view())).toContain('预写入预览 · 已选 3 / 3 项变更（尚未写入草稿）');
    const table = element(ui.view(), (node) => node.type === 'table');
    expect(
      allElements(table)
        .filter((node) => node.type === 'tr')
        .map(textContent),
    ).toEqual([
      '字段当前草稿预写入来源',
      '上下文窗口8,00032,000OneLink',
      '最大输出 Token未设置8,000OneLink',
      '输入图片JPG / WebPPNG官方文档',
    ]);
    fire(button(ui.view(), '确认写入草稿（3 项）'), 'onClick');
    expect(textContent(ui.view())).toContain('已写入 3 项变更，请核对后发布');
    expect(textContent(ui.view())).not.toContain('预写入预览');
    expect(button(ui.view(), 'PNG').props['aria-pressed']).toBe(true);
    expect(button(ui.view(), 'JPG').props['aria-pressed']).toBe(false);
    expect(numberInput(ui.view(), '上下文窗口（可选）').props.value).toBe(32_000);
    expect(numberInput(ui.view(), '最大输出 Token').props.value).toBe('8000');
    const source = element(
      ui.view(),
      (node) => node.type === 'details' && textContent(node).includes('依据与来源设置'),
    );
    // Provenance stays the operator's declaration; autofill never rewrites it.
    expect(element(source, (node) => node.props['aria-label'] === '依据来源说明').props.value).toBe(
      chatRoute.source,
    );
    expect(element(source, (node) => node.props['aria-label'] === '依据版本').props.value).toBe(
      chatRoute.sourceVersion,
    );
    const { vendor, driver, submitPath } = chatRoute;
    expect(ui.requests()).toEqual([
      {
        path: '/api/v1/admin/models/autofill',
        method: 'POST',
        body: {
          targets: [{ ...target, draft: { vendor, driver, submitPath, acceptsReferences: true } }],
        },
      },
    ]);
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(ui.requests()).toHaveLength(1);
    fire(button(ui.view(), '确认发布并写入版本历史'), 'onClick');
    await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledOnce());
    expect(ui.requests()[1].body).toEqual({
      route: {
        ...chatRoute,
        capabilityMetadata: {
          ...chatRoute.capabilityMetadata,
          contextWindow: 32_000,
          maxOutputTokens: 8_000,
          allowedInputImageTypes: ['image/png'],
        },
      },
    });
  });

  it('clears, selects all and writes a subset, offering the skipped changes again on the next pull', async () => {
    const ui = mount();
    ui.fetchMock.mockResolvedValueOnce(respond(success)).mockResolvedValueOnce(respond(success));
    const all = () => checkbox(ui, '全选预写入变更');
    const pull = () => fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    pull();
    await vi.waitFor(() => expect(all().props.checked).toBe(true));
    fire(all(), 'onChange', { target: { checked: false } });
    expect(textContent(ui.view())).toContain('已选 0 / 3 项变更');
    expect(all().props.checked).toBe(false);
    const confirm = button(ui.view(), '确认写入草稿（0 项）');
    expect(confirm.props.disabled).toBe(true);
    fire(confirm, 'onClick');
    expect(textContent(ui.view())).toContain('已选 0 / 3 项变更');
    expect(numberInput(ui.view(), '上下文窗口（可选）').props.value).toBe(8_000);
    fire(all(), 'onChange', { target: { checked: true } });
    expect(textContent(ui.view())).toContain('已选 3 / 3 项变更');
    fire(checkbox(ui, '写入 最大输出 Token'), 'onChange', { target: { checked: false } });
    fire(checkbox(ui, '写入 输入图片'), 'onChange', { target: { checked: false } });
    expect(textContent(ui.view())).toContain('已选 1 / 3 项变更');
    const header = all();
    expect(header.props.checked).toBe(false);
    const setRef = header.props.ref as (el: { indeterminate: boolean } | null) => void;
    const control = { indeterminate: false };
    setRef(control);
    expect(control.indeterminate).toBe(true);
    setRef(null);
    fire(button(ui.view(), '确认写入草稿（1 项）'), 'onClick');
    expect(textContent(ui.view())).toContain('已写入 1 项变更（跳过 2 项），请核对后发布');
    expect(numberInput(ui.view(), '上下文窗口（可选）').props.value).toBe(32_000);
    expect(button(ui.view(), 'PNG').props['aria-pressed']).toBe(false);
    pull();
    await vi.waitFor(() => expect(textContent(ui.view())).toContain('已选 2 / 2 项变更'));
    const table = element(ui.view(), (node) => node.props['aria-label'] === '预写入变更');
    expect(textContent(table)).not.toContain('上下文窗口');
    expect(textContent(table)).toContain('最大输出 Token未设置8,000OneLink');
    expect(textContent(table)).toContain('输入图片JPG / WebPPNG官方文档');
    expect(all().props.checked).toBe(true);
    expect(ui.requests().map(({ path }) => path)).toEqual([
      '/api/v1/admin/models/autofill',
      '/api/v1/admin/models/autofill',
    ]);
  });

  it('previews only the changed resolution list, cancels without writing, then confirms and prepares a draft without 4k', async () => {
    const operation = 'video.generate';
    const rawModelId = 'doubao-seedance-2-5-260628';
    const tpl = template(operation);
    const resolutions = ['480p', '720p', '1080p'];
    const parameters = {
      resolutions: [...resolutions, '4k'],
      maxInputs: 9,
      maxImages: 9,
      maxVideos: 3,
      maxAudios: 3,
      allowedInputMedia: { image: ['image/png'], video: ['video/mp4'], audio: ['audio/wav'] },
    };
    tpl.routeTemplate.paramSpec = { supportedModes: ['full'], parameters };
    const ui = drawer({ ...unroutedModel, category: 'video', rawModelId }, [tpl], async () =>
      respond({
        ...success,
        rawModelId,
        operation,
        fields: { resolutions, inputFormats: parameters.allowedInputMedia },
        videoReferences: { maxImages: 30, maxVideos: 10, maxAudios: 10 },
        commonResolutions: ['720p', '1080p'],
        warnings: ['CHANNEL_RESOLUTIONS_DIVERGED'],
        ignoredFormats: undefined,
      }),
    );
    const resolutionField = () =>
      element(ui.view(), (node) => node.props.placeholder === '如 720p, 1080p');
    const pull = () => fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    fire(templateButton(ui.view(), tpl), 'onClick');
    expect(textContent(ui.view())).not.toContain('预写入预览');
    expect(
      allElements(ui.view()).some(
        (node) => node.type === 'span' && node.props.role === 'status' && !textContent(node),
      ),
    ).toBe(false);
    pull();
    await vi.waitFor(() =>
      expect(textContent(ui.view())).toContain('预写入预览 · 已选 1 / 1 项变更（尚未写入草稿）'),
    );
    expect(resolutionField().props.value).toBe('480p, 720p, 1080p, 4k');
    const table = element(ui.view(), (node) => node.type === 'table');
    expect(
      allElements(table)
        .filter((node) => node.type === 'tr')
        .map(textContent),
    ).toEqual([
      '字段当前草稿预写入来源',
      '视频清晰度480p / 720p / 1080p / 4k480p / 720p / 1080pOneLink',
    ]);
    expect(
      allElements(table)
        .filter((node) => node.type === 'td')
        .slice(1, 3)
        .map((node) => node.props.title),
    ).toEqual(['480p / 720p / 1080p / 4k', '480p / 720p / 1080p']);
    const warning = element(
      ui.view(),
      (node) =>
        node.type === 'p' && node.props.role === 'status' && textContent(node).includes('公共交集'),
    );
    expect(textContent(warning)).toContain('活跃线路清晰度有差异，公共交集为 720p / 1080p');
    expect(textContent(warning)).toContain('超出平台单路由上限 16，请人工换算');
    expect(warning.props.className).toContain('break-words');
    expect(warning.props.className).not.toContain('truncate');
    expect(renderToStaticMarkup(ui.view())).not.toMatch(
      /CHANNEL_RESOLUTIONS_DIVERGED|sha256-fixture|example.org\/docs/,
    );
    fire(button(ui.view(), '取消'), 'onClick');
    expect(textContent(ui.view())).not.toMatch(/预写入预览|确认写入草稿|已写入|公共交集/);
    expect(resolutionField().props.value).toBe('480p, 720p, 1080p, 4k');
    fire(button(ui.view(), 'JSON'), 'onClick');
    expect(JSON.parse(String(jsonField(ui.view()).props.value))).toEqual({
      ...tpl.routeTemplate,
      rawModelId,
    });
    fire(button(ui.view(), '表单'), 'onClick');
    pull();
    await vi.waitFor(() => expect(textContent(ui.view())).toContain('预写入预览'));
    fire(button(ui.view(), '确认写入草稿（1 项）'), 'onClick');
    expect(resolutionField().props.value).toBe('480p, 720p, 1080p');
    expect(textContent(ui.view())).toContain('已写入 1 项变更，请核对后发布');
    expect(textContent(ui.view())).not.toContain('预写入预览');
    expect(ui.requests()).toHaveLength(2);
    pull();
    await vi.waitFor(() => expect(textContent(ui.view())).toContain('未回填'));
    const status = element(
      ui.view(),
      (node) => node.props.role === 'status' && textContent(node).includes('未回填'),
    );
    expect(status.props.className).toContain('order-last');
    expect(status.props.className).toContain('basis-full');
    expect(status.props.className).not.toContain('truncate');
    expect(textContent(status)).toContain('与当前草稿一致');
    expect(textContent(status)).toContain('活跃线路清晰度有差异，公共交集为 720p / 1080p');
    expect(textContent(status)).toContain('超出平台单路由上限 16，请人工换算');
    expect(textContent(ui.view())).not.toMatch(/预写入预览|确认写入草稿|已写入/);
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(JSON.parse(snapshots(ui.view()).at(-1)!)).toMatchObject({
      paramSpec: { parameters: { ...parameters, resolutions } },
    });
    expect(ui.requests()).toHaveLength(3);
    expect(ui.onSaved).not.toHaveBeenCalled();
  });

  it.each(['edit', 'operation', 'same template', 'JSON'])(
    'invalidates a pending preview on %s',
    async (change) => {
      const tpl = template('chat');
      tpl.routeTemplate.capabilityMetadata = chatRoute.capabilityMetadata;
      const ui = drawer({ ...unroutedModel, category: 'chat' }, [tpl], async () =>
        respond(success),
      );
      fire(templateButton(ui.view(), tpl), 'onClick');
      fire(button(ui.view(), '一键回填官方配置'), 'onClick');
      await vi.waitFor(() => expect(textContent(ui.view())).toContain('预写入预览'));
      fire(checkbox(ui, '写入 输入图片'), 'onChange', { target: { checked: false } });
      expect(textContent(ui.view())).toContain('已选 2 / 3 项变更');
      if (change === 'edit') {
        fire(numberInput(ui.view(), '上下文窗口（可选）'), 'onChange', {
          target: { value: '96000' },
        });
      } else if (change === 'operation') {
        selectOperation(ui.view(), 'image.generate');
        selectOperation(ui.view(), 'chat');
      } else if (change === 'same template') {
        fire(templateButton(ui.view(), tpl), 'onClick');
      } else {
        fire(button(ui.view(), 'JSON'), 'onClick');
        expect(textContent(ui.view())).not.toContain('预写入预览');
        fire(button(ui.view(), '表单'), 'onClick');
      }
      expect(textContent(ui.view())).not.toMatch(/预写入预览|确认写入草稿|已写入|已忽略 GIF/);
      expect(numberInput(ui.view(), '上下文窗口（可选）').props.value).toBe(
        change === 'edit' ? 96_000 : 8_000,
      );
      expect(button(ui.view(), '一键回填官方配置').props.disabled).toBe(false);
      expect(ui.requests()).toHaveLength(1);
    },
  );

  it('passes the enabled media kinds of an unsaved video template and previews synchronized limits and formats', async () => {
    const operation = 'video.generate';
    const tpl = template(operation);
    tpl.routeTemplate.paramSpec = {
      supportedModes: ['full'],
      parameters: {
        maxInputs: 4,
        maxImages: 2,
        maxVideos: 1,
        maxAudios: 0,
        allowedInputMedia: { image: ['image/jpeg'], video: ['video/quicktime'], audio: [] },
      },
    };
    const inputFormats = { image: ['image/png'], video: [], audio: ['audio/mpeg'] };
    const videoReferences = { maxImages: 9, maxVideos: 0, maxAudios: 3 };
    const ui = drawer({ ...unroutedModel, category: 'video' }, [tpl], async () =>
      respond({
        ...success,
        operation,
        fields: { inputFormats, resolutions: ['720p', '1080p'] },
        videoReferences,
        warnings: ['ONELINK_REJECTS_VIDEO'],
      }),
    );
    fire(templateButton(ui.view(), tpl), 'onClick');
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    await vi.waitFor(() => expect(textContent(ui.view())).toContain('已选 7 / 7 项变更'));
    const table = element(ui.view(), (node) => node.props['aria-label'] === '预写入变更');
    expect(
      allElements(table)
        .filter((node) => node.type === 'tr')
        .map(textContent),
    ).toEqual([
      '字段当前草稿预写入来源',
      '视频清晰度未设置720p / 1080pOneLink',
      '参考图上限29官方文档',
      '参考视频上限1 · 格式 MOV0（清除视频格式）官方文档',
      '参考音频上限03官方文档',
      '媒体总输入上限49官方文档',
      '输入图片JPGPNG官方文档',
      '输入音频未设置MP3官方文档',
    ]);
    fire(button(ui.view(), '确认写入草稿（7 项）'), 'onClick');
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(JSON.parse(snapshots(ui.view()).at(-1)!)).toMatchObject({
      paramSpec: {
        parameters: {
          ...videoReferences,
          maxInputs: 9,
          allowedInputMedia: inputFormats,
          resolutions: ['720p', '1080p'],
        },
      },
    });
    expect(ui.requests()).toEqual([
      {
        path: '/api/v1/admin/models/autofill',
        method: 'POST',
        body: {
          targets: [
            {
              rawModelId,
              operation,
              draft: {
                vendor: tpl.vendor,
                driver: tpl.driver,
                submitPath: tpl.routeTemplate.submitPath,
                videoMediaKinds: ['image', 'video'],
              },
            },
          ],
        },
      },
    ]);
  });

  it('updates the linked video total as limits are selected and only writes the effective selection', async () => {
    const operation = 'video.generate';
    const parameters = {
      maxInputs: 2,
      maxImages: 2,
      maxVideos: 0,
      maxAudios: 0,
      allowedInputMedia: { image: ['image/jpeg'], video: [], audio: [] },
    };
    const videoRoute = { ...declaration(operation), paramSpec: { parameters } };
    const ui = drawer({ ...model, category: 'video', videoRoute }, undefined, async () =>
      respond({
        ...success,
        operation,
        fields: {
          inputFormats: { image: ['image/png'], video: ['video/mp4'], audio: ['audio/mpeg'] },
        },
        videoReferences: { maxImages: 9, maxVideos: 3, maxAudios: 3 },
      }),
    );
    const table = () => element(ui.view(), (node) => node.props['aria-label'] === '预写入变更');
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    await vi.waitFor(() => expect(textContent(table())).toContain('媒体总输入上限29官方文档'));
    expect(checkbox(ui, '写入 媒体总输入上限').props).toMatchObject({
      checked: true,
      disabled: true,
      title: '随所选参考上限自动联动',
    });
    fire(checkbox(ui, '全选预写入变更'), 'onChange', { target: { checked: false } });
    expect(textContent(table())).not.toContain('媒体总输入上限');
    expect(textContent(ui.view())).toContain('已选 0 / 6 项变更');
    expect(checkbox(ui, '写入 输入视频').props).toMatchObject({
      checked: false,
      disabled: true,
      title: '需先勾选开启对应参考上限',
    });
    fire(checkbox(ui, '写入 参考视频上限'), 'onChange', { target: { checked: true } });
    expect(checkbox(ui, '写入 输入视频').props).toMatchObject({ checked: false, disabled: false });
    expect(textContent(table())).toContain('媒体总输入上限23官方文档');
    expect(textContent(ui.view())).toContain('已选 2 / 7 项变更');
    fire(button(ui.view(), '确认写入草稿（2 项）'), 'onClick');
    expect(textContent(ui.view())).toContain('已写入 2 项变更（跳过 5 项），请核对后发布');
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(JSON.parse(snapshots(ui.view()).at(-1)!)).toMatchObject({
      paramSpec: {
        parameters: {
          ...parameters,
          maxVideos: 3,
          maxInputs: 3,
          allowedInputMedia: {
            ...parameters.allowedInputMedia,
            video: ['video/mp4', 'video/quicktime'],
          },
        },
      },
    });
    expect(ui.requests()).toHaveLength(1);
  });

  it.each([false, true])(
    'sends image reference support (%s) and never reports an unchanged draft as filled',
    async (acceptsReferences) => {
      const operation = 'image.generate';
      const tpl = template(operation);
      tpl.routeTemplate.paramSpec = {
        supportedOperations: ['generate'],
        allowGenerateReferences: acceptsReferences,
        maxReferenceImages: acceptsReferences ? 16 : 0,
        allowedInputImageTypes: acceptsReferences ? ['image/png'] : [],
      };
      const ui = drawer(unroutedModel, [tpl], async () =>
        respond({
          ...success,
          operation,
          fields: { maxReferenceImages: 16 },
        }),
      );
      fire(button(ui.view(), '一键回填官方配置'), 'onClick');
      await vi.waitFor(() => expect(textContent(ui.view())).toContain('未回填'));
      const status = element(
        ui.view(),
        (node) => node.props.role === 'status' && textContent(node).includes('未回填'),
      );
      expect(status.props.className).not.toContain('text-rose-700');
      expect(textContent(status).includes('与当前草稿一致')).toBe(acceptsReferences);
      expect(textContent(ui.view())).not.toMatch(/预写入预览|确认写入草稿|已写入/);
      expect(ui.requests()[0].body).toEqual({
        targets: [
          {
            rawModelId,
            operation,
            draft: {
              vendor: tpl.vendor,
              driver: tpl.driver,
              submitPath: tpl.routeTemplate.submitPath,
              acceptsReferences,
            },
          },
        ],
      });
    },
  );

  it.each([
    ['upstream_unreachable', '官方文档不可达'],
    ['unsupported_vendor', '暂无已映射的官方文档'],
    ['parse_failed', '未给出完整格式'],
    ['network', '回填失败'],
  ])('preserves draft selections after %s', async (status, message) => {
    const ui = mount();
    fire(button(ui.view(), 'JPG'), 'onClick');
    if (status === 'network') ui.fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    else
      ui.fetchMock.mockResolvedValueOnce(
        respond({
          ...success,
          status: 'failed',
          fields: {},
          onelink: { status: 'not_found' },
          officialDocs: { status: status as 'upstream_unreachable', reason: 'unavailable' },
          warnings: [],
          ignoredFormats: undefined,
        }),
      );
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    await vi.waitFor(() => expect(textContent(ui.view())).toContain(message));
    expect(textContent(ui.view())).not.toMatch(/预写入预览|确认写入草稿/);
    expect(
      element(
        ui.view(),
        (node) => node.props.role === 'status' && textContent(node).includes(message),
      ).props.className,
    ).toContain('text-rose-700');
    fire(button(ui.view(), 'JSON'), 'onClick');
    expect(JSON.parse(String(jsonField(ui.view()).props.value))).toEqual({
      ...chatRoute,
      capabilityMetadata: {
        ...chatRoute.capabilityMetadata,
        allowedInputImageTypes: ['image/webp'],
      },
    });
  });

  it('ignores a late response after the operator edits the vendor', async () => {
    const ui = mount();
    let finish!: (response: Response) => void;
    ui.fetchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    ui.view();
    fire(
      element(ui.view(), (node) => node.props.placeholder === 'openai / anthropic / volcengine'),
      'onChange',
      { target: { value: 'new-vendor' } },
    );
    ui.view();
    expect(ui.fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    const late = respond(success);
    finish(late);
    await vi.waitFor(() => expect(late.bodyUsed).toBe(true));
    expect(textContent(ui.view())).not.toContain('预写入预览');
    expect(button(ui.view(), 'PNG').props['aria-pressed']).toBe(false);
    expect(button(ui.view(), 'JPG').props['aria-pressed']).toBe(true);
    expect(button(ui.view(), '一键回填官方配置').props.disabled).toBe(false);
  });

  it('aborts a pending autofill request on operation switch and rejects a late response', async () => {
    const ui = mount();
    let finish!: (response: Response) => void;
    ui.fetchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    const signal = ui.fetchMock.mock.calls[0][1]?.signal;
    selectOperation(ui.view(), 'image.generate');
    ui.view();
    expect(signal?.aborted).toBe(true);
    const late = respond(success);
    finish(late);
    await vi.waitFor(() => expect(late.bodyUsed).toBe(true));
    selectOperation(ui.view(), 'chat');
    fire(button(ui.view(), 'JSON'), 'onClick');
    expect(JSON.parse(String(jsonField(ui.view()).props.value))).toEqual(chatRoute);
  });
});
