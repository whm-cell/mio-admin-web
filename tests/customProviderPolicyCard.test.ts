import { HookFrame, button, element, fire, textContent } from './componentHarness';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, adminApi } from '../src/api';
import { CustomProviderPolicyCard } from '../src/components/CustomProviderPolicyCard';
import { GlobalSettingsPage } from '../src/components/GlobalSettingsPage';
import type { CustomProviderPolicy } from '../src/types';

const disabled: CustomProviderPolicy = {
  enabled: false,
  allowLoopback: false,
  revision: 0,
  updatedBy: null,
  updatedAt: null,
};
const enabled: CustomProviderPolicy = {
  enabled: true,
  allowLoopback: false,
  revision: 1,
  updatedBy: 'fixture-operator',
  updatedAt: '2026-12-10T00:00:00Z',
};
const loopbackEnabled: CustomProviderPolicy = { ...enabled, allowLoopback: true, revision: 2 };

function card() {
  const frame = new HookFrame();
  return () => frame.render(CustomProviderPolicyCard);
}

function control(tree: ReactNode, setting: 'policy' | 'loopback' = 'policy') {
  return element(
    tree,
    (node) =>
      node.props.role === 'switch' &&
      node.props['aria-labelledby'] === `custom-provider-${setting}-title`,
  );
}

function status(tree: ReactNode, setting: 'policy' | 'loopback' = 'policy'): string {
  const message = element(
    tree,
    (node) => node.props.role === 'status' && node.props.id === `custom-provider-${setting}-status`,
  );
  return textContent(message.props.children);
}

