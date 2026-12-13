import { HookFrame, allElements, button, element, fire, textContent } from './componentHarness';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, adminApi } from '../src/api';
import { GlobalSettingsPage } from '../src/components/GlobalSettingsPage';
import type { AdminOneLinkSsoView, DramaSettings, GlobalSettingsResponse } from '../src/types';

const audit = { revision: 4, updatedBy: null, updatedAt: null };
const login: GlobalSettingsResponse = {
  settings: {
    ...audit,
    auth: { emailPasswordEnabled: true, smsMode: 'live', smsBypassCode: null },
  },
  runtime: { envEmailPasswordDefault: false, smsProviderConfigured: true },
};
const sso: AdminOneLinkSsoView = {
  config: {
    ...audit,
    environment: 'dev',
    enabled: true,
    clientName: 'client',
    clientId: 'registered-id',
    expectedClientId: null,
    registrationStatus: 'registered',
    registrationSource: 'register_200',
    lastRegisterCode: 200,
    lastRegisterTraceId: 'trace-id',
    lastRegisterMessage: 'registered',
    lastRegisteredAt: null,
  },
  runtime: {
    configured: true,
    hasEncryptionKey: true,
    authorizeOrigin: 'https://sso.example.test',
    registerOrigin: 'https://register.example.test',
    callbackUrl: 'https://example.test/callback',
    tokenVerificationMode: 'payload_sub_unverified',
  },
};
const drama: DramaSettings = {
  ...audit,
  bounds: { min: 2, max: 10, default: 3 },
  subjectImageConcurrency: 6,
};

const email = (tree: ReactNode) =>
  element(tree, (node) => node.props['aria-label'] === '邮箱密码登录开关');
const sms = (tree: ReactNode, mode: string) =>
  element(tree, (node) => node.props.type === 'radio' && node.props.value === mode);
const code = (tree: ReactNode) =>
  element(tree, (node) => node.props.id === 'global-settings-bypass-code');
const concurrency = (tree: ReactNode) =>
  element(tree, (node) => node.props.id === 'drama-subject-image-concurrency');
const saveButtons = (tree: ReactNode) =>
  allElements(tree).filter((node) => node.props.type === 'submit');
function submit(tree: ReactNode, inputType: string) {
  const form = element(
    tree,
    (node) =>
      node.type === 'form' &&
      allElements(node.props.children).some((field) => field.props.type === inputType),
  );
  fire(form, 'onSubmit', { preventDefault: vi.fn() });
}
const saveLogin = (tree: ReactNode) => submit(tree, 'radio');
const saveDrama = (tree: ReactNode) => submit(tree, 'number');

function setup(initial = login) {
  const reads = {
    login: vi.spyOn(adminApi, 'getGlobalSettings').mockResolvedValue(initial),
    sso: vi.spyOn(adminApi, 'getOneLinkSso').mockResolvedValue(sso),
    material: vi.spyOn(adminApi, 'getMaterialAuthSettings').mockResolvedValue({
      ...audit,
      enabled: false,
      available: true,
      publicBaseUrl: 'https://auth.example.test',
      source: 'admin',
    }),
    policy: vi.spyOn(adminApi, 'getCustomProviderPolicy').mockResolvedValue({
      ...audit,
      enabled: false,
      allowLoopback: false,
    }),
    drama: vi.spyOn(adminApi, 'getDramaSettings').mockResolvedValue(drama),
  };
  const onOpenRevisions = vi.fn();
  const frame = new HookFrame();
  const view = () => frame.render(() => GlobalSettingsPage({ onOpenRevisions }));
  return { view, reads, onOpenRevisions };
}

