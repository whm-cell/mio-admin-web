import { button, dialog, element, fire } from './componentHarness';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, CODE_LABELS } from '../src/api';
import { modelSpecRequestError } from '../src/components/ChatRouteForm';
import type { AdminModelItem, OneLinkModelSpecItem } from '../src/types';
import {
  timestamp,
  onelinkModel,
  json,
  pendingResponse,
  makeChatModel,
  specsWorkspace,
} from './modelFixtures';

afterEach(() => vi.unstubAllGlobals());

describe('batch OneLink specs', () => {
  it('previews old and suggested specs, skips questionable rows and atomically publishes the confirmed edits', async () => {
    const clean = makeChatModel('spec-clean', {}, 9);
    const dirty = makeChatModel(
      'spec-dirty',
      { inputModalities: ['text', 'image'], maxRequestImages: 4 },
      17,
    );
    const limited = makeChatModel('spec-limits');
    const failed = makeChatModel('spec-failed');
    const absent = makeChatModel('spec-absent');
    const records = [clean, dirty, limited, failed, absent];
    const items = [
      {
        rawModelId: clean.rawModelId,
        status: 'ok',
        contextWindow: 256_000,
        maxOutputTokens: 32_000,
        supportsVision: true,
        contextRange: null,
        maxOutputRange: null,
        activeChannelCount: 1,
        warnings: [],
      },
      {
        rawModelId: dirty.rawModelId,
        status: 'ok',
        contextWindow: null,
        maxOutputTokens: null,
        supportsVision: false,
        contextRange: null,
        maxOutputRange: null,
        activeChannelCount: 2,
        warnings: ['CONTEXT_UNIT_SUSPECT', 'MAX_OUTPUT_EXCEEDS_CONTEXT'],
      },
      {
        rawModelId: limited.rawModelId,
        status: 'ok',
        contextWindow: 100_000,
        maxOutputTokens: null,
        supportsVision: null,
        contextRange: [100_000, 200_000],
        maxOutputRange: null,
        activeChannelCount: 2,
        warnings: ['MAX_OUTPUT_MISSING', 'CHANNEL_LIMITS_DIVERGED'],
      },
      { rawModelId: failed.rawModelId, status: 'failed', errorCode: 'UPSTREAM_RATE_LIMITED' },
      { rawModelId: absent.rawModelId, status: 'not_found' },
    ] satisfies OneLinkModelSpecItem[];
    const lookup = pendingResponse();
    const publish = pendingResponse();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(lookup.promise)
      .mockReturnValueOnce(publish.promise);
    vi.stubGlobal('fetch', fetchMock);

    const ui = specsWorkspace([...records, onelinkModel]);
    expect(renderToStaticMarkup(ui.view())).not.toContain('拉取 OneLink 规格');
    const checkbox = (tree: ReturnType<typeof ui.view>, label: string) =>
      element(tree, (node) => node.type === 'input' && node.props['aria-label'] === label);
    for (const target of [...records, onelinkModel]) {
      fire(checkbox(ui.view(), '选择 ' + target.rawModelId), 'onChange', {
        target: { checked: true },
      });
    }
    expect(renderToStaticMarkup(ui.view())).toContain('批量设置上下文 (5)');
    fire(button(ui.view(), '拉取 OneLink 规格'), 'onClick');
    const preview = () => dialog(ui.view(), 'batch-fetch-specs-title');
    expect(renderToStaticMarkup(preview())).toContain('正在拉取所选模型的规格');
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/admin/onelink/model-specs',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ rawModelIds: records.map(({ rawModelId }) => rawModelId) }),
      }),
    );

    lookup.finish(json({ fetchedAt: timestamp, items }));
    await vi.waitFor(() => expect(renderToStaticMarkup(preview())).toContain('线路额度不同'));
    const html = renderToStaticMarkup(preview());
    expect(html).toContain('table-fixed');
    expect(html).toContain('原值 128,000');
    expect(html).toContain('线路 100,000–200,000');
    expect(html).toContain('未提供最大输出上限');
    expect(html).toContain('单位疑似有误');
    expect(html).toContain('最大输出超过上下文窗口');
    expect(html).toContain('访问过于频繁');
    expect(html).toContain('未找到该型号');
    expect(html).toContain('关闭视觉会移除现有图片预算');
    expect(html).not.toMatch(/UPSTREAM_RATE_LIMITED|MAX_OUTPUT_MISSING|CONTEXT_UNIT_SUSPECT/);
    expect(checkbox(preview(), '发布 spec-clean').props.checked).toBe(true);
    expect(checkbox(preview(), '发布 spec-limits').props.checked).toBe(true);
    expect(checkbox(preview(), '发布 spec-dirty').props.checked).toBe(false);
    expect(checkbox(preview(), '发布 spec-failed').props.checked).toBe(false);
    expect(checkbox(preview(), '发布 spec-absent').props.checked).toBe(false);

    fire(checkbox(preview(), '发布 spec-limits'), 'onChange', { target: { checked: false } });
    fire(checkbox(preview(), '发布 spec-dirty'), 'onChange', { target: { checked: true } });
    const input = (label: string) => checkbox(preview(), label);
    fire(input('spec-dirty 上下文窗口'), 'onChange', { target: { value: '48000' } });
    fire(input('spec-dirty 最大输出'), 'onChange', { target: { value: '64000' } });
    expect(button(preview(), '确认发布（2 条）').props.disabled).toBe(true);
    expect(renderToStaticMarkup(preview())).toContain('最大输出 Token 不能超过上下文窗口');
    fire(input('spec-dirty 最大输出'), 'onChange', { target: { value: '12000' } });
    const vision = element(
      preview(),
      (node) => node.type === 'select' && node.props['aria-label'] === 'spec-dirty 视觉输入',
    );
    fire(vision, 'onChange', { target: { value: '' } });
    expect(renderToStaticMarkup(preview())).not.toContain('关闭视觉会移除现有图片预算');
    fire(vision, 'onChange', { target: { value: 'text' } });
    expect(button(preview(), '确认发布（2 条）').props.disabled).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const form = element(preview(), (node) => node.type === 'form');
    fire(form, 'onSubmit', { preventDefault() {} });
    fire(form, 'onSubmit', { preventDefault() {} });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/admin/routes');
    const requestBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as {
      routes: Record<string, unknown>[];
      expectedDeclarationVersions: number[];
    };
    expect(requestBody.expectedDeclarationVersions).toEqual([9, 17]);
    expect(requestBody.routes).toEqual([
      {
        ...clean.chatRoute,
        capabilityMetadata: {
          contextWindow: 256_000,
          maxOutputTokens: 32_000,
          inputModalities: ['text', 'image'],
          allowedInputImageTypes: ['image/jpeg', 'image/png', 'image/webp'],
          cacheRetention: 'short',
          reasoning: { supported: true },
        },
      },
      {
        ...dirty.chatRoute,
        capabilityMetadata: {
          contextWindow: 48_000,
          maxOutputTokens: 12_000,
          inputModalities: ['text'],
          cacheRetention: 'short',
          reasoning: { supported: true },
        },
      },
    ]);
    publish.finish(json({ total: 2, updated: 2, unchanged: 0, inserted: 0, revisions: [] }));
    await vi.waitFor(() =>
      expect(ui.onNotice).toHaveBeenCalledWith('已发布 OneLink 规格，更新 2 条，未变化 0 条。'),
    );
    expect(ui.onRefreshAll).toHaveBeenCalledOnce();
    expect(renderToStaticMarkup(ui.view())).not.toContain('批量拉取 OneLink 规格');
  });
});

