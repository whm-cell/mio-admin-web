import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HookFrame, button, element, fire, textContent } from './componentHarness';
import { adminApi, ApiClientError, userAuthApi } from '../src/api';
import { NewUserBenefitsPage } from '../src/components/NewUserBenefitsPage';
import type { NewUserBenefitAccount } from '../src/types';

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

function account(patch: Partial<NewUserBenefitAccount> = {}): NewUserBenefitAccount {
  return {
    userId: 'user-1',
    nickname: '试用用户',
    phone: '13800000000',
    isNewUser: true,
    claimedAt: null,
    claimedBy: null,
    ...patch,
  };
}

function setup() {
  const frame = new HookFrame();
  const expired = vi.fn();
  const render = () =>
    frame.render(() => createElement(NewUserBenefitsPage, { onSessionExpired: expired }));
  return { render, expired };
}

function input(tree: ReactNode, value: string) {
  fire(
    element(tree, (node) => node.props.id === 'benefit-phone'),
    'onChange',
    { target: { value } },
  );
}

function search(tree: ReactNode) {
  fire(
    element(tree, (node) => node.type === 'form' && node.props['aria-label'] === '查询福利账号'),
    'onSubmit',
    { preventDefault() {} },
  );
}

describe('NewUserBenefitsPage', () => {
  beforeEach(() => {
    vi.spyOn(userAuthApi, 'me').mockRejectedValue(
      new ApiClientError(401, 'UNAUTHORIZED', '当前未登录或会话已失效，请先登录'),
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('rejects an invalid phone before calling the API', () => {
    const lookup = vi.spyOn(adminApi, 'lookupNewUserBenefit');
    const { render } = setup();
    input(render(), '123');
    search(render());
    expect(lookup).not.toHaveBeenCalled();
    expect(textContent(render())).toContain('请输入 11 位大陆手机号');
  });

  it('shows lookup failures and expires the session on 401', async () => {
    vi.spyOn(adminApi, 'lookupNewUserBenefit')
      .mockRejectedValueOnce(new ApiClientError(404, 'NOT_FOUND', 'missing'))
      .mockRejectedValueOnce(new ApiClientError(409, 'TRIAL_PHONE_UNBOUND', 'unbound'))
      .mockRejectedValueOnce(new ApiClientError(401, 'ADMIN_UNAUTHORIZED', 'expired'));
    const missing = setup();
    input(missing.render(), '13800000000');
    search(missing.render());
    await flush();
    expect(textContent(missing.render())).toContain('没有该手机号的账号');
    expect(textContent(missing.render())).not.toContain('试用用户');

    const unbound = setup();
    input(unbound.render(), '13800000000');
    search(unbound.render());
    await flush();
    expect(textContent(unbound.render())).toContain('该手机号未完成验证绑定，不能确认');

    const denied = setup();
    input(denied.render(), '13800000000');
    search(denied.render());
    await flush();
    denied.render();
    expect(denied.expired).toHaveBeenCalledOnce();
    expect(textContent(denied.render())).not.toContain('领取：已领取');
  });

  it('shows a new user, a claim, and a non-new user without a claim', async () => {
    const lookup = vi.spyOn(adminApi, 'lookupNewUserBenefit');
    const { render } = setup();
    input(render(), '13800000000');
    lookup.mockResolvedValueOnce(account());
    search(render());
    await flush();
    expect(textContent(render())).toContain('标记：新用户');
    expect(textContent(render())).toContain('领取：尚未领取');
    expect(button(render(), '已经领取').props.disabled).toBe(false);

    lookup.mockResolvedValueOnce(
      account({
        isNewUser: false,
        claimedAt: '2026-12-14T06:00:00.000Z',
        claimedBy: { userId: 'admin-1', nickname: 'benefit-admin' },
      }),
    );
    search(render());
    await flush();
    const claimed = textContent(render());
    expect(claimed).toContain('领取：已领取');
    expect(claimed).toContain('benefit-admin');
    expect(button(render(), '已经领取').props.disabled).toBe(true);

    lookup.mockResolvedValueOnce(account({ isNewUser: false }));
    search(render());
    await flush();
    expect(textContent(render())).toContain('标记：非新用户');
    expect(textContent(render())).toContain('领取：尚未领取');
    expect(button(render(), '已经领取').props.disabled).toBe(true);
  });

  it('confirms a claim once and clears the card when the phone changed', async () => {
    vi.spyOn(adminApi, 'lookupNewUserBenefit').mockResolvedValue(account());
    const claim = vi.spyOn(adminApi, 'claimNewUserBenefit').mockResolvedValue(
      account({
        isNewUser: false,
        claimedAt: '2026-12-14T06:00:00.000Z',
        claimedBy: { userId: 'admin-1', nickname: 'benefit-admin' },
      }),
    );
    const { render } = setup();
    input(render(), '13800000000');
    search(render());
    await flush();
    fire(button(render(), '已经领取'), 'onClick');
    expect(textContent(render())).toContain('确认后标记变为假');
    const tree = render();
    fire(button(tree, '确认领取'), 'onClick');
    fire(button(tree, '确认领取'), 'onClick');
    await flush();
    expect(claim).toHaveBeenCalledTimes(1);
    expect(claim).toHaveBeenCalledWith(
      'user-1',
      '13800000000',
      expect.stringMatching(/^[A-Za-z0-9_-]{1,128}$/),
    );
    expect(textContent(render())).toContain('领取：已领取');

    claim.mockRejectedValueOnce(new ApiClientError(409, 'TRIAL_PHONE_MISMATCH', 'changed'));
    vi.mocked(adminApi.lookupNewUserBenefit).mockResolvedValueOnce(account());
    search(render());
    await flush();
    fire(button(render(), '已经领取'), 'onClick');
    fire(button(render(), '确认领取'), 'onClick');
    await flush();
    expect(textContent(render())).toContain('手机号已变化，请重新查询');
    expect(textContent(render())).not.toContain('试用用户');
    expect(textContent(render())).not.toContain('领取：已领取');
  });

  it('changes the flag without calling claim, and keeps a reopened claim disabled', async () => {
    vi.spyOn(adminApi, 'lookupNewUserBenefit').mockResolvedValue(account());
    const claim = vi.spyOn(adminApi, 'claimNewUserBenefit');
    const setFlag = vi
      .spyOn(adminApi, 'setNewUserBenefitFlag')
      .mockResolvedValueOnce(account({ isNewUser: false }));
    const { render } = setup();
    input(render(), '13800000000');
    search(render());
    await flush();
    fire(button(render(), '关闭新用户标记'), 'onClick');
    await flush();
    expect(claim).not.toHaveBeenCalled();
    expect(setFlag).toHaveBeenCalledWith('user-1', false);
    expect(textContent(render())).toContain('标记：非新用户');
    expect(button(render(), '已经领取').props.disabled).toBe(true);

    setFlag.mockResolvedValueOnce(
      account({
        isNewUser: true,
        claimedAt: '2026-12-14T06:00:00.000Z',
        claimedBy: { userId: 'admin-1', nickname: 'benefit-admin' },
      }),
    );
    fire(button(render(), '打开新用户标记'), 'onClick');
    await flush();
    const reopened = textContent(render());
    expect(reopened).toContain('标记：新用户');
    expect(reopened).toContain('领取：已领取');
    expect(button(render(), '已经领取').props.disabled).toBe(true);
    expect(claim).not.toHaveBeenCalled();
  });

  it('ignores a lookup that returns after the phone changes', async () => {
    let finish: ((value: NewUserBenefitAccount) => void) | undefined;
    vi.spyOn(adminApi, 'lookupNewUserBenefit').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { render } = setup();
    input(render(), '13800000000');
    search(render());
    input(render(), '13900000000');
    finish?.(account());
    await flush();
    const tree = render();
    expect(textContent(tree)).not.toContain('试用用户');
    expect(element(tree, (node) => node.props.id === 'benefit-phone').props.value).toBe(
      '13900000000',
    );
  });
});
