import { button, element, fire, textContent } from './componentHarness';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
  snapshots,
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

describe('single-route document suggestions', () => {
  const target = { rawModelId, operation: 'chat' };
  const chatRoute = {
    ...declaration('chat'),
    capabilityMetadata: {
      inputModalities: ['text', 'image'],
      allowedInputImageTypes: ['image/jpeg', 'image/webp'],
      contextWindow: 8000,
    },
  };
  const success = {
    ...target,
    status: 'ok',
    suggestedFormats: { image: ['image/png'], video: [], audio: [] },
    source: 'openai-docs',
    sourceVersion: 'sha256-fixture',
    sourceUrl: 'https://example.org/docs',
    warnings: ['UPSTREAM_FORMATS_FILTERED'],
    ignoredUpstreamFormats: ['image/gif', 'image/avif'],
  };
  const mount = () => drawer({ ...model, category: 'chat', chatRoute });
  it('fills formats and existing provenance, shows ignored types, and requires manual publish', async () => {
    const ui = mount();
    ui.fetchMock.mockResolvedValueOnce(Response.json({ items: [success] }));
    fire(button(ui.view(), '拉取官方格式'), 'onClick');
    expect(button(ui.view(), '拉取官方格式').props.disabled).toBe(true);
    await vi.waitFor(() => expect(textContent(ui.view())).toContain('已忽略 GIF/AVIF'));
    expect(renderToStaticMarkup(ui.view())).not.toMatch(
      /image\/(gif|avif|png)|UPSTREAM_FORMATS_FILTERED/,
    );
    expect(button(ui.view(), 'PNG').props['aria-pressed']).toBe(true);
    expect(button(ui.view(), 'JPG').props['aria-pressed']).toBe(false);
    const source = element(
      ui.view(),
      (node) => node.type === 'details' && textContent(node).includes('依据与来源设置'),
    );
    expect(element(source, (node) => node.props['aria-label'] === '依据来源说明').props.value).toBe(
      success.source,
    );
    expect(element(source, (node) => node.props['aria-label'] === '依据版本').props.value).toBe(
      success.sourceVersion,
    );
    expect(ui.requests()).toEqual([
      {
        path: '/api/v1/admin/models/fetch-input-formats',
        method: 'POST',
        body: { targets: [target] },
      },
    ]);
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(ui.requests()).toHaveLength(1);
    fire(button(ui.view(), '确认发布并写入版本历史'), 'onClick');
    await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledOnce());
    expect(ui.requests()[1].body).toEqual({
      route: {
        ...chatRoute,
        source: success.source,
        sourceVersion: success.sourceVersion,
        capabilityMetadata: {
          ...chatRoute.capabilityMetadata,
          allowedInputImageTypes: ['image/png'],
        },
      },
    });
  });

  it.each([
    ['upstream_unreachable', '官方页面不可达'],
    ['unsupported_vendor', '暂无可用'],
    ['parse_failed', '未提供完整'],
    ['network', '格式拉取失败'],
  ])('preserves draft selections after %s', async (status, message) => {
    const ui = mount();
    fire(button(ui.view(), 'JPG'), 'onClick');
    if (status === 'network') ui.fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    else
      ui.fetchMock.mockResolvedValueOnce(
        Response.json({ items: [{ ...target, status, reason: 'unavailable' }] }),
      );
    fire(button(ui.view(), '拉取官方格式'), 'onClick');
    await vi.waitFor(() => expect(textContent(ui.view())).toContain(message));
    fire(button(ui.view(), 'JSON'), 'onClick');
    expect(JSON.parse(String(jsonField(ui.view()).props.value))).toEqual({
      ...chatRoute,
      capabilityMetadata: {
        ...chatRoute.capabilityMetadata,
        allowedInputImageTypes: ['image/webp'],
      },
    });
  });

  it('cancels a pull when the draft no longer uses the saved protocol', async () => {
    const ui = mount();
    let finish!: (response: Response) => void;
    ui.fetchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    fire(button(ui.view(), '拉取官方格式'), 'onClick');
    const signal = ui.fetchMock.mock.calls[0][1]?.signal;
    const vendor = (value: string) =>
      fire(
        element(ui.view(), (node) => node.props.placeholder === 'openai / anthropic / volcengine'),
        'onChange',
        { target: { value } },
      );
    vendor('new-vendor');
    expect(textContent(ui.view())).not.toContain('拉取官方格式');
    expect(signal?.aborted).toBe(true);
    finish(Response.json({ items: [success] }));
    await Promise.resolve();
    vendor(chatRoute.vendor);
    expect(button(ui.view(), '拉取官方格式').props.disabled).toBe(false);
    expect(button(ui.view(), 'PNG').props['aria-pressed']).toBe(false);
    expect(button(ui.view(), 'JPG').props['aria-pressed']).toBe(true);
  });

  it('aborts a pending document request on operation switch and rejects a late response', async () => {
    const ui = mount();
    let finish!: (response: Response) => void;
    ui.fetchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    fire(button(ui.view(), '拉取官方格式'), 'onClick');
    const signal = ui.fetchMock.mock.calls[0][1]?.signal;
    selectOperation(ui.view(), 'audio.clone');
    ui.view();
    expect(signal?.aborted).toBe(true);
    finish(Response.json({ items: [success] }));
    await Promise.resolve();
    selectOperation(ui.view(), 'chat');
    fire(button(ui.view(), 'JSON'), 'onClick');
    expect(JSON.parse(String(jsonField(ui.view()).props.value))).toEqual(chatRoute);
  });
});