describe('batch specs recovery', () => {
  it('uses the structured ROUTE_INVALID detail to choose between the message and the specs hint', () => {
    const detail = 'contextWindow is required';
    const message = `${CODE_LABELS.ROUTE_INVALID}：${detail}`;
    const withDetail = new ApiClientError(400, 'ROUTE_INVALID', message, undefined, detail);
    const withoutDetail = new ApiClientError(400, 'ROUTE_INVALID', message);
    expect(modelSpecRequestError(withDetail, '批量发布失败')).toBe(message);
    expect(modelSpecRequestError(withoutDetail, '批量发布失败')).toBe(
      '路由校验失败，请核对待发布的规格。',
    );
  });

  it('blocks a stale preview after a route conflict and republishes only after a fresh confirmation', async () => {
    const original = makeChatModel('spec-target', {}, 3);
    const newer = makeChatModel(original.rawModelId, { contextWindow: 192_000 }, 8);
    newer.chatRoute!.driver = 'new-chat-driver';
    newer.chatRouteMeta!.driver = 'new-chat-driver';
    const records = [original];
    const page = { loading: false };
    const refresh = pendingResponse<AdminModelItem>();
    const spec = {
      rawModelId: original.rawModelId,
      status: 'ok',
      contextWindow: 256_000,
      maxOutputTokens: 32_000,
      supportsVision: null,
      contextRange: null,
      maxOutputRange: null,
      activeChannelCount: 1,
      warnings: [],
    } satisfies OneLinkModelSpecItem;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ fetchedAt: timestamp, items: [spec] }))
      .mockResolvedValueOnce(json({ error: { code: 'ROUTE_REVISION_CONFLICT' } }, 409))
      .mockResolvedValueOnce(json({ fetchedAt: timestamp, items: [spec] }))
      .mockResolvedValueOnce(json({ total: 1, updated: 1, unchanged: 0, inserted: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    const ui = specsWorkspace(records, page);
    ui.onRefreshAll.mockImplementationOnce(async () => {
      page.loading = true;
      records[0] = await refresh.promise;
      page.loading = false;
    });

    const preview = () => dialog(ui.view(), 'batch-fetch-specs-title');
    const submit = () =>
      fire(
        element(preview(), (node) => node.type === 'form'),
        'onSubmit',
        { preventDefault() {} },
      );
    const requestBody = (index: number) =>
      JSON.parse(String(fetchMock.mock.calls[index]?.[1]?.body));
    fire(
      element(ui.view(), (node) => node.props['aria-label'] === '选择 spec-target'),
      'onChange',
      {
        target: { checked: true },
      },
    );
    fire(button(ui.view(), '拉取 OneLink 规格'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(preview())).toContain('原值 128,000'));
    submit();

    await vi.waitFor(() =>
      expect(renderToStaticMarkup(preview())).toContain('预览期间模型路由已变更，本批未发布'),
    );
    expect(requestBody(1)).toMatchObject({ expectedDeclarationVersions: [3] });
    expect(button(preview(), '确认发布（1 条）').props.disabled).toBe(true);
    submit();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(ui.onNotice).not.toHaveBeenCalled();

    fire(button(preview(), '关闭并刷新模型'), 'onClick');
    expect(ui.onRefreshAll).toHaveBeenCalledOnce();
    const trigger = () => button(ui.view(), '拉取 OneLink 规格');
    expect(trigger().props.disabled).toBe(true);
    fire(trigger(), 'onClick');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    refresh.finish(newer);
    await vi.waitFor(() => expect(trigger().props.disabled).toBe(false));

    fire(trigger(), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(preview())).toContain('原值 192,000'));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    submit();
    await vi.waitFor(() => expect(ui.onNotice).toHaveBeenCalledOnce());
    expect(requestBody(3)).toMatchObject({
      expectedDeclarationVersions: [8],
      routes: [{ rawModelId: original.rawModelId, driver: 'new-chat-driver' }],
    });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/admin/onelink/model-specs',
      '/api/v1/admin/routes',
      '/api/v1/admin/onelink/model-specs',
      '/api/v1/admin/routes',
    ]);
  });

  it('cancels a pending preview and shows a request failure without reusing late data or publishing', async () => {
    const target = makeChatModel('spec-target');
    const stale = pendingResponse();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce(
        json({ error: { code: 'ADMIN_INPUT_INVALID', message: 'rawModelIds invalid' } }, 400),
      );
    vi.stubGlobal('fetch', fetchMock);
    const ui = specsWorkspace([target]);
    fire(
      element(ui.view(), (node) => node.props['aria-label'] === '选择 spec-target'),
      'onChange',
      { target: { checked: true } },
    );
    fire(button(ui.view(), '拉取 OneLink 规格'), 'onClick');
    const preview = () => dialog(ui.view(), 'batch-fetch-specs-title');
    fire(button(preview(), '取消'), 'onClick');
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(renderToStaticMarkup(ui.view())).not.toContain('批量拉取 OneLink 规格');
    fire(button(ui.view(), '拉取 OneLink 规格'), 'onClick');
    await vi.waitFor(() => expect(renderToStaticMarkup(preview())).toContain('规格拉取失败'));
    const late = json({ fetchedAt: timestamp, items: [] });
    stale.finish(late);
    await vi.waitFor(() => expect(late.bodyUsed).toBe(true));
    const html = renderToStaticMarkup(preview());
    expect(html).toContain('规格拉取失败');
    expect(html).not.toMatch(/ADMIN_INPUT_INVALID|rawModelIds|确认发布/);
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      '/api/v1/admin/onelink/model-specs',
      '/api/v1/admin/onelink/model-specs',
    ]);
    expect(ui.onRefreshAll).not.toHaveBeenCalled();
  });

  it('requires reducing the selection when the batch exceeds twenty chat routes', () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const ui = specsWorkspace(
      Array.from({ length: 21 }, (_, index) => makeChatModel('spec-' + index)),
    );
    const selectAll = element(ui.view(), (node) => node.props['aria-label'] === '全选当前列表模型');
    fire(selectAll, 'onChange', { target: { checked: true } });
    const trigger = button(ui.view(), '拉取 OneLink 规格');
    expect(trigger.props.disabled).toBe(true);
    expect(renderToStaticMarkup(ui.view())).toContain('单次最多拉取 20 个对话模型，请减少勾选。');
    fire(trigger, 'onClick');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