describe('custom provider policy on Global Settings', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('mounts in Global Settings and associates the focusable help with its protocol tooltip', async () => {
    const page = renderToStaticMarkup(createElement(GlobalSettingsPage));
    expect(page.match(/自定义服务商入口/g)).toHaveLength(1);

    vi.spyOn(adminApi, 'getCustomProviderPolicy').mockResolvedValueOnce(disabled);
    const keyboard = new EventTarget();
    vi.stubGlobal('window', keyboard);
    const view = card();
    const tree = view();
    const help = element(tree, (node) => node.props['aria-label'] === '支持的接口协议');
    const tooltip = () => element(view(), (node) => node.props.role === 'tooltip');
    expect(help.props['aria-describedby']).toBe(tooltip().props.id);
    expect(textContent(tooltip().props.children)).toContain(
      'OpenAI Chat Completions、Anthropic Messages 和 OpenAI Responses',
    );
    expect(tooltip().props.className).toBe('sr-only');
    const focus = help.props.onFocus;
    expect(focus).toBeTypeOf('function');
    if (typeof focus === 'function') focus();
    expect(tooltip().props.className).not.toBe('sr-only');
    keyboard.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    expect(tooltip().props.className).toBe('sr-only');
    await vi.waitFor(() => expect(control(view()).props['aria-checked']).toBe(false));
  });

  it('turns on directly and displays the server result with no revision or audit metadata', async () => {
    vi.spyOn(adminApi, 'getCustomProviderPolicy').mockResolvedValueOnce(disabled);
    let complete!: (value: CustomProviderPolicy) => void;
    const pending = new Promise<CustomProviderPolicy>((resolve) => {
      complete = resolve;
    });
    const patch = vi.spyOn(adminApi, 'updateCustomProviderPolicy').mockReturnValueOnce(pending);
    const confirm = vi.fn();
    vi.stubGlobal('window', { confirm });
    const view = card();
    expect(status(view())).toContain('正在读取');
    await vi.waitFor(() => expect(control(view()).props['aria-checked']).toBe(false));
    expect(textContent(view())).not.toContain('允许本地回环地址');

    fire(control(view()), 'onClick');
    expect(confirm).not.toHaveBeenCalled();
    expect(patch).toHaveBeenCalledExactlyOnceWith({ expectedRevision: 0, enabled: true });
    expect(control(view()).props).toMatchObject({ disabled: true, 'aria-checked': false });
    complete(enabled);
    await vi.waitFor(() => expect(control(view()).props['aria-checked']).toBe(true));
    expect(status(view())).toMatch(/^已开启/);
    const tree = view();
    const section = element(tree, (node) => node.type === 'section');
    const row = element(
      section.props.children,
      (node) =>
        typeof node.props.className === 'string' &&
        node.props.className.includes('border-t border-slate-200'),
    );
    const loopback = control(row, 'loopback');
    const title = element(row, (node) => node.props.id === loopback.props['aria-labelledby']);
    expect(textContent(title.props.children)).toBe('允许本地回环地址（127.0.0.1 / localhost）');
    expect(loopback.props).toMatchObject({
      'aria-checked': false,
      'aria-describedby': 'custom-provider-loopback-status',
    });
    expect(status(row, 'loopback')).toBe('已关闭 · 仅允许公网 HTTP/HTTPS 地址');
    const help = element(row, (node) => node.props['aria-label'] === '本地回环地址说明');
    const tooltip = element(
      row,
      (node) => node.props.role === 'tooltip' && node.props.id === help.props['aria-describedby'],
    );
    expect(textContent(tooltip.props.children)).toBe(
      '仅放行运行 Mio 服务所在机器的 127.0.0.1 / localhost / ::1，仍拦截内网私网与云元数据；云端公网部署请保持关闭。',
    );
    expect(renderToStaticMarkup(tree)).not.toMatch(/fixture-operator|2026-12-10|revision/);
  });

  it('confirms closing the main switch and clears the loopback row after saving', async () => {
    vi.spyOn(adminApi, 'getCustomProviderPolicy').mockResolvedValueOnce(loopbackEnabled);
    const patch = vi.spyOn(adminApi, 'updateCustomProviderPolicy').mockResolvedValueOnce({
      ...disabled,
      revision: 3,
    });
    const confirm = vi
      .fn<(message: string) => boolean>()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    vi.stubGlobal('window', { confirm });
    const view = card();
    view();
    await vi.waitFor(() => expect(control(view()).props['aria-checked']).toBe(true));

    fire(control(view()), 'onClick');
    expect(confirm).toHaveBeenCalledOnce();
    const confirmation = confirm.mock.calls[0]?.[0];
    expect(confirmation).toContain('立即拦截新的自定义服务商请求');
    expect(confirmation).toContain('已在途的异步任务继续运行');
    expect(confirmation).toContain('已保存的配置会保留');
    expect(confirmation).toContain('若已开启本地回环地址访问，将一并关闭');
    expect(patch).not.toHaveBeenCalled();
    expect(control(view()).props['aria-checked']).toBe(true);
    expect(control(view(), 'loopback').props['aria-checked']).toBe(true);

    fire(control(view()), 'onClick');
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(patch).toHaveBeenCalledExactlyOnceWith({ expectedRevision: 2, enabled: false });
    await vi.waitFor(() => expect(control(view()).props['aria-checked']).toBe(false));
    expect(textContent(view())).not.toContain('允许本地回环地址');
  });

  it('confirms before allowing loopback and only updates after acceptance', async () => {
    vi.spyOn(adminApi, 'getCustomProviderPolicy').mockResolvedValueOnce(enabled);
    const patch = vi
      .spyOn(adminApi, 'updateCustomProviderPolicy')
      .mockResolvedValueOnce(loopbackEnabled);
    const confirm = vi
      .fn<(message: string) => boolean>()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    vi.stubGlobal('window', { confirm });
    const view = card();
    view();
    await vi.waitFor(() => expect(control(view(), 'loopback').props['aria-checked']).toBe(false));

    fire(control(view(), 'loopback'), 'onClick');
    expect(confirm).toHaveBeenCalledOnce();
    const confirmation = confirm.mock.calls[0]?.[0];
    expect(confirmation).toContain('用户可访问 Mio 服务器的本机回环端口');
    expect(confirmation).toContain('仅建议在本机开发或私有化部署时开启');
    expect(confirmation).toContain('云端公网环境请勿开启');
    expect(patch).not.toHaveBeenCalled();
    expect(control(view(), 'loopback').props['aria-checked']).toBe(false);

    fire(control(view(), 'loopback'), 'onClick');
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(patch).toHaveBeenCalledExactlyOnceWith({
      expectedRevision: 1,
      enabled: true,
      allowLoopback: true,
    });
    const pending = view();
    expect(control(pending).props.disabled).toBe(true);
    expect(control(pending, 'loopback').props).toMatchObject({
      disabled: true,
      'aria-checked': false,
    });
    await vi.waitFor(() => expect(control(view(), 'loopback').props['aria-checked']).toBe(true));
    expect(status(view(), 'loopback')).toBe('已开启 · 允许连接本机回环地址');
  });

  it('turns loopback off directly while the main switch stays enabled', async () => {
    vi.spyOn(adminApi, 'getCustomProviderPolicy').mockResolvedValueOnce(loopbackEnabled);
    const patch = vi.spyOn(adminApi, 'updateCustomProviderPolicy').mockResolvedValueOnce({
      ...enabled,
      revision: 3,
    });
    const confirm = vi.fn();
    vi.stubGlobal('window', { confirm });
    const view = card();
    view();
    await vi.waitFor(() => expect(control(view(), 'loopback').props['aria-checked']).toBe(true));

    fire(control(view(), 'loopback'), 'onClick');
    expect(confirm).not.toHaveBeenCalled();
    expect(patch).toHaveBeenCalledExactlyOnceWith({
      expectedRevision: 2,
      enabled: true,
      allowLoopback: false,
    });
    await vi.waitFor(() => expect(control(view(), 'loopback').props['aria-checked']).toBe(false));
    expect(control(view()).props['aria-checked']).toBe(true);
    expect(status(view(), 'loopback')).toBe('已关闭 · 仅允许公网 HTTP/HTTPS 地址');
  });

  it('refreshes the actual switch state after a conflict and submits the new revision only on the next click', async () => {
    const read = vi
      .spyOn(adminApi, 'getCustomProviderPolicy')
      .mockResolvedValueOnce(disabled)
      .mockResolvedValueOnce({ ...enabled, revision: 5 });
    const patch = vi
      .spyOn(adminApi, 'updateCustomProviderPolicy')
      .mockRejectedValueOnce(new ApiClientError(409, 'SETTINGS_CONFLICT', '全局配置已变更'))
      .mockResolvedValueOnce({ ...enabled, enabled: false, revision: 6 });
    const confirm = vi.fn(() => true);
    vi.stubGlobal('window', { confirm });
    const view = card();
    view();
    await vi.waitFor(() => expect(control(view()).props['aria-checked']).toBe(false));

    fire(control(view()), 'onClick');
    await vi.waitFor(() => expect(status(view())).toContain('已刷新，请核对后重试'));
    expect(read).toHaveBeenCalledTimes(2);
    expect(patch).toHaveBeenCalledExactlyOnceWith({ expectedRevision: 0, enabled: true });
    expect(control(view()).props['aria-checked']).toBe(true);
    expect(confirm).not.toHaveBeenCalled();

    fire(control(view()), 'onClick');
    expect(confirm).toHaveBeenCalledOnce();
    expect(patch).toHaveBeenNthCalledWith(2, { expectedRevision: 5, enabled: false });
    await vi.waitFor(() => expect(control(view()).props['aria-checked']).toBe(false));
  });

  it('keeps the conflict feedback visible when a loopback refresh closes the main switch', async () => {
    const read = vi
      .spyOn(adminApi, 'getCustomProviderPolicy')
      .mockResolvedValueOnce(loopbackEnabled)
      .mockResolvedValueOnce({ ...disabled, revision: 5 });
    const patch = vi
      .spyOn(adminApi, 'updateCustomProviderPolicy')
      .mockRejectedValueOnce(new ApiClientError(409, 'SETTINGS_CONFLICT', '全局配置已变更'));
    const view = card();
    view();
    await vi.waitFor(() => expect(control(view(), 'loopback').props['aria-checked']).toBe(true));

    fire(control(view(), 'loopback'), 'onClick');
    await vi.waitFor(() => expect(status(view())).toContain('已刷新，请核对后重试'));
    expect(read).toHaveBeenCalledTimes(2);
    expect(patch).toHaveBeenCalledExactlyOnceWith({
      expectedRevision: 2,
      enabled: true,
      allowLoopback: false,
    });
    expect(control(view()).props['aria-checked']).toBe(false);
    expect(textContent(view())).not.toContain('允许本地回环地址');
  });

  it('keeps the last policy read-only after a failed conflict refresh and retries only the read', async () => {
    vi.spyOn(adminApi, 'getCustomProviderPolicy')
      .mockResolvedValueOnce(disabled)
      .mockRejectedValueOnce(new Error('服务暂时不可用'))
      .mockResolvedValueOnce(enabled);
    const patch = vi
      .spyOn(adminApi, 'updateCustomProviderPolicy')
      .mockRejectedValueOnce(new ApiClientError(409, 'SETTINGS_CONFLICT', '全局配置已变更'));
    const view = card();
    view();
    await vi.waitFor(() => expect(control(view()).props['aria-checked']).toBe(false));
    fire(control(view()), 'onClick');
    await vi.waitFor(() => expect(status(view())).toContain('刷新开关失败（服务暂时不可用）'));
    expect(control(view()).props).toMatchObject({ disabled: true, 'aria-checked': false });
    fire(button(view(), '重试'), 'onClick');
    await vi.waitFor(() => expect(control(view()).props['aria-checked']).toBe(true));
    expect(control(view()).props.disabled).toBe(false);
    expect(adminApi.getCustomProviderPolicy).toHaveBeenCalledTimes(3);
    expect(patch).toHaveBeenCalledTimes(1);
  });
});
