import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HookFrame, allElements, button, element, fire, textContent } from './componentHarness';
import { ApiClientError, userAuthApi } from '../src/api';
import { NewUserTrialPreview } from '../src/components/NewUserTrialPreview';
import type { UserAuthProfile } from '../src/types';

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const session = { userId: 'user-1', sessionId: 'session-1' };
const profile: UserAuthProfile = {
  userId: 'user-1',
  displayId: 'miioo_100001',
  name: '试用用户',
  avatarAssetId: null,
  phoneNumber: '+8613800000000',
  phoneNumberVerified: true,
  wechatBound: false,
  onelinkBound: false,
};
const unauthorized = new ApiClientError(401, 'UNAUTHORIZED', '当前未登录或会话已失效，请先登录');

function setup() {
  const frame = new HookFrame();
  const render = () => frame.render(() => createElement(NewUserTrialPreview));
  return { render };
}

function labeled(tree: ReactNode, label: string, value: string) {
  fire(
    element(tree, (node) => node.props['aria-label'] === label),
    'onChange',
    { target: { value } },
  );
}

function submit(tree: ReactNode, label: string) {
  fire(
    element(tree, (node) => node.type === 'form' && node.props['aria-label'] === label),
    'onSubmit',
    { preventDefault() {} },
  );
}

function offerCount(tree: ReactNode) {
  return allElements(tree).filter(
    (node) => node.type === 'button' && textContent(node).trim() === '免费试用 / 新用户专享',
  ).length;
}

async function signIn(
  render: () => ReactNode,
  eligibility: () => Promise<{ isNewUser?: unknown }>,
) {
  vi.spyOn(userAuthApi, 'signInEmail').mockResolvedValue(undefined);
  vi.mocked(userAuthApi.me).mockResolvedValueOnce(session);
  vi.spyOn(userAuthApi, 'profile').mockResolvedValue(profile);
  vi.spyOn(userAuthApi, 'trialEligibility').mockImplementation(eligibility);
  fire(button(render(), '登录'), 'onClick');
  labeled(render(), '邮箱', 'trial@example.test');
  labeled(render(), '密码', 'preview-password-42');
  submit(render(), '邮箱登录');
  await flush();
}

describe('NewUserTrialPreview', () => {
  beforeEach(() => {
    vi.spyOn(userAuthApi, 'me').mockRejectedValue(unauthorized);
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows the offer to a visitor without reading eligibility', async () => {
    const eligibility = vi.spyOn(userAuthApi, 'trialEligibility');
    const { render } = setup();
    render();
    await flush();
    expect(textContent(render())).toContain('免费试用 / 新用户专享');
    expect(eligibility).not.toHaveBeenCalled();
  });

  it('shows the offer only when the signed-in flag is strictly true', async () => {
    const { render } = setup();
    render();
    await flush();
    await signIn(render, async () => ({ isNewUser: true }));
    expect(textContent(render())).toContain('当前账号 试用用户');
    expect(offerCount(render())).toBe(1);

    vi.mocked(userAuthApi.trialEligibility).mockResolvedValueOnce({ isNewUser: false });
    fire(button(render(), '重新读取'), 'onClick');
    await flush();
    expect(textContent(render())).toContain('当前账号不展示试用入口');
    expect(offerCount(render())).toBe(0);

    vi.mocked(userAuthApi.trialEligibility).mockRejectedValueOnce(
      new ApiClientError(503, 'AUTH_UNAVAILABLE', '认证服务当前暂不可用，请稍后重试'),
    );
    fire(button(render(), '重新读取'), 'onClick');
    await flush();
    expect(offerCount(render())).toBe(0);

    vi.mocked(userAuthApi.trialEligibility).mockResolvedValueOnce({ isNewUser: 'true' });
    fire(button(render(), '重新读取'), 'onClick');
    await flush();
    expect(offerCount(render())).toBe(0);
  });

  it('dismisses with the empty reminder call and keeps the offer when that call fails', async () => {
    const { render } = setup();
    render();
    await flush();
    await signIn(render, async () => ({ isNewUser: true }));
    fire(button(render(), '免费试用 / 新用户专享'), 'onClick');
    const dismiss = vi
      .spyOn(userAuthApi, 'dismissTrialReminder')
      .mockResolvedValueOnce({ isNewUser: false });
    fire(button(render(), '不再提醒'), 'onClick');
    await flush();
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(offerCount(render())).toBe(0);

    vi.mocked(userAuthApi.trialEligibility).mockResolvedValueOnce({ isNewUser: true });
    fire(button(render(), '重新读取'), 'onClick');
    await flush();
    fire(button(render(), '免费试用 / 新用户专享'), 'onClick');
    dismiss.mockRejectedValueOnce(new ApiClientError(503, 'AUTH_UNAVAILABLE', '读取失败'));
    fire(button(render(), '不再提醒'), 'onClick');
    await flush();
    expect(dismiss).toHaveBeenCalledTimes(2);
    expect(textContent(render())).toContain('读取失败');
    expect(offerCount(render())).toBe(1);
  });

  it('drops a late eligibility result after sign-out', async () => {
    let finish: ((value: { isNewUser: boolean }) => void) | undefined;
    const { render } = setup();
    render();
    await flush();
    await signIn(
      render,
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    expect(textContent(render())).toContain('当前账号 试用用户');
    vi.spyOn(userAuthApi, 'signOut').mockResolvedValue(undefined);
    fire(button(render(), '退出登录'), 'onClick');
    finish?.({ isNewUser: true });
    await flush();
    const tree = render();
    expect(textContent(tree)).not.toContain('当前账号 试用用户');
    expect(textContent(tree)).toContain('免费试用 / 新用户专享');
  });
});
