import { HookFrame, allElements, element, fire, textContent } from './componentHarness';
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
  revision: 0,
  updatedBy: null,
  updatedAt: null,
};
const enabled: CustomProviderPolicy = {
  enabled: true,
  revision: 1,
  updatedBy: 'fixture-operator',
  updatedAt: '2026-12-10T00:00:00Z',
};

function card() {
  const frame = new HookFrame();
  return () => frame.render(CustomProviderPolicyCard);
}

function control(tree: ReactNode) {
  return element(tree, (node) => node.props.role === 'switch');
}

function status(tree: ReactNode): string {
  return textContent(element(tree, (node) => node.props.role === 'status').props.children);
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

    fire(control(view()), 'onClick');
    expect(confirm).not.toHaveBeenCalled();
    expect(patch).toHaveBeenCalledExactlyOnceWith({ expectedRevision: 0, enabled: true });
    expect(control(view()).props).toMatchObject({ disabled: true, 'aria-checked': false });
    complete(enabled);
    await vi.waitFor(() => expect(control(view()).props['aria-checked']).toBe(true));
    expect(status(view())).toMatch(/^已开启/);
    expect(renderToStaticMarkup(view())).not.toMatch(/fixture-operator|2026-12-10|revision/);
  });

  it('asks for confirmation only when turning off and sends nothing if canceled', async () => {
    vi.spyOn(adminApi, 'getCustomProviderPolicy').mockResolvedValueOnce(enabled);
    const patch = vi.spyOn(adminApi, 'updateCustomProviderPolicy').mockResolvedValueOnce({
      ...enabled,
      enabled: false,
      revision: 2,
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
    expect(patch).not.toHaveBeenCalled();
    expect(control(view()).props['aria-checked']).toBe(true);

    fire(control(view()), 'onClick');
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(patch).toHaveBeenCalledExactlyOnceWith({ expectedRevision: 1, enabled: false });
    await vi.waitFor(() => expect(control(view()).props['aria-checked']).toBe(false));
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

  it('shows a failed refresh and removes write access to the stale policy', async () => {
    vi.spyOn(adminApi, 'getCustomProviderPolicy')
      .mockResolvedValueOnce(disabled)
      .mockRejectedValueOnce(new Error('服务暂时不可用'));
    const patch = vi
      .spyOn(adminApi, 'updateCustomProviderPolicy')
      .mockRejectedValueOnce(new ApiClientError(409, 'SETTINGS_CONFLICT', '全局配置已变更'));
    const view = card();
    view();
    await vi.waitFor(() => expect(control(view()).props['aria-checked']).toBe(false));
    fire(control(view()), 'onClick');
    await vi.waitFor(() =>
      expect(status(view())).toContain('刷新开关失败（服务暂时不可用），请刷新页面后重试'),
    );
    expect(allElements(view()).some((node) => node.props.role === 'switch')).toBe(false);
    expect(patch).toHaveBeenCalledTimes(1);
  });
});
