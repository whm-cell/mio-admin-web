import { HookFrame, allElements, button, element, fire, textContent } from './componentHarness';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GlobalSettingsPage } from '../src/components/GlobalSettingsPage';
import { MaterialAuthSettingsCard } from '../src/components/MaterialAuthSettingsCard';
import type { MaterialAuthSettings } from '../src/types';

const empty: MaterialAuthSettings = {
  enabled: false,
  publicBaseUrl: null,
  source: 'unset',
  available: true,
  revision: 0,
  updatedAt: null,
  updatedBy: null,
};
const enabled: MaterialAuthSettings = {
  ...empty,
  enabled: true,
  publicBaseUrl: 'https://mobile.example.com:8443',
  source: 'admin',
  revision: 1,
  updatedAt: '2026-12-13T01:00:00Z',
  updatedBy: 'operator',
};
const endpoint = '/api/v1/admin/settings/material-auth';

const toggle = (tree: ReactNode) => element(tree, (node) => node.props.role === 'switch');
const address = (tree: ReactNode) => element(tree, (node) => node.type === 'input');
const submit = (tree: ReactNode) => button(tree, '保存真人认证配置');
const hasInput = (tree: ReactNode) => allElements(tree).some((node) => node.type === 'input');
const hasSave = (tree: ReactNode) => allElements(tree).some((node) => node.props.type === 'submit');

function fill(tree: ReactNode, value: string) {
  fire(address(tree), 'onChange', { target: { value } });
}

function save(tree: ReactNode) {
  fire(
    element(tree, (node) => node.type === 'form'),
    'onSubmit',
    { preventDefault: vi.fn() },
  );
}

function renderCard() {
  const frame = new HookFrame();
  return (refreshToken = 0) => frame.render(() => MaterialAuthSettingsCard({ refreshToken }));
}

async function setup(initial: MaterialAuthSettings) {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(initial));
  vi.stubGlobal('fetch', request);
  const view = renderCard();
  expect(textContent(view())).toContain('读取中');
  await vi.waitFor(() => expect(toggle(view()).props['aria-checked']).toBe(initial.enabled));
  if (initial.enabled) expect(address(view()).props.value).toBe(initial.publicBaseUrl);
  else expect(hasInput(view())).toBe(false);
  return { request, view };
}