describe('全局配置', () => {
  afterEach(() => vi.restoreAllMocks());

  it('三个业务分组包含六项，默认折叠诊断和停用的地址，审计只触发导航', async () => {
    const { view, reads, onOpenRevisions } = setup();
    await vi.waitFor(() => expect(email(view()).props['aria-checked']).toBe(true));
    const tree = view();
    const groups = allElements(tree).filter(
      (node) => node.type === 'section' && node.props['aria-label'],
    );
    expect(groups.map((node) => node.props['aria-label'])).toEqual([
      '登录与账号认证',
      '外部接入与回调',
      '业务运行限额',
    ]);
    expect(
      groups.map((group) =>
        allElements(group)
          .filter((node) => node.type === 'h3')
          .map(textContent),
      ),
    ).toEqual([
      ['邮箱密码登录', '手机验证码策略', '万联单点登录（OneLink SSO）'],
      ['真人认证配置', '自定义服务商入口'],
      ['漫剧主体批量生图 · 单用户并发上限'],
    ]);
    expect(saveButtons(tree)).toHaveLength(0);
    expect(button(tree, '详情 ▾').props['aria-expanded']).toBe(false);
    expect(button(tree, '配置地址 ▾').props['aria-expanded']).toBe(false);
    const group = element(tree, (node) => node.props.role === 'radiogroup');
    expect(allElements(group).filter((node) => node.props.type === 'radio')).toHaveLength(3);
    fire(button(tree, '查看变更审计'), 'onClick');
    expect(onOpenRevisions).toHaveBeenCalledOnce();
    for (const read of Object.values(reads)) expect(read).toHaveBeenCalledOnce();
  });

  it('并发刷新五项，慢请求不阻塞其他项，失败保留上次读数，重试只读失败项', async () => {
    const { view, reads } = setup();
    await vi.waitFor(() => expect(concurrency(view()).props.value).toBe('6'));
    let fail!: (reason: Error) => void;
    reads.drama.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    reads.login.mockResolvedValueOnce({
      ...login,
      settings: {
        ...login.settings,
        auth: { ...login.settings.auth, emailPasswordEnabled: false },
      },
    });
    fire(button(view(), '刷新全部'), 'onClick');
    expect(concurrency(view()).props).toMatchObject({ value: '6', disabled: true });
    for (const read of Object.values(reads)) expect(read).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(email(view()).props['aria-checked']).toBe(false));
    expect(concurrency(view()).props.disabled).toBe(true);
    fail(new Error('暂时无法读取限额'));
    await vi.waitFor(() => expect(textContent(view())).toContain('暂时无法读取限额'));
    expect(concurrency(view()).props.value).toBe('6');
    fire(email(view()), 'onClick');
    expect(button(view(), '保存登录设置').props.disabled).toBe(false);

    reads.drama.mockResolvedValueOnce({ ...drama, subjectImageConcurrency: 8 });
    fire(button(view(), '重试'), 'onClick');
    await vi.waitFor(() => expect(concurrency(view()).props.value).toBe('8'));
    expect(email(view()).props['aria-checked']).toBe(true);
    for (const read of Object.values(reads))
      expect(read).toHaveBeenCalledTimes(read === reads.drama ? 3 : 2);
  });

  it('手动拨回原位不留草稿，刷新后显示其他管理员改过的值', async () => {
    const { view, reads } = setup();
    const ssoSwitch = (tree: ReactNode) =>
      element(tree, (node) => node.props['aria-label'] === '万联单点登录开关');
    const materialSwitch = (tree: ReactNode) =>
      element(tree, (node) => node.props['aria-label'] === '启用真人认证');
    await vi.waitFor(() => expect(email(view()).props.disabled).toBe(false));
    for (const control of [email, ssoSwitch, materialSwitch]) {
      fire(control(view()), 'onClick');
      fire(control(view()), 'onClick');
    }
    expect(saveButtons(view())).toHaveLength(0);
    reads.sso.mockResolvedValueOnce({
      ...sso,
      config: { ...sso.config, enabled: false, revision: 5 },
    });
    reads.material.mockResolvedValueOnce({
      ...audit,
      enabled: true,
      publicBaseUrl: 'https://edited.example.test',
      revision: 5,
      available: true,
      source: 'admin',
    });
    fire(button(view(), '刷新全部'), 'onClick');
    await vi.waitFor(() => expect(ssoSwitch(view()).props.disabled).toBe(false));
    expect(ssoSwitch(view()).props['aria-checked']).toBe(false);
    expect(materialSwitch(view()).props['aria-checked']).toBe(true);
    expect(saveButtons(view())).toHaveLength(0);
  });

  it('保存中刷新仅等待写入中的模块，保留其他草稿，不把旧草稿套用到新版本', async () => {
    const { view, reads } = setup();
    let complete!: (data: DramaSettings) => void;
    const patch = vi.spyOn(adminApi, 'updateDramaSettings').mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    await vi.waitFor(() => expect(concurrency(view()).props.value).toBe('6'));
    fire(email(view()), 'onClick');
    fire(concurrency(view()), 'onChange', { target: { value: '7' } });
    saveDrama(view());
    reads.login.mockResolvedValueOnce({ ...login, settings: { ...login.settings, revision: 7 } });
    fire(button(view(), '刷新全部'), 'onClick');
    await vi.waitFor(() => expect(textContent(view())).toContain('配置冲突'));
    expect(reads.drama).toHaveBeenCalledOnce();
    expect(email(view()).props['aria-checked']).toBe(false);
    expect(button(view(), '保存登录设置').props.disabled).toBe(true);
    expect(concurrency(view()).props.disabled).toBe(true);
    const updated = { ...drama, subjectImageConcurrency: 7, revision: 5 };
    reads.drama.mockResolvedValueOnce(updated);
    complete(updated);
    await vi.waitFor(() => expect(concurrency(view()).props.disabled).toBe(false));
    expect(reads.drama).toHaveBeenCalledTimes(2);
    expect(concurrency(view()).props.value).toBe('7');
    expect(patch).toHaveBeenCalledOnce();
  });

  it('首读失败可重试，连续刷新时迟到的旧请求不会覆盖最新开关', async () => {
    const { view, reads } = setup();
    reads.login.mockRejectedValueOnce(new Error('登录设置读取失败'));
    await vi.waitFor(() => expect(textContent(view())).toContain('登录设置读取失败'));
    expect(concurrency(view()).props.value).toBe('6');
    let resolve!: (data: GlobalSettingsResponse) => void;
    reads.login.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    fire(button(view(), '重试'), 'onClick');
    fire(button(view(), '刷新全部'), 'onClick');
    await vi.waitFor(() => expect(email(view()).props['aria-checked']).toBe(true));
    resolve({
      ...login,
      settings: {
        ...login.settings,
        auth: { ...login.settings.auth, emailPasswordEnabled: false },
      },
    });
    await Promise.resolve();
    expect(email(view()).props['aria-checked']).toBe(true);
    expect(reads.login).toHaveBeenCalledTimes(3);
  });

  it('邮箱和短信共用保存与还原，只有测试模式显示风险与六位数字校验，保留前导零', async () => {
    const { view } = setup({
      ...login,
      runtime: { ...login.runtime, smsProviderConfigured: false },
    });
    const patch = vi
      .spyOn(adminApi, 'updateGlobalSettings')
      .mockImplementation(async ({ auth }) => ({
        ...login,
        settings: { ...audit, revision: 5, auth },
      }));
    await vi.waitFor(() => expect(textContent(view())).toContain('无法发送真实验证码'));
    fire(email(view()), 'onClick');
    fire(sms(view(), 'disabled'), 'onChange');
    expect(saveButtons(view())).toHaveLength(1);
    fire(button(view(), '还原'), 'onClick');
    expect(email(view()).props['aria-checked']).toBe(true);
    expect(sms(view(), 'live').props.checked).toBe(true);
    expect(saveButtons(view())).toHaveLength(0);

    fire(email(view()), 'onClick');
    fire(sms(view(), 'bypass'), 'onChange');
    const risk = element(view(), (node) => node.props.id === 'sms-risk');
    expect(textContent(risk)).toContain('账号接管');
    expect(risk.props.role).toBe('alert');
    for (const value of ['12345', '12x456']) {
      fire(code(view()), 'onChange', { target: { value } });
      expect(code(view()).props['aria-invalid']).toBe(true);
      expect(button(view(), '保存登录设置').props.disabled).toBe(true);
      saveLogin(view());
    }
    expect(patch).not.toHaveBeenCalled();
    fire(code(view()), 'onChange', { target: { value: '012340' } });
    saveLogin(view());
    expect(patch).toHaveBeenCalledExactlyOnceWith({
      expectedRevision: 4,
      auth: { emailPasswordEnabled: false, smsMode: 'bypass', smsBypassCode: '012340' },
    });
    await vi.waitFor(() => expect(saveButtons(view())).toHaveLength(0));
    fire(sms(view(), 'disabled'), 'onChange');
    expect(
      allElements(view()).some((node) => node.props.id === 'global-settings-bypass-code'),
    ).toBe(false);
    fire(button(view(), '清空'), 'onClick');
    saveLogin(view());
    expect(patch).toHaveBeenNthCalledWith(2, {
      expectedRevision: 5,
      auth: { emailPasswordEnabled: false, smsMode: 'disabled', smsBypassCode: null },
    });
  });

  it('登录配置冲突不重复提交，按最新读取的版本重新编辑', async () => {
    const { view, reads } = setup();
    const patch = vi
      .spyOn(adminApi, 'updateGlobalSettings')
      .mockRejectedValueOnce(new ApiClientError(409, 'SETTINGS_CONFLICT', '已变更'))
      .mockResolvedValueOnce(login);
    await vi.waitFor(() => expect(sms(view(), 'live').props.checked).toBe(true));
    fire(email(view()), 'onClick');
    saveLogin(view());
    await vi.waitFor(() => expect(textContent(view())).toContain('配置冲突'));
    expect(button(view(), '保存登录设置').props.disabled).toBe(true);
    saveLogin(view());
    expect(patch).toHaveBeenCalledOnce();
    reads.login.mockResolvedValueOnce({ ...login, settings: { ...login.settings, revision: 9 } });
    fire(button(view(), '重新加载最新配置'), 'onClick');
    await vi.waitFor(() => expect(email(view()).props.disabled).toBe(false));
    expect(email(view()).props['aria-checked']).toBe(true);
    fire(sms(view(), 'disabled'), 'onChange');
    saveLogin(view());
    expect(patch).toHaveBeenNthCalledWith(2, {
      expectedRevision: 9,
      auth: { ...login.settings.auth, smsMode: 'disabled' },
    });
  });

  it('并发限制使用服务端范围，非法值不能保存，冲突重载后按新版本提交', async () => {
    const { view, reads } = setup();
    const patch = vi
      .spyOn(adminApi, 'updateDramaSettings')
      .mockRejectedValueOnce(new ApiClientError(409, 'SETTINGS_CONFLICT', '已修改'))
      .mockResolvedValueOnce({ ...drama, subjectImageConcurrency: 7, revision: 9 });
    await vi.waitFor(() => expect(concurrency(view()).props.value).toBe('6'));
    expect(concurrency(view()).props).toMatchObject({ min: 2, max: 10 });
    for (const value of ['', '1', '2.5', '11']) {
      fire(concurrency(view()), 'onChange', { target: { value } });
      expect(concurrency(view()).props['aria-invalid']).toBe(true);
      expect(button(view(), '保存并发上限').props.disabled).toBe(true);
      saveDrama(view());
    }
    expect(patch).not.toHaveBeenCalled();
    fire(button(view(), '还原'), 'onClick');
    expect(concurrency(view()).props.value).toBe('6');
    expect(saveButtons(view())).toHaveLength(0);
    fire(concurrency(view()), 'onChange', { target: { value: '7' } });
    saveDrama(view());
    await vi.waitFor(() => expect(textContent(view())).toContain('配置冲突'));
    expect(patch).toHaveBeenCalledExactlyOnceWith({
      expectedRevision: 4,
      subjectImageConcurrency: 7,
    });
    reads.drama.mockResolvedValueOnce({ ...drama, revision: 8, subjectImageConcurrency: 5 });
    fire(button(view(), '重新加载最新配置'), 'onClick');
    await vi.waitFor(() => expect(concurrency(view()).props.value).toBe('5'));
    fire(concurrency(view()), 'onChange', { target: { value: '7' } });
    saveDrama(view());
    await vi.waitFor(() => expect(saveButtons(view())).toHaveLength(0));
    expect(patch).toHaveBeenNthCalledWith(2, { expectedRevision: 8, subjectImageConcurrency: 7 });
    expect(concurrency(view()).props.value).toBe('7');
  });
});
