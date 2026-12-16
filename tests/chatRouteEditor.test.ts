import { button, element, fire, textContent } from './componentHarness';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OneLinkAvailableSpec, OneLinkModelSpecItem } from '../src/types';
import {
  rawModelId,
  timestamp,
  declaration,
  chatTemplate,
  model,
  unroutedModel,
  drawer,
  operationSelect,
  selectOperation,
  templateButton,
  jsonField,
  numberInput,
  snapshots,
  chatModel,
} from './routeEditorFixtures';

afterEach(() => vi.unstubAllGlobals());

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

describe('OneLink specs and reasoning', () => {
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
            allowedInputImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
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
});

describe('chat template budgets', () => {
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
          allowedInputImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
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
      capabilityMetadata: {
        allowedInputImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
        inputModalities: ['text', 'image'],
        maxOutputTokens: 384_000,
      },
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
});

describe('chat output limits', () => {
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
    const metadata = {
      contextWindow: 1_048_576,
      allowedInputImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
      inputModalities: ['text', 'image'],
    };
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
    expect(hintId).toBeTypeOf('string');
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
});
