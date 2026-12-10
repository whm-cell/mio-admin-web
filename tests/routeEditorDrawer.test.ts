import { HookFrame, allElements, button, element, fire, textContent } from './componentHarness';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RouteEditorDrawer } from '../src/components/RouteEditorDrawer';
import { PROVIDER_OPERATIONS } from '../src/types';
import type {
  AdminModelItem,
  Category,
  OneLinkAvailableSpec,
  OneLinkModelSpecItem,
  ProviderOperation,
  RouteTemplateItem,
} from '../src/types';

const rawModelId = 'fixture/multiple-routes';
const timestamp = '2026-12-05T05:00:00.000Z';

function declaration(operation: ProviderOperation) {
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
          },
        }
      : {}),
  };
}

function template(operation: ProviderOperation): RouteTemplateItem {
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

function chatTemplate(capabilityMetadata: Record<string, unknown>): RouteTemplateItem {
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

const model: AdminModelItem = {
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

const unroutedModel = {
  ...model,
  chatRoute: null,
  imageRoute: null,
  videoRoute: null,
  audioRoutes: [],
};

function drawer(
  currentModel: AdminModelItem = model,
  templates = PROVIDER_OPERATIONS.map(template),
  specResponse?: () => Promise<Response>,
) {
  const frame = new HookFrame();
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const onTemplateSaved = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const props = {
    model: currentModel,
    templates,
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
      case 'POST /api/v1/admin/onelink/model-specs':
        if (specResponse) return specResponse();
        throw new Error('Unexpected specs request');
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

function operationSelect(tree: ReactNode) {
  return element(
    tree,
    (node) => node.type === 'select' && node.props['aria-label'] === '切换路由操作',
  );
}

function selectOperation(tree: ReactNode, operation: ProviderOperation) {
  fire(operationSelect(tree), 'onChange', { target: { value: operation } });
}

function templateButton(tree: ReactNode, tpl: RouteTemplateItem) {
  return element(
    tree,
    (node) => node.type === 'button' && textContent(node.props.children).includes(tpl.label),
  );
}

function jsonField(tree: ReactNode) {
  return element(
    tree,
    (node) => node.type === 'textarea' && node.props['aria-label'] === '路由 JSON',
  );
}

function numberInput(tree: ReactNode, name: string) {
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

function entersVisualMode(tree: ReactNode) {
  return allElements(tree).some(
    (node) => node.type === 'button' && textContent(node.props.children).trim() === '表单',
  );
}

function snapshots(tree: ReactNode) {
  return allElements(tree)
    .filter((node) => node.type === 'pre')
    .map((node) => textContent(node.props.children));
}

function chatModel(capabilityMetadata: Record<string, unknown>): AdminModelItem {
  return { ...model, category: 'chat', chatRoute: { ...declaration('chat'), capabilityMetadata } };
}

function specResult(overrides: Partial<OneLinkAvailableSpec> = {}): OneLinkAvailableSpec {
  return {
    rawModelId,
    status: 'ok',
    contextWindow: 512_000,
    maxOutputTokens: 64_000,
    supportsVision: true,
    contextRange: null,
    maxOutputRange: null,
    activeChannelCount: 2,
    warnings: [],
    ...overrides,
  };
}

function specsResponse(item: OneLinkModelSpecItem): Response {
  return Response.json({ fetchedAt: timestamp, items: [item] });
}

describe('model route drawer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('prefills only chat specs, explains channel limits and keeps publication behind the existing confirmation', async () => {
    const metadata = {
      contextWindow: 200_000,
      maxOutputTokens: 32_000,
      inputModalities: ['text'],
      reasoning: { supported: true, efforts: ['medium'] },
      cacheRetention: 'short',
    };
    const ui = drawer(chatModel(metadata), undefined, async () =>
      specsResponse(
        specResult({
          contextRange: [512_000, 1_000_000],
          maxOutputRange: [64_000, 128_000],
          warnings: ['CHANNEL_LIMITS_DIVERGED'],
        }),
      ),
    );
    selectOperation(ui.view(), 'image.generate');
    expect(renderToStaticMarkup(ui.view())).not.toContain('从 OneLink 拉取规格');
    selectOperation(ui.view(), 'chat');

    fire(button(ui.view(), '从 OneLink 拉取规格'), 'onClick');
    expect(button(ui.view(), '从 OneLink 拉取规格').props.disabled).toBe(true);
    expect(renderToStaticMarkup(ui.view())).toContain('正在拉取规格');
    await vi.waitFor(() => {
      expect(numberInput(ui.view(), '上下文窗口（可选）').props.value).toBe(512_000);
      expect(numberInput(ui.view(), '最大输出 Token').props.value).toBe('64000');
    });
    const html = renderToStaticMarkup(ui.view());
    expect(html).toContain('线路额度不同');
    expect(html).toContain('512,000–1,000,000');
    expect(html).not.toContain('CHANNEL_LIMITS_DIVERGED');
    expect(ui.requests()).toEqual([
      {
        path: '/api/v1/admin/onelink/model-specs',
        method: 'POST',
        body: { rawModelIds: [rawModelId] },
      },
    ]);

    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(ui.requests()).toHaveLength(1);
    fire(button(ui.view(), '确认发布并写入版本历史'), 'onClick');
    await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledOnce());
    expect(ui.requests()[1]).toMatchObject({
      path: '/api/v1/admin/routes',
      body: {
        route: {
          ...declaration('chat'),
          capabilityMetadata: {
            ...metadata,
            contextWindow: 512_000,
            maxOutputTokens: 64_000,
            inputModalities: ['text', 'image'],
          },
        },
      },
    });
  });

  it('localizes a failed item and leaves existing values and vision budgets intact on null suggestions', async () => {
    const metadata = {
      contextWindow: 128_000,
      maxOutputTokens: 24_000,
      inputModalities: ['text', 'image'],
      maxRequestImages: 4,
      cacheRetention: 'none',
    };
    const reply = vi
      .fn<() => Promise<Response>>()
      .mockResolvedValueOnce(
        specsResponse({ rawModelId, status: 'failed', errorCode: 'UPSTREAM_TIMEOUT' }),
      )
      .mockResolvedValueOnce(
        specsResponse(
          specResult({
            contextWindow: null,
            maxOutputTokens: null,
            supportsVision: null,
            warnings: ['CONTEXT_UNIT_SUSPECT', 'MAX_OUTPUT_MISSING'],
          }),
        ),
      );
    const ui = drawer(chatModel(metadata), undefined, reply);
    fire(button(ui.view(), '从 OneLink 拉取规格'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(ui.view())).toContain('OneLink 响应超时'));
    expect(renderToStaticMarkup(ui.view())).not.toContain('UPSTREAM_TIMEOUT');
    expect(numberInput(ui.view(), '最大输出 Token').props.value).toBe('24000');

    fire(button(ui.view(), '从 OneLink 拉取规格'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(ui.view())).toContain('单位疑似有误'));
    fire(button(ui.view(), 'JSON'), 'onClick');
    expect(JSON.parse(String(jsonField(ui.view()).props.value))).toMatchObject({
      capabilityMetadata: metadata,
    });
    expect(ui.requests().map(({ path }) => path)).toEqual([
      '/api/v1/admin/onelink/model-specs',
      '/api/v1/admin/onelink/model-specs',
    ]);
  });

  it('abandons a stale response when the operator edits the draft or switches operations', async () => {
    let finish!: (response: Response) => void;
    let pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const ui = drawer(
      chatModel({ contextWindow: 128_000, maxOutputTokens: 16_000 }),
      undefined,
      () => pending,
    );
    fire(button(ui.view(), '从 OneLink 拉取规格'), 'onClick');
    fire(numberInput(ui.view(), '上下文窗口（可选）'), 'onChange', { target: { value: '196000' } });
    expect(numberInput(ui.view(), '上下文窗口（可选）').props.value).toBe(196_000);
    expect(ui.fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    const first = specsResponse(specResult());
    finish(first);
    await vi.waitFor(() => expect(first.bodyUsed).toBe(true));
    expect(numberInput(ui.view(), '上下文窗口（可选）').props.value).toBe(196_000);

    pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    fire(button(ui.view(), '从 OneLink 拉取规格'), 'onClick');
    selectOperation(ui.view(), 'image.generate');
    expect(renderToStaticMarkup(ui.view())).not.toContain('从 OneLink 拉取规格');
    expect(ui.fetchMock.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
    const second = specsResponse(specResult());
    finish(second);
    await vi.waitFor(() => expect(second.bodyUsed).toBe(true));
    expect(operationSelect(ui.view()).props.value).toBe('image.generate');
    expect(ui.requests()).toHaveLength(2);
  });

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

  it('edits chat reasoning, efforts, streamIdleTimeoutMs, cacheRetention and clears timeout when reasoning is disabled', () => {
    const ui = drawer({ ...model, category: 'chat' });
    const cacheSelect = element(
      ui.view(),
      (node) => node.type === 'select' && node.props.id === 'route-chat-cache-retention',
    );
    fire(cacheSelect, 'onChange', { target: { value: 'long' } });

    const reasoningLabel = element(
      ui.view(),
      (node) =>
        node.type === 'label' && textContent(node.props.children).includes('支持思考 / 推理模式'),
    );
    fire(
      element(reasoningLabel, (node) => node.type === 'input'),
      'onChange',
      {
        target: { checked: true },
      },
    );
    fire(button(ui.view(), 'high'), 'onClick');
    const timeoutInput = element(
      ui.view(),
      (node) => node.type === 'input' && node.props.id === 'route-chat-stream-idle-timeout',
    );
    fire(timeoutInput, 'onChange', { target: { value: '90000' } });

    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(JSON.parse(snapshots(ui.view())[1]!)).toMatchObject({
      capabilityMetadata: {
        cacheRetention: 'long',
        reasoning: { supported: true, efforts: ['high'] },
        streamIdleTimeoutMs: 90000,
      },
    });

    // Disabling reasoning clears streamIdleTimeoutMs automatically
    fire(button(ui.view(), '返回继续编辑'), 'onClick');
    const reasoningLabelAgain = element(
      ui.view(),
      (node) =>
        node.type === 'label' && textContent(node.props.children).includes('支持思考 / 推理模式'),
    );
    fire(
      element(reasoningLabelAgain, (node) => node.type === 'input'),
      'onChange',
      {
        target: { checked: false },
      },
    );
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    const updatedMeta = (
      JSON.parse(snapshots(ui.view())[1]!) as { capabilityMetadata: Record<string, unknown> }
    ).capabilityMetadata;
    expect(updatedMeta.reasoning).toBeUndefined();
    expect(updatedMeta.streamIdleTimeoutMs).toBeUndefined();
    expect(updatedMeta.cacheRetention).toBe('long');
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

  it.each([undefined, 4096])(
    'publishes the chat draft limits after applying a template with output limit %s',
    async (maxOutputTokens) => {
      const templateMetadata = {
        inputModalities: ['text', 'image'],
        ...(maxOutputTokens === undefined ? {} : { contextWindow: 128_000, maxOutputTokens }),
      };
      const tpl = chatTemplate(templateMetadata);
      const chatRoute = {
        ...declaration('chat'),
        capabilityMetadata: {
          inputModalities: ['text'],
          contextWindow: 1_048_576,
          maxOutputTokens: 384_000,
        },
      };
      const ui = drawer({ ...model, category: 'chat', chatRoute }, [tpl]);
      fire(templateButton(ui.view(), tpl), 'onClick');

      expect(numberInput(ui.view(), '最大输出 Token').props).toMatchObject({
        value: '384000',
        max: 1_048_576,
      });
      const route = {
        ...tpl.routeTemplate,
        rawModelId,
        capabilityMetadata: {
          inputModalities: ['text', 'image'],
          contextWindow: 1_048_576,
          maxOutputTokens: 384_000,
        },
      };
      fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
      expect(JSON.parse(snapshots(ui.view())[1]!)).toEqual(route);
      fire(button(ui.view(), '确认发布并写入版本历史'), 'onClick');
      await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledTimes(1));
      expect(ui.requests()).toEqual([
        { path: '/api/v1/admin/routes', method: 'POST', body: { route } },
      ]);
      expect(tpl.routeTemplate.capabilityMetadata).toEqual(templateMetadata);
    },
  );

  it.each([undefined, 4096])(
    'leaves a new chat output limit empty on opening and applying a template with limit %s',
    (maxOutputTokens) => {
      const capabilityMetadata = { inputModalities: ['text'], contextWindow: 128_000 };
      const tpl = chatTemplate({
        ...capabilityMetadata,
        ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
      });
      const ui = drawer({ ...unroutedModel, category: 'chat' }, [tpl]);
      const budget = () => numberInput(ui.view(), '最大输出 Token');
      expect(budget().props).toMatchObject({ value: '', max: 128_000 });
      fire(templateButton(ui.view(), tpl), 'onClick');
      expect(budget().props).toMatchObject({ value: '', max: 128_000 });
      fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
      expect(JSON.parse(snapshots(ui.view())[1]!)).toEqual({
        ...tpl.routeTemplate,
        rawModelId,
        capabilityMetadata,
      });
    },
  );

  it('takes the output limit from the current chat JSON and keeps its missing context unset', () => {
    const tpl = chatTemplate({
      inputModalities: ['text', 'image'],
      contextWindow: 128_000,
      maxOutputTokens: 4096,
    });
    const chatRoute = {
      ...declaration('chat'),
      capabilityMetadata: { contextWindow: 128_000, maxOutputTokens: 8192 },
    };
    const ui = drawer({ ...model, category: 'chat', chatRoute }, [tpl]);
    fire(button(ui.view(), 'JSON'), 'onClick');
    fire(jsonField(ui.view()), 'onChange', {
      target: {
        value: JSON.stringify({
          ...chatRoute,
          capabilityMetadata: { maxOutputTokens: 384_000 },
        }),
      },
    });
    fire(templateButton(ui.view(), tpl), 'onClick');
    expect(JSON.parse(String(jsonField(ui.view()).props.value))).toEqual({
      ...tpl.routeTemplate,
      rawModelId,
      capabilityMetadata: { inputModalities: ['text', 'image'], maxOutputTokens: 384_000 },
    });
  });

  it('repairs invalid chat JSON by applying the template with the last available specifications', () => {
    const tpl = chatTemplate({ inputModalities: ['text'], maxOutputTokens: 4096 });
    const chatRoute = {
      ...declaration('chat'),
      capabilityMetadata: { contextWindow: 1_048_576 },
    };
    const ui = drawer({ ...model, category: 'chat', chatRoute }, [tpl]);
    fire(button(ui.view(), 'JSON'), 'onClick');
    fire(jsonField(ui.view()), 'onChange', { target: { value: '{' } });
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(textContent(ui.view())).toContain('JSON 解析失败');

    fire(templateButton(ui.view(), tpl), 'onClick');
    expect(textContent(ui.view())).not.toContain('JSON 解析失败');
    expect(JSON.parse(String(jsonField(ui.view()).props.value))).toEqual({
      ...tpl.routeTemplate,
      rawModelId,
      capabilityMetadata: { inputModalities: ['text'], contextWindow: 1_048_576 },
    });
  });

  it.each([
    ['0', 1_048_576],
    ['1.5', 1_048_576],
    ['0', undefined],
  ])(
    'retains the invalid chat output limit %s with context window %s after applying a template',
    (value, contextWindow) => {
      const tpl = chatTemplate({
        inputModalities: ['text'],
        contextWindow: 128_000,
        maxOutputTokens: 4096,
      });
      const chatRoute = {
        ...declaration('chat'),
        capabilityMetadata: {
          ...(contextWindow === undefined ? {} : { contextWindow }),
          maxOutputTokens: 384_000,
        },
      };
      const ui = drawer({ ...model, category: 'chat', chatRoute }, [tpl]);
      const budget = () => numberInput(ui.view(), '最大输出 Token');
      fire(budget(), 'onChange', { target: { value } });
      expect(budget().props['aria-invalid']).toBe(true);

      fire(templateButton(ui.view(), tpl), 'onClick');
      expect(budget().props).toMatchObject({
        value,
        max: contextWindow,
        'aria-invalid': true,
      });
      const hint = element(
        ui.view(),
        (node) => node.props.id === budget().props['aria-describedby'],
      );
      expect(textContent(hint.props.children)).toBe('最大输出 Token 必须是正整数。');
      fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
      expect(snapshots(ui.view())).toEqual([]);
      expect(ui.requests()).toEqual([]);
    },
  );

  it('keeps invalid capacity fields in the JSON draft when a template is applied', () => {
    const tpl = chatTemplate({
      inputModalities: ['text'],
      contextWindow: 128_000,
      maxOutputTokens: 4096,
    });
    const chatRoute = { ...declaration('chat'), capabilityMetadata: { maxOutputTokens: 8192 } };
    const ui = drawer({ ...model, category: 'chat', chatRoute }, [tpl]);
    fire(button(ui.view(), 'JSON'), 'onClick');
    fire(jsonField(ui.view()), 'onChange', {
      target: {
        value: JSON.stringify({
          ...chatRoute,
          capabilityMetadata: { contextWindow: 0, maxOutputTokens: 0 },
        }),
      },
    });
    fire(templateButton(ui.view(), tpl), 'onClick');
    expect(JSON.parse(String(jsonField(ui.view()).props.value))).toEqual({
      ...tpl.routeTemplate,
      rawModelId,
      capabilityMetadata: { inputModalities: ['text'], contextWindow: 0, maxOutputTokens: 0 },
    });
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(textContent(ui.view())).toContain('最大输出 Token 必须是正整数。');
    expect(snapshots(ui.view())).toEqual([]);
    expect(ui.requests()).toEqual([]);
  });

  it('keeps an explicitly cleared chat output limit empty when a template is applied', () => {
    const tpl = chatTemplate({ contextWindow: 128_000, maxOutputTokens: 4096 });
    const chatRoute = {
      ...declaration('chat'),
      capabilityMetadata: { contextWindow: 1_048_576, maxOutputTokens: 8192 },
    };
    const ui = drawer({ ...model, category: 'chat', chatRoute }, [tpl]);
    fire(numberInput(ui.view(), '最大输出 Token'), 'onChange', { target: { value: '' } });
    fire(templateButton(ui.view(), tpl), 'onClick');
    expect(numberInput(ui.view(), '最大输出 Token').props).toMatchObject({
      value: '',
      max: 1_048_576,
    });
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(JSON.parse(snapshots(ui.view())[1]!)).toEqual({
      ...tpl.routeTemplate,
      rawModelId,
      capabilityMetadata: { contextWindow: 1_048_576 },
    });
  });

  it('keeps a legacy chat budget blank and optional when publishing', async () => {
    const ui = drawer({ ...model, category: 'chat' });
    const budget = numberInput(ui.view(), '最大输出 Token');
    expect(budget.props).toMatchObject({ min: 1, value: '', placeholder: '如 65536 / 393216' });
    expect(budget.props.max).toBeUndefined();
    expect(textContent(ui.view())).toContain('平台默认或漫剧须按模型规格填写');
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    fire(button(ui.view(), '确认发布并写入版本历史'), 'onClick');
    await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledTimes(1));
    expect(ui.requests()).toEqual([
      { path: '/api/v1/admin/routes', method: 'POST', body: { route: model.chatRoute } },
    ]);
  });

  it('deletes only the chat output budget when the input is cleared', async () => {
    const metadata = { contextWindow: 1_048_576, inputModalities: ['text', 'image'] };
    const chatRoute = {
      ...declaration('chat'),
      capabilityMetadata: { ...metadata, maxOutputTokens: 393216 },
    };
    const ui = drawer({ ...model, category: 'chat', chatRoute });
    const budget = () => numberInput(ui.view(), '最大输出 Token');
    expect(budget().props.value).toBe('393216');
    expect(textContent(ui.view())).not.toContain('平台默认或漫剧须按模型规格填写');
    fire(budget(), 'onChange', { target: { value: '' } });
    expect(budget().props.value).toBe('');
    expect(textContent(ui.view())).toContain('平台默认或漫剧须按模型规格填写');
    const route = { ...chatRoute, capabilityMetadata: metadata };
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(JSON.parse(snapshots(ui.view())[1]!)).toEqual(route);
    fire(button(ui.view(), '确认发布并写入版本历史'), 'onClick');
    await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledTimes(1));
    expect(ui.requests()).toEqual([
      { path: '/api/v1/admin/routes', method: 'POST', body: { route } },
    ]);
  });

  it('explains an output budget over the chat window by the field and preserves it for editing', () => {
    const chatRoute = {
      ...declaration('chat'),
      capabilityMetadata: { contextWindow: 128000 },
    };
    const ui = drawer({ ...model, category: 'chat', chatRoute });
    const budget = () => numberInput(ui.view(), '最大输出 Token');
    expect(budget().props.max).toBe(128000);
    fire(budget(), 'onChange', { target: { value: '393216' } });
    const hintId = budget().props['aria-describedby'];
    expect(hintId).toEqual(expect.any(String));
    const hint = () => element(ui.view(), (node) => node.props.id === hintId);
    expect(budget().props['aria-invalid']).toBe(true);
    expect(textContent(hint().props.children)).toContain('不能超过上下文窗口（128000）');
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(snapshots(ui.view())).toEqual([]);
    expect(ui.requests()).toEqual([]);
    fire(button(ui.view(), '1M'), 'onClick');
    expect(budget().props).toMatchObject({ value: '393216', max: 1_048_576 });
    expect(budget().props['aria-invalid']).toBeUndefined();
    expect(textContent(hint().props.children)).toBe('');
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(JSON.parse(snapshots(ui.view())[1]!)).toEqual({
      ...chatRoute,
      capabilityMetadata: { contextWindow: 1_048_576, maxOutputTokens: 393216 },
    });
  });

  it('checks the operation in the current JSON declaration for chat budget errors', () => {
    const ui = drawer();
    fire(button(ui.view(), 'JSON'), 'onClick');
    const chatJson = JSON.stringify({
      ...declaration('chat'),
      capabilityMetadata: { contextWindow: 128000, maxOutputTokens: 393216 },
    });
    fire(jsonField(ui.view()), 'onChange', { target: { value: chatJson } });
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(jsonField(ui.view()).props.value).toBe(chatJson);
    expect(
      textContent(element(ui.view(), (node) => node.props.role === 'alert').props.children),
    ).toContain('不能超过上下文窗口（128000）');
    expect(snapshots(ui.view())).toEqual([]);
    expect(ui.requests()).toEqual([]);
    const video = declaration('video.generate');
    fire(jsonField(ui.view()), 'onChange', { target: { value: JSON.stringify(video) } });
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(textContent(ui.view())).not.toContain('不能超过上下文窗口');
    expect(JSON.parse(snapshots(ui.view())[1]!)).toEqual(video);
  });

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

  it.each([
    { referenceCount: 0, edit: true },
    { referenceCount: 16, edit: true },
    { referenceCount: 4, edit: false },
  ])(
    'converges OpenAI image protocol deterministically and removes driver-specific options ($referenceCount refs, edited: $edit)',
    async ({ referenceCount, edit }) => {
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