describe('真人认证配置', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('单独挂载到全局配置，按版本保存，显示服务器结果并支持刷新回读', async () => {
    const page = renderToStaticMarkup(createElement(GlobalSettingsPage));
    expect(page.match(/真人认证配置/g)).toHaveLength(1);
    const { request, view } = await setup(empty);
    expect(request).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
    );
    const read = request.mock.calls[0]![1];
    expect(read?.method ?? 'GET').toBe('GET');
    expect(read?.body).toBeUndefined();
    expect(button(view(), '配置地址 ▾').props['aria-expanded']).toBe(false);
    expect(hasSave(view())).toBe(false);

    fire(toggle(view()), 'onClick');
    fill(view(), ' https://MOBILE.example.com:8443/ ');
    expect(submit(view()).props.disabled).toBe(false);
    let complete!: (value: Response) => void;
    request.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        complete = resolve;
      }),
    );
    save(view());
    const [url, patch] = request.mock.calls[1]!;
    expect(url).toBe(endpoint);
    expect(patch).toMatchObject({ method: 'PATCH', credentials: 'include' });
    expect(new Headers(patch?.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(patch?.body))).toEqual({
      expectedRevision: 0,
      enabled: true,
      publicBaseUrl: enabled.publicBaseUrl,
    });
    expect(toggle(view()).props.disabled).toBe(true);
    expect(address(view()).props.disabled).toBe(true);
    expect(button(view(), '还原').props.disabled).toBe(true);
    save(view());
    expect(request).toHaveBeenCalledTimes(2);

    complete(Response.json(enabled));
    await vi.waitFor(() => expect(textContent(view())).toContain('配置已保存'));
    expect(toggle(view()).props['aria-checked']).toBe(true);
    expect(address(view()).props.value).toBe(enabled.publicBaseUrl);
    expect(hasSave(view())).toBe(false);
    request.mockResolvedValueOnce(
      Response.json({ ...enabled, publicBaseUrl: 'https://latest.example.com', revision: 2 }),
    );
    expect(address(view(1)).props.disabled).toBe(true);
    await vi.waitFor(() => expect(address(view(1)).props.value).toBe('https://latest.example.com'));
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('关闭时可展开查看原地址，编辑和还原均不触发开启或写入', async () => {
    const { view, request } = await setup({ ...enabled, enabled: false });
    fire(button(view(), '配置地址 ▾'), 'onClick');
    expect(button(view(), '收起 ▴').props['aria-expanded']).toBe(true);
    expect(address(view()).props.value).toBe(enabled.publicBaseUrl);
    expect(hasSave(view())).toBe(false);
    fire(button(view(), '收起 ▴'), 'onClick');
    expect(hasInput(view())).toBe(false);
    fire(button(view(), '配置地址 ▾'), 'onClick');
    fill(view(), 'https://another.example.com');
    expect(submit(view()).props.disabled).toBe(false);
    fire(button(view(), '还原'), 'onClick');
    expect(toggle(view()).props['aria-checked']).toBe(false);
    expect(hasSave(view())).toBe(false);
    fire(toggle(view()), 'onClick');
    expect(address(view()).props.value).toBe(enabled.publicBaseUrl);
    fire(button(view(), '还原'), 'onClick');
    expect(hasInput(view())).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('启用需公网 HTTPS 域名，不接受本地、内网、路径、认证信息或查询参数', async () => {
    const { request, view } = await setup(empty);
    fire(toggle(view()), 'onClick');
    for (const input of [
      '',
      'abc',
      'http://auth.example.com',
      'https://localhost',
      'https://demo.localhost',
      'https://a.local',
      'https://a.localdomain',
      'https://a.internal',
      'https://home.arpa',
      'https://a.home.arpa',
      'https://127.0.0.1',
      'https://[::1]',
      'https://203.0.113.2',
      'https://private',
      'https://user:pass@site.example',
      'https://site.example/path',
      'https://site.example?name=abc',
      'https://site.example#',
      'https://site.example.',
      'https://site.example:0',
      'https://site.example:70000',
    ]) {
      fill(view(), input);
      expect(submit(view()).props.disabled, input).toBe(true);
      expect(address(view()).props['aria-invalid'], input).toBe(true);
      save(view());
    }
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('在不支持 URL.parse 的浏览器中可以校验、编辑和保存回调地址', async () => {
    class BrowserURL extends URL {}
    Object.defineProperty(BrowserURL, 'parse', { value: undefined });
    vi.stubGlobal('URL', BrowserURL);
    const { request, view } = await setup(empty);
    fire(toggle(view()), 'onClick');
    fill(view(), 'https://');
    expect(address(view()).props['aria-invalid']).toBe(true);
    fill(view(), 'https://mobile.example.com:8443');
    expect(submit(view()).props.disabled).toBe(false);
    request.mockResolvedValueOnce(Response.json(enabled));
    save(view());
    await vi.waitFor(() => expect(textContent(view())).toContain('配置已保存'));
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('旧环境地址不符合新规则时仍可关闭、清空地址并保存', async () => {
    const { request, view } = await setup({
      ...enabled,
      source: 'environment',
      revision: 0,
      publicBaseUrl: 'https://203.0.113.2',
    });
    expect(address(view()).props['aria-invalid']).toBe(false);
    fire(toggle(view()), 'onClick');
    expect(address(view()).props['aria-invalid']).toBe(true);
    fill(view(), '');
    expect(submit(view()).props.disabled).toBe(false);
    request.mockResolvedValueOnce(Response.json({ ...empty, source: 'admin', revision: 1 }));
    save(view());
    await vi.waitFor(() => expect(textContent(view())).toContain('停止创建'));
    expect(JSON.parse(String(request.mock.calls[1]![1]?.body))).toEqual({
      expectedRevision: 0,
      enabled: false,
      publicBaseUrl: null,
    });
    expect(toggle(view()).props['aria-checked']).toBe(false);
    expect(hasInput(view())).toBe(false);
  });

  it('显示原环境值，关闭可保留域名或明确清空，后续更新使用新的版本', async () => {
    const { request, view } = await setup({ ...enabled, source: 'environment', revision: 0 });
    expect(address(view()).props.value).toBe(enabled.publicBaseUrl);
    request
      .mockResolvedValueOnce(Response.json({ ...enabled, enabled: false }))
      .mockResolvedValueOnce(Response.json({ ...empty, source: 'admin', revision: 2 }));
    fire(toggle(view()), 'onClick');
    save(view());
    await vi.waitFor(() => expect(textContent(view())).toContain('停止创建'));
    expect(JSON.parse(String(request.mock.calls[1]![1]?.body))).toEqual({
      expectedRevision: 0,
      enabled: false,
      publicBaseUrl: enabled.publicBaseUrl,
    });
    fire(button(view(), '配置地址 ▾'), 'onClick');
    expect(address(view()).props.value).toBe(enabled.publicBaseUrl);
    fill(view(), '');
    save(view());
    await vi.waitFor(() => expect(hasInput(view())).toBe(false));
    expect(JSON.parse(String(request.mock.calls[2]![1]?.body))).toEqual({
      expectedRevision: 1,
      enabled: false,
      publicBaseUrl: null,
    });
  });

  it('未就绪不允许开启，仍允许关闭已启用的配置', async () => {
    const { request, view } = await setup({ ...enabled, available: false });
    expect(textContent(view())).toContain('尚未就绪');
    fill(view(), 'https://new.example.com');
    expect(submit(view()).props.disabled).toBe(true);
    expect(toggle(view()).props.disabled).toBe(false);
    fire(toggle(view()), 'onClick');
    expect(submit(view()).props.disabled).toBe(false);
    request.mockResolvedValueOnce(
      Response.json({ ...empty, source: 'admin', revision: 2, available: false }),
    );
    save(view());
    await vi.waitFor(() => expect(textContent(view())).toContain('停止创建'));
    expect(toggle(view()).props.disabled).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('版本冲突保留草稿，点击重载后使用新版本，不自动重试写入', async () => {
    const { request, view } = await setup(enabled);
    request
      .mockResolvedValueOnce(
        Response.json({ error: { code: 'SETTINGS_CONFLICT' } }, { status: 409 }),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        Response.json({ ...enabled, publicBaseUrl: 'https://latest.example.com', revision: 8 }),
      );
    fill(view(), 'https://edited.example.com');
    save(view());
    await vi.waitFor(() => expect(textContent(view())).toContain('配置冲突'));
    expect(address(view()).props.value).toBe('https://edited.example.com');
    expect(submit(view()).props.disabled).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
    fire(button(view(), '重新加载最新配置'), 'onClick');
    await vi.waitFor(() => expect(textContent(view())).toContain('连接失败'));
    expect(address(view()).props.value).toBe('https://edited.example.com');
    expect(submit(view()).props.disabled).toBe(true);
    fire(button(view(), '重试'), 'onClick');
    await vi.waitFor(() => expect(address(view()).props.value).toBe('https://latest.example.com'));
    expect(hasSave(view())).toBe(false);
    expect(request.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual([
      'GET',
      'PATCH',
      'GET',
      'GET',
    ]);
    request.mockResolvedValueOnce(Response.json({ ...enabled, revision: 9 }));
    fill(view(), 'https://mobile.example.com:8443');
    save(view());
    await vi.waitFor(() => expect(textContent(view())).toContain('配置已保存'));
    expect(JSON.parse(String(request.mock.calls[4]![1]?.body)).expectedRevision).toBe(8);
  });

  it('旧版后端缺少配置接口时显示中文说明', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          Response.json({ error: { code: 'NOT_FOUND', message: 'NOT_FOUND' } }, { status: 404 }),
        ),
    );
    const view = renderCard();
    await vi.waitFor(() => expect(textContent(view())).toContain('请检查后端服务版本'));
    expect(textContent(view())).not.toContain('NOT_FOUND');
  });

  it('读取失败不能编辑，刷新后遇到服务未就绪保留草稿', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ error: { code: 'ADMIN_UNAVAILABLE' } }, { status: 503 }),
      )
      .mockResolvedValueOnce(Response.json(empty))
      .mockResolvedValueOnce(
        Response.json({ error: { code: 'MATERIAL_AUTH_UNAVAILABLE' } }, { status: 409 }),
      );
    vi.stubGlobal('fetch', request);
    const view = renderCard();
    await vi.waitFor(() => expect(textContent(view())).toContain('管理服务暂不可用'));
    expect(allElements(view()).some((node) => node.type === 'form')).toBe(false);
    fire(button(view(), '重试'), 'onClick');
    await vi.waitFor(() => expect(toggle(view()).props.disabled).toBe(false));
    fire(toggle(view()), 'onClick');
    fill(view(), 'https://proposed.example.com');
    save(view());
    await vi.waitFor(() => expect(textContent(view())).toContain('真人认证服务尚未就绪'));
    expect(address(view()).props.value).toBe('https://proposed.example.com');
    expect(toggle(view()).props['aria-checked']).toBe(true);
    fire(button(view(), '还原'), 'onClick');
    expect(toggle(view()).props['aria-checked']).toBe(false);
    expect(request).toHaveBeenCalledTimes(3);
  });
});
