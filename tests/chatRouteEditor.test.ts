import { button, element, fire, textContent } from './componentHarness';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelAutofillItem } from '../src/modelAutofillTypes';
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

function autofillItem(overrides: Partial<ModelAutofillItem> = {}): ModelAutofillItem {
  return {
    rawModelId,
    operation: 'chat',
    status: 'ok',
    fields: {
      contextWindow: 512_000,
      maxOutputTokens: 64_000,
      inputModalities: ['text', 'image'],
      reasoningSupported: true,
      inputFormats: { image: ['image/png'], video: [], audio: [] },
    },
    onelink: { status: 'ok' },
    officialDocs: {
      status: 'ok',
      sourceUrl: 'https://example.org/docs',
      sourceVersion: 'sha256-fixture',
    },
    warnings: [],
    ...overrides,
  };
}

function autofillResponse(item: ModelAutofillItem): Response {
  return Response.json({ fetchedAt: timestamp, items: [item] });
}

describe('one-click autofill', () => {
  it('fills OneLink limits and official formats from a single request and keeps publication behind confirmation', async () => {
    const metadata = {
      contextWindow: 200_000,
      maxOutputTokens: 32_000,
      inputModalities: ['text'],
      reasoning: { supported: true, efforts: ['medium'] },
      cacheRetention: 'short',
    };
    const ui = drawer(chatModel(metadata), undefined, async () => autofillResponse(autofillItem()));
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    expect(button(ui.view(), '一键回填官方配置').props.disabled).toBe(true);
    expect(renderToStaticMarkup(ui.view())).toContain('正在回填');
    await vi.waitFor(() =>
      expect(textContent(ui.view())).toContain('预写入预览 · 已选 4 / 4 项变更（尚未写入草稿）'),
    );
    expect(numberInput(ui.view(), '上下文窗口（可选）').props.value).toBe(200_000);
    expect(numberInput(ui.view(), '最大输出 Token').props.value).toBe('32000');
    const table = element(ui.view(), (node) => node.type === 'table');
    expect(textContent(table)).toContain('输入能力仅文本输入视觉图片输入OneLink');
    expect(textContent(table)).not.toContain('思考模式');
    fire(button(ui.view(), '确认写入草稿（4 项）'), 'onClick');
    expect(numberInput(ui.view(), '上下文窗口（可选）').props.value).toBe(512_000);
    expect(numberInput(ui.view(), '最大输出 Token').props.value).toBe('64000');
    const html = renderToStaticMarkup(ui.view());
    expect(html).toContain('已写入 4 项变更，请核对后发布');
    expect(html).not.toContain('预写入预览');
    expect(html).not.toContain('onelink');
    const { vendor, driver, submitPath } = declaration('chat');
    expect(ui.requests()).toEqual([
      {
        path: '/api/v1/admin/models/autofill',
        method: 'POST',
        body: {
          targets: [
            {
              rawModelId,
              operation: 'chat',
              draft: { vendor, driver, submitPath, acceptsReferences: false },
            },
          ],
        },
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
            allowedInputImageTypes: ['image/png'],
          },
        },
      },
    });
  });

  it('disables image formats without vision and writes platform defaults when enabling vision alone', async () => {
    const suggestion = autofillItem({
      fields: {
        inputModalities: ['text', 'image'],
        inputFormats: { image: ['image/png'], video: [], audio: [] },
      },
    });
    const ui = drawer(chatModel({ inputModalities: ['text'] }), undefined, async () =>
      autofillResponse(suggestion),
    );
    const checkbox = (label: string) =>
      element(ui.view(), (node) => node.props['aria-label'] === label);
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    await vi.waitFor(() => expect(textContent(ui.view())).toContain('已选 2 / 2 项变更'));
    fire(checkbox('写入 输入能力'), 'onChange', { target: { checked: false } });
    expect(checkbox('写入 输入图片').props).toMatchObject({
      checked: false,
      disabled: true,
      title: '需先勾选开启视觉',
    });
    expect(textContent(ui.view())).toContain('已选 0 / 2 项变更');
    fire(checkbox('全选预写入变更'), 'onChange', { target: { checked: true } });
    expect(checkbox('写入 输入图片').props).toMatchObject({ checked: true, disabled: false });
    fire(checkbox('写入 输入图片'), 'onChange', { target: { checked: false } });
    fire(button(ui.view(), '确认写入草稿（1 项）'), 'onClick');
    expect(textContent(ui.view())).toContain('已写入 1 项变更（跳过 1 项），请核对后发布');
    fire(button(ui.view(), 'JSON'), 'onClick');
    expect(JSON.parse(String(jsonField(ui.view()).props.value))).toMatchObject({
      capabilityMetadata: {
        inputModalities: ['text', 'image'],
        allowedInputImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
      },
    });
    expect(ui.requests()).toHaveLength(1);
  });

  it('sends the current visual switch on each click and shows unconfirmed formats only on an active draft', async () => {
    const ui = drawer(chatModel({ inputModalities: ['text'] }), undefined, async () =>
      autofillResponse(
        autofillItem({
          fields: { inputFormats: { image: ['image/png'], video: [], audio: [] } },
          warnings: ['ONELINK_UNCONFIRMED'],
        }),
      ),
    );
    const vision = () =>
      element(
        element(
          ui.view(),
          (node) => node.type === 'label' && textContent(node).includes('支持视觉图片输入'),
        ),
        (node) => node.type === 'input',
      );
    fire(vision(), 'onChange', { target: { checked: true } });
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    await vi.waitFor(() =>
      expect(textContent(ui.view())).toContain('预写入预览 · 已选 1 / 1 项变更'),
    );
    const status = element(
      ui.view(),
      (node) => node.props.role === 'status' && textContent(node).includes('OneLink 未确认'),
    );
    expect(textContent(status)).toContain(
      'OneLink 未确认该能力，以下官方配置仅供参考，请核实中转站支持后再发布',
    );
    expect(status.props.title).toBe(textContent(status));
    expect(textContent(status)).not.toContain('ONELINK_UNCONFIRMED');
    expect(vision().props.checked).toBe(true);
    fire(button(ui.view(), '确认写入草稿（1 项）'), 'onClick');
    expect(button(ui.view(), 'PNG').props['aria-pressed']).toBe(true);
    expect(button(ui.view(), 'JPG').props['aria-pressed']).toBe(false);
    fire(vision(), 'onChange', { target: { checked: false } });
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    await vi.waitFor(() => expect(textContent(ui.view())).toContain('未回填'));
    expect(textContent(ui.view())).not.toMatch(/已写入|预写入预览/);
    expect(vision().props.checked).toBe(false);
    const { vendor, driver, submitPath } = declaration('chat');
    expect(ui.requests().map(({ body }) => body)).toEqual(
      [true, false].map((acceptsReferences) => ({
        targets: [
          {
            rawModelId,
            operation: 'chat',
            draft: { vendor, driver, submitPath, acceptsReferences },
          },
        ],
      })),
    );
  });

  it('uses the edited protocol on a new template and blocks preview when the output exceeds the draft window', async () => {
    const tpl = chatTemplate({ inputModalities: ['text'], contextWindow: 32_000 });
    const suggestion = autofillItem({
      fields: { maxOutputTokens: 64_000 },
      warnings: ['CHANNEL_LIMITS_DIVERGED'],
      maxOutputRange: [64_000, 80_000],
    });
    const ui = drawer({ ...unroutedModel, category: 'chat' }, [tpl], async () =>
      autofillResponse(suggestion),
    );
    fire(templateButton(ui.view(), tpl), 'onClick');
    fire(
      element(ui.view(), (node) => node.type === 'select' && node.props.value === tpl.driver),
      'onChange',
      { target: { value: declaration('chat').driver } },
    );
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    await vi.waitFor(() => expect(textContent(ui.view())).toContain('预写入预览'));
    const status = element(
      ui.view(),
      (node) => node.props.role === 'status' && textContent(node).includes('线路额度不同'),
    );
    expect(textContent(status)).toContain('线路额度不同');
    expect(textContent(status)).toContain('64,000–80,000');
    expect(status.props.title).toBe(textContent(status));
    fire(button(ui.view(), '确认写入草稿（1 项）'), 'onClick');
    expect(numberInput(ui.view(), '最大输出 Token').props).toMatchObject({
      value: '64000',
      max: 32_000,
      'aria-invalid': true,
    });
    expect(textContent(ui.view())).toContain('最大输出 Token 不能超过上下文窗口（32000）');
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    expect(snapshots(ui.view())).toEqual([]);
    expect(ui.requests()).toEqual([
      {
        path: '/api/v1/admin/models/autofill',
        method: 'POST',
        body: {
          targets: [
            {
              rawModelId,
              operation: 'chat',
              draft: {
                vendor: tpl.vendor,
                driver: declaration('chat').driver,
                submitPath: tpl.routeTemplate.submitPath,
                acceptsReferences: false,
              },
            },
          ],
        },
      },
    ]);
  });

  it('explains failures in Chinese and leaves stored values, vision and budgets untouched', async () => {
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
        autofillResponse(
          autofillItem({
            status: 'failed',
            fields: {},
            onelink: { status: 'failed', errorCode: 'UPSTREAM_TIMEOUT' },
            officialDocs: { status: 'upstream_unreachable', reason: 'UPSTREAM_UNAVAILABLE' },
          }),
        ),
      )
      .mockResolvedValueOnce(
        autofillResponse(
          autofillItem({
            fields: { inputModalities: ['text'] },
            officialDocs: { status: 'skipped', reason: 'VISION_DISABLED_BY_ONELINK' },
            warnings: ['VISION_DISABLED_BY_ONELINK'],
          }),
        ),
      );
    const ui = drawer(chatModel(metadata), undefined, reply);
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(ui.view())).toContain('没有可预填的字段'));
    const html = renderToStaticMarkup(ui.view());
    expect(html).toContain('OneLink 查询失败');
    expect(html).toContain('官方文档不可达');
    expect(html).not.toContain('UPSTREAM_TIMEOUT');
    expect(html).not.toContain('预写入预览');
    expect(numberInput(ui.view(), '最大输出 Token').props.value).toBe('24000');

    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(ui.view())).toContain('OneLink 判定该型号不支持图片输入'),
    );
    expect(textContent(ui.view())).not.toContain('官方文档不可达');
    expect(textContent(ui.view())).not.toContain('官方文档不可用');
    const preview = element(ui.view(), (node) => node.type === 'table');
    expect(textContent(preview)).toBe(
      '字段当前草稿预写入来源输入能力视觉图片输入 · 单次最大图片数 4仅文本输入（清除图片预算）OneLink',
    );
    expect(element(preview, (node) => node.type === 'td' && !!node.props.title).props.title).toBe(
      '视觉图片输入 · 单次最大图片数 4',
    );
    fire(button(ui.view(), '确认写入草稿（1 项）'), 'onClick');
    fire(button(ui.view(), 'JSON'), 'onClick');
    // Vision off also drops the image budget the route contract ties to image input.
    const stored = JSON.parse(String(jsonField(ui.view()).props.value)) as {
      capabilityMetadata: Record<string, unknown>;
    };
    expect(stored.capabilityMetadata).toMatchObject({
      contextWindow: 128_000,
      maxOutputTokens: 24_000,
      inputModalities: ['text'],
    });
    expect(stored.capabilityMetadata).not.toHaveProperty('maxRequestImages');
    expect(ui.requests().map(({ path }) => path)).toEqual([
      '/api/v1/admin/models/autofill',
      '/api/v1/admin/models/autofill',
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
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    fire(numberInput(ui.view(), '上下文窗口（可选）'), 'onChange', { target: { value: '196000' } });
    expect(numberInput(ui.view(), '上下文窗口（可选）').props.value).toBe(196_000);
    expect(ui.fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    const first = autofillResponse(autofillItem({ fields: { contextWindow: 512_000 } }));
    finish(first);
    await vi.waitFor(() => expect(first.bodyUsed).toBe(true));
    expect(numberInput(ui.view(), '上下文窗口（可选）').props.value).toBe(196_000);
    expect(textContent(ui.view())).not.toContain('预写入预览');

    pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    fire(button(ui.view(), '一键回填官方配置'), 'onClick');
    selectOperation(ui.view(), 'image.generate');
    ui.view();
    expect(ui.fetchMock.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
    const second = autofillResponse(autofillItem({ operation: 'image.generate', fields: {} }));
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
