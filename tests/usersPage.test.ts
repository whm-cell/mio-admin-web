import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HookFrame,
  allElements,
  button,
  dialog,
  element,
  fire,
  textContent,
} from './componentHarness';
import App from '../src/App';
import { adminApi, ApiClientError } from '../src/api';
import { UsersPage } from '../src/components/UsersPage';
import type { AdminUserDetail, AdminUserItem, AdminUsersListResponse } from '../src/types';

const user: AdminUserItem = {
  userId: 'User_7-Xa35JhyM2oW889Bq23nT8LFs0',
  displayId: 'M10126',
  name: '林舟',
  phoneNumber: '+8613800000021',
  email: 'lin@example.test',
  loginMethods: ['phone', 'email', 'wechat', 'onelink'],
  status: 'active',
  createdAt: new Date(2026, 4, 1, 12, 34, 56).toISOString(),
};
const disabled: AdminUserItem = { ...user, status: 'disabled' };
const deleted: AdminUserItem = { ...user, status: 'deleted' };
const unavailable = new ApiClientError(503, 'ADMIN_UNAVAILABLE', '管理服务暂不可用，请稍后重试');
const eligible: AdminUserDetail = {
  ...user,
  phoneNumberVerified: true,
  trial: { isNewUser: true, reminderDismissed: true, status: 'eligible', claim: null },
  wechatNickname: '舟舟',
  activeSessionCount: 2,
  lastSessionAt: new Date(2026, 4, 4, 1, 2).toISOString(),
  disabledAt: null,
  deletedAt: null,
  updatedAt: new Date(2026, 4, 2, 2, 3).toISOString(),
};
const firstClaim = {
  claimedAt: new Date(2026, 4, 5, 9, 30, 12).toISOString(),
  claimedByAdminId: 'admin-1',
  claimedByAdminName: '客服甲',
  claimedPhoneNumber: '+8613800000021',
};
const claimed: AdminUserDetail = {
  ...eligible,
  trial: { ...eligible.trial, status: 'claimed', claim: firstClaim },
};

function list(...items: AdminUserItem[]): AdminUsersListResponse {
  return { items, total: items.length, page: 1, pageSize: 20, hasMore: false };
}

function setup() {
  const frame = new HookFrame();
  const onOpenRevisions = vi.fn();
  const onSessionExpired = vi.fn();
  const render = () =>
    frame.render(() => createElement(UsersPage, { onOpenRevisions, onSessionExpired }));
  return { render, onOpenRevisions, onSessionExpired };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

async function loaded(...items: AdminUserItem[]) {
  const request = vi.spyOn(adminApi, 'listUsers').mockResolvedValue(list(...items));
  const page = setup();
  page.render();
  await flush();
  return { ...page, request };
}

function change(tree: ReactNode, id: string, value: string) {
  fire(
    element(tree, (node) => node.props.id === id),
    'onChange',
    { target: { value } },
  );
}

function submit(tree: ReactNode) {
  fire(
    element(tree, (node) => node.type === 'form'),
    'onSubmit',
    { preventDefault() {} },
  );
}

function icon(tree: ReactNode, label: string) {
  return element(tree, (node) => node.type === 'button' && node.props['aria-label'] === label);
}

function menu(render: () => ReactNode, name = user.name) {
  fire(icon(render(), `${name} 的更多操作`), 'onClick');
  return element(render(), (node) => node.props.role === 'menu');
}

function rows(tree: ReactNode) {
  const body = element(tree, (node) => node.type === 'tbody');
  return allElements(body).filter((node) => node.type === 'tr');
}

function cancelDialog(tree: ReactNode) {
  const onCancel = element(tree, (node) => node.props.role === 'dialog').props.onCancel;
  if (typeof onCancel !== 'function') throw new Error('Missing dialog cancel handler');
  onCancel({ preventDefault() {} });
}

describe('UsersPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders six columns with public identifiers, compact contact fallbacks and login methods', async () => {
    const email = 'very-long-name-with-a-tag+03@example.test';
    const legacy = { ...user, displayId: null, phoneNumber: null };
    const { render } = await loaded(
      user,
      { ...legacy, userId: 'email', name: '邮箱用户', email, loginMethods: ['email'] },
      { ...legacy, userId: 'wx', name: '微信用户', email: null, loginMethods: ['wechat'] },
      { ...legacy, userId: 'old', name: '旧用户', email: null, loginMethods: [] },
    );
    const tree = render();
    expect(
      allElements(tree)
        .filter((node) => node.type === 'th')
        .map(textContent),
    ).toEqual(['用户', '手机号 / 邮箱', '登录方式', '状态', '注册时间', '操作']);
    const [first, second, third, fourth] = rows(tree);
    const cells = (row: ReactNode) =>
      allElements(row)
        .filter((node) => node.type === 'td')
        .map(textContent);
    expect(cells(first)).toEqual([
      '林舟M10126',
      '13800000021',
      '手机 · 邮箱 · 微信 · 万联',
      '正常',
      '2026-05-01 12:34',
      '改名',
    ]);
    expect(element(first, (node) => node.props.title === user.phoneNumber).props.children).toBe(
      '13800000021',
    );
    expect(element(first, (node) => node.props.title === user.name).props.className).toContain(
      'truncate',
    );
    expect(allElements(first).filter((node) => node.type === 'button')).toHaveLength(2);
    expect(cells(second).slice(0, 3)).toEqual(['邮箱用户', email, '邮箱']);
    expect(element(second, (node) => node.props.title === email).props.className).toContain(
      'truncate',
    );
    expect(cells(third).slice(0, 3)).toEqual(['微信用户', '微信登录', '微信']);
    expect(cells(fourth).slice(0, 3)).toEqual(['旧用户', '—', '—']);
    expect(textContent(tree)).toContain('共 4 人');
  });

  it('paginates and sends only the committed search and status through the HTTP client', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const page = Number(new URL(String(url), 'https://admin.test').searchParams.get('page'));
      return Response.json({ ...list(user), page, hasMore: page === 1, total: 21 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { render } = setup();
    expect(textContent(render())).toContain('正在加载人员列表');
    await flush();
    expect(button(render(), '上一页').props.disabled).toBe(true);
    fire(button(render(), '下一页'), 'onClick');
    render();
    await flush();
    expect(textContent(render())).toContain('第 2 页');
    expect(button(render(), '下一页').props.disabled).toBe(true);

    change(render(), 'users-search', '  A+10%_  ');
    submit(render());
    render();
    await flush();
    expect(textContent(render())).toContain('第 1 页');
    change(render(), 'users-status', 'disabled');
    render();
    await flush();
    change(render(), 'users-search', '微信');
    render();
    await vi.advanceTimersByTimeAsync(299);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);
    render();
    await flush();
    fire(icon(render(), '清空搜索'), 'onClick');
    render();
    await flush();
    change(render(), 'users-status', '');
    render();
    await flush();
    const base = '/api/v1/admin/users?';
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      base + 'page=1&pageSize=20',
      base + 'page=2&pageSize=20',
      base + 'q=A%2B10%25_&page=1&pageSize=20',
      base + 'q=A%2B10%25_&status=disabled&page=1&pageSize=20',
      base + 'q=%E5%BE%AE%E4%BF%A1&status=disabled&page=1&pageSize=20',
      base + 'status=disabled&page=1&pageSize=20',
      base + 'page=1&pageSize=20',
    ]);
    change(render(), 'users-search', '名'.repeat(101));
    submit(render());
    await vi.advanceTimersByTimeAsync(500);
    expect(textContent(render())).toContain('关键词不能超过 100 个字符');
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it('keeps the last page on refresh failure, retries and ignores obsolete results', async () => {
    const { render, request } = await loaded(user);
    request.mockRejectedValueOnce(unavailable);
    fire(icon(render(), '刷新人员列表'), 'onClick');
    render();
    expect(textContent(rows(render())[0])).toContain(user.name);
    await flush();
    expect(textContent(render())).toContain(unavailable.message);
    expect(textContent(rows(render())[0])).toContain(user.name);
    let resolveSlow!: (response: AdminUsersListResponse) => void;
    request
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveSlow = resolve;
        }),
      )
      .mockResolvedValueOnce(list(disabled));
    fire(button(render(), '重试'), 'onClick');
    render();
    change(render(), 'users-status', 'disabled');
    render();
    await flush();
    resolveSlow(list(user));
    await flush();
    expect(textContent(rows(render())[0])).toContain('已禁用');
  });

  it('prefills and validates a disabled user’s name and retries without losing the draft or list', async () => {
    const { render, request } = await loaded(disabled);
    const name = '𠀀'.repeat(50);
    const rename = vi
      .spyOn(adminApi, 'renameUser')
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValueOnce({ user: { ...disabled, name } });
    fire(button(render(), '改名'), 'onClick');
    const edit = () => dialog(render(), 'user-edit-title');
    const input = () => element(edit(), (node) => node.props.id === 'user-name');
    expect(input().props.value).toBe(user.name);
    for (const bad of ['   ', name + '长', '新\u0007名']) {
      change(edit(), 'user-name', bad);
      expect(button(edit(), '保存').props.disabled).toBe(true);
      submit(edit());
    }
    expect(rename).not.toHaveBeenCalled();
    change(edit(), 'user-name', `  ${name}  `);
    const form = edit();
    submit(form);
    submit(form);
    expect(button(edit(), '提交中…').props.disabled).toBe(true);
    expect(rename).toHaveBeenCalledExactlyOnceWith(user.userId, name);
    await flush();
    expect(textContent(edit())).toContain(unavailable.message);
    expect(input().props.value).toBe(`  ${name}  `);
    expect(textContent(rows(render())[0])).toContain(user.name);
    submit(edit());
    await flush();
    expect(textContent(rows(render())[0])).toContain(name);
    expect(textContent(rows(render())[0])).toContain('已禁用');
    expect(request).toHaveBeenCalledOnce();
  });

  it('confirms the target and session impact, updates in place, then enables directly', async () => {
    const { render, request } = await loaded(user, { ...user, name: '小禾', userId: 'other' });
    const disable = vi
      .spyOn(adminApi, 'disableUser')
      .mockResolvedValue({ user: disabled, revokedSessions: 4 });
    const enable = vi.spyOn(adminApi, 'enableUser').mockResolvedValue({ user, revokedSessions: 0 });
    const actions = menu(render);
    expect(
      allElements(actions)
        .filter((node) => node.props.role === 'menuitem')
        .map(textContent),
    ).toEqual(['查看详情', '新用户试用', '查看操作审计', '复制用户 ID', '禁用账号']);
    fire(button(actions, '禁用账号'), 'onClick');
    const confirm = dialog(render(), 'user-edit-title');
    expect(textContent(confirm)).toContain(user.name);
    expect(textContent(confirm)).toContain(user.phoneNumber);
    expect(textContent(confirm)).toContain(
      '禁用后该用户将立即强制退出所有在线会话，且无法重新登录；历史数据会保留。',
    );
    expect(disable).not.toHaveBeenCalled();
    submit(confirm);
    submit(confirm);
    cancelDialog(render());
    expect(button(render(), '提交中…').props.disabled).toBe(true);
    expect(disable).toHaveBeenCalledExactlyOnceWith(user.userId);
    await flush();
    expect(textContent(rows(render())[0])).toContain('已禁用');
    expect(textContent(rows(render())[1])).toContain('正常');
    const notice = element(render(), (node) => node.props.role === 'status');
    expect(textContent(notice)).toBe('已禁用，共下线 4 个会话');
    expect(notice.props.className).toContain('fixed');
    fire(button(menu(render), '启用账号'), 'onClick');
    expect(enable).toHaveBeenCalledExactlyOnceWith(user.userId);
    expect(allElements(render()).some((node) => node.props.role === 'dialog')).toBe(false);
    await flush();
    expect(textContent(rows(render())[0])).toContain('正常');
    expect(request).toHaveBeenCalledOnce();
  });

  it('retains the disabled row and presents a failed enable without reporting success', async () => {
    const { render } = await loaded(disabled);
    vi.spyOn(adminApi, 'enableUser').mockRejectedValueOnce(
      new ApiClientError(409, 'ACCOUNT_DELETED', '该账号已注销，无法修改或恢复'),
    );
    fire(button(menu(render), '启用账号'), 'onClick');
    await flush();
    const alert = element(render(), (node) => node.props.role === 'alert');
    expect(textContent(alert)).toBe('该账号已注销，无法修改或恢复');
    expect(textContent(rows(render())[0])).toContain('林舟M10126');
    expect(textContent(rows(render())[0])).toContain('已禁用');
  });

  it('keeps a deleted user read-only while allowing copy and audit navigation', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { render, onOpenRevisions } = await loaded(deleted);
    expect(button(render(), '改名').props).toMatchObject({
      disabled: true,
      title: '账号已注销，不可修改或恢复',
    });
    expect(textContent(rows(render())[0])).toContain('已注销');
    const actions = menu(render);
    expect(button(actions, '启用账号').props.disabled).toBe(true);
    fire(button(actions, '复制用户 ID'), 'onClick');
    await flush();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(user.userId);
    expect(textContent(render())).toContain('已复制用户 ID');
    fire(button(menu(render), '查看操作审计'), 'onClick');
    expect(onOpenRevisions).toHaveBeenCalledExactlyOnceWith(user.userId, 'audits');
  });

  it('loads the detailed identity and session fields only in the drawer and handles Escape', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const info = eligible;
    const get = vi.spyOn(adminApi, 'getUser').mockResolvedValue({ user: info });
    const { render } = await loaded(user);
    expect(get).not.toHaveBeenCalled();
    fire(button(menu(render), '查看详情'), 'onClick');
    const drawer = () => dialog(render(), 'user-detail-title');
    expect(textContent(drawer())).toContain('正在加载详情');
    await flush();
    expect(get).toHaveBeenCalledExactlyOnceWith(user.userId);
    const fields = allElements(drawer())
      .filter((node) => node.type === 'dt')
      .map(textContent);
    expect(fields).toEqual([
      '用户 ID',
      '昵称',
      '展示 ID',
      '手机号',
      '邮箱',
      '微信昵称',
      '登录方式',
      '状态',
      '试用资格',
      '新用户标记',
      '提醒偏好',
      '活跃会话数',
      '最近会话时间',
      '注册时间',
      '更新时间',
    ]);
    const values = allElements(drawer())
      .filter((node) => node.type === 'dd')
      .map(textContent);
    expect(values).toEqual([
      user.userId,
      user.name,
      user.displayId,
      user.phoneNumber,
      user.email,
      '舟舟',
      '手机 · 邮箱 · 微信 · 万联',
      '正常',
      '可领取',
      '开',
      '已关闭提醒',
      '2',
      '2026-05-04 01:02',
      '2026-05-01 12:34',
      '2026-05-02 02:03',
    ]);
    fire(icon(drawer(), '复制用户 ID'), 'onClick');
    await flush();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(user.userId);
    expect(textContent(drawer())).toContain('已复制用户 ID');
    cancelDialog(drawer());
    expect(textContent(render())).not.toContain(user.userId);
    get.mockResolvedValueOnce({
      user: {
        ...info,
        status: 'deleted',
        disabledAt: info.updatedAt,
        deletedAt: info.lastSessionAt,
        activeSessionCount: 0,
        lastSessionAt: null,
      },
    });
    fire(button(menu(render), '查看详情'), 'onClick');
    drawer();
    await flush();
    expect(textContent(drawer())).toContain('禁用时间');
    expect(textContent(drawer())).toContain('注销时间');
    expect(textContent(drawer())).toContain('活跃会话数0最近会话时间—');
  });

  it('uses the latest expiration callback without refetching the list or drawer', async () => {
    const request = vi.spyOn(adminApi, 'listUsers').mockResolvedValue(list(user));
    const detail = vi
      .spyOn(adminApi, 'getUser')
      .mockRejectedValueOnce(new ApiClientError(401, 'ADMIN_UNAUTHORIZED', '请重新登录'));
    const frame = new HookFrame();
    const first = vi.fn();
    const latest = vi.fn();
    let onSessionExpired = first;
    const render = () =>
      frame.render(() => createElement(UsersPage, { onSessionExpired, onOpenRevisions: vi.fn() }));
    render();
    await flush();
    fire(button(menu(render), '查看详情'), 'onClick');
    render();
    onSessionExpired = latest;
    render();
    await flush();
    expect(request).toHaveBeenCalledOnce();
    expect(detail).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledOnce();
  });

  it('explains invalid list filters and shows the empty state only after a successful retry', async () => {
    vi.spyOn(adminApi, 'listUsers')
      .mockRejectedValueOnce(new ApiClientError(400, 'QUERY_INVALID', '请检查实例 ID'))
      .mockResolvedValueOnce(list());
    const { render } = setup();
    render();
    await flush();
    expect(textContent(render())).toContain('请检查搜索关键词、账号状态或页码');
    fire(button(render(), '重试'), 'onClick');
    render();
    expect(textContent(rows(render())[0])).toBe('正在加载人员列表…');
    await flush();
    expect(textContent(rows(render())[0])).toBe('暂无匹配用户');
  });

  it.each([
    ['BODY_INVALID', '提交的调限参数格式不合法', '提交的用户信息有误，请检查后重试'],
    ['NEW_SERVER_CODE', 'NEW_SERVER_CODE', '请求失败，请稍后重试'],
  ])('shows a user-facing message for %s in the rename dialog', async (code, message, expected) => {
    const { render } = await loaded(user);
    vi.spyOn(adminApi, 'renameUser').mockRejectedValueOnce(new ApiClientError(400, code, message));
    fire(button(render(), '改名'), 'onClick');
    change(render(), 'user-name', '阿舟');
    submit(dialog(render(), 'user-edit-title'));
    await flush();
    const alert = element(
      dialog(render(), 'user-edit-title'),
      (node) => node.props.role === 'alert',
    );
    expect(textContent(alert)).toBe(expected);
  });

  it('opens the user-filtered audit tab from nav=users and leaves ordinary revision visits on routes', async () => {
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: { search: '?nav=users', href: 'https://admin.test/?nav=users' },
      history: { replaceState },
    });
    vi.spyOn(adminApi, 'me').mockResolvedValue({
      admin: {
        id: 'admin',
        username: '管理员',
        isSuperAdmin: true,
        createdAt: user.createdAt,
        updatedAt: user.createdAt,
      },
    });
    vi.spyOn(adminApi, 'listUsers').mockResolvedValue(list(user));
    const revisions = vi.spyOn(adminApi, 'listRevisions').mockResolvedValue({
      routeRevisions: [],
      auditLogs: [
        {
          id: 'audit1',
          actorId: 'admin',
          actorName: '管理员',
          action: 'user.rename',
          targetId: user.userId,
          summary: '修改用户昵称',
          beforeState: { name: '小林' },
          afterState: { name: user.name },
          createdAt: user.createdAt,
        },
      ],
    });
    const frame = new HookFrame();
    const render = () => frame.render(() => createElement(App));
    render();
    await flush();
    const tree = render();
    expect(textContent(element(tree, (node) => node.type === 'h1'))).toBe('人员管理');
    const nav = textContent(element(tree, (node) => node.type === 'nav'));
    expect(nav.indexOf('人员管理')).toBeGreaterThan(nav.indexOf('模型'));
    expect(nav.indexOf('人员管理')).toBeLessThan(nav.indexOf('系统通知'));
    expect(nav).not.toContain('管理员账号');
    await flush();
    fire(button(menu(render), '查看操作审计'), 'onClick');
    render();
    await flush();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/?nav=revisions');
    expect(revisions).toHaveBeenCalledExactlyOnceWith(user.userId, 80);
    expect(element(render(), (node) => node.type === 'input').props.value).toBe(user.userId);
    expect(textContent(rows(render())[0])).toContain('修改用户昵称');
    const navigate = (label: string) => {
      const nav = element(render(), (node) => node.type === 'nav');
      fire(
        element(nav, (node) => node.type === 'button' && textContent(node).startsWith(label)),
        'onClick',
      );
      render();
    };
    navigate('人员管理');
    await flush();
    navigate('变更与回滚');
    await flush();
    expect(revisions).toHaveBeenLastCalledWith(undefined, 80);
    expect(textContent(render())).toContain('暂无路由修订记录');
    fire(
      element(
        render(),
        (node) => node.type === 'button' && node.props['aria-label'] === '管理员账号',
      ),
      'onClick',
    );
    render();
    expect(replaceState).toHaveBeenLastCalledWith(null, '', '/?nav=account');
    expect(textContent(element(render(), (node) => node.type === 'h1'))).toBe('管理员账号');
  });
});

describe('新用户试用', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function openTrial(detail: AdminUserDetail = eligible) {
    const get = vi.spyOn(adminApi, 'getUser').mockResolvedValue({ user: detail });
    const page = await loaded(user);
    fire(button(menu(page.render), '新用户试用'), 'onClick');
    const modal = () => dialog(page.render(), 'user-trial-title');
    modal();
    await flush();
    return { ...page, modal, get };
  }

  function confirmClaim(modal: () => ReactNode, phone = '13800000021') {
    change(modal(), 'trial-phone', phone);
    fire(button(modal(), '登记已领取'), 'onClick');
    expect(textContent(modal())).toContain(`${user.name}（${user.userId}）与手机号 ${phone}`);
    fire(button(modal(), '确认登记'), 'onClick');
  }

  function expectReadOnly(tree: ReactNode) {
    expect(allElements(tree).some((node) => node.type === 'input')).toBe(false);
    expect(textContent(tree)).not.toMatch(/纠正新用户标记|登记已领取|确认登记/);
  }

  function expectClaim(tree: ReactNode) {
    expectReadOnly(tree);
    expect(textContent(tree)).toContain('试用资格已领取');
    expect(textContent(tree)).toContain('首次领取时间2026-05-05 09:30:12');
    expect(textContent(tree)).toContain('经办管理员客服甲');
    expect(textContent(tree)).toContain('核验手机号+8613800000021');
  }

  it('每次打开现查，503 明报并可重试，领后换号不改变首次记录及只读抽屉', async () => {
    const get = vi
      .spyOn(adminApi, 'getUser')
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValueOnce({ user: { ...eligible, name: '新昵称' } })
      .mockResolvedValue({ user: { ...claimed, phoneNumber: '+8613900000000' } });
    const { render } = await loaded(user);
    const modal = () => dialog(render(), 'user-trial-title');
    expect(get).not.toHaveBeenCalled();
    fire(button(menu(render), '新用户试用'), 'onClick');
    expect(textContent(modal())).toContain('正在读取');
    await flush();
    expect(textContent(modal())).toContain(unavailable.message);
    expect(textContent(modal())).not.toContain('无资格');
    expectReadOnly(modal());
    fire(button(modal(), '重试'), 'onClick');
    modal();
    await flush();
    expect(textContent(modal())).toContain('昵称新昵称');
    expect(textContent(modal())).toContain('展示 IDM10126');
    expect(textContent(modal())).toContain('当前手机号+8613800000021（已验证）');
    expect(textContent(modal())).not.toContain('首次领取时间');
    fire(button(modal(), '关闭'), 'onClick');
    render();
    fire(button(menu(render), '新用户试用'), 'onClick');
    modal();
    await flush();
    expectClaim(modal());
    expect(textContent(modal())).toContain('当前手机号+8613900000000');
    cancelDialog(modal());
    render();
    fire(button(menu(render), '查看详情'), 'onClick');
    render();
    await flush();
    expectClaim(dialog(render(), 'user-detail-title'));
    expect(get.mock.calls).toEqual(Array(4).fill([user.userId]));
  });

  it.each([
    [null, '未绑定'],
    [user.phoneNumber, '未验证'],
  ])('%s 不能登记，但可双向纠正标记，关闭提醒的偏好始终不变', async (phoneNumber, state) => {
    const detail = { ...eligible, phoneNumber, phoneNumberVerified: false };
    const { modal } = await openTrial(detail);
    const setFlag = vi
      .spyOn(adminApi, 'setUserTrialFlag')
      .mockResolvedValueOnce({
        user: {
          ...detail,
          trial: { ...detail.trial, status: 'ineligible', isNewUser: false, claim: null },
        },
      })
      .mockResolvedValueOnce({ user: detail });
    expect(textContent(modal())).toContain(state);
    expect(textContent(modal())).toContain('需用户先完成手机号绑定并验证');
    expect(textContent(modal())).not.toContain('登记已领取');
    fire(button(modal(), '关闭标记'), 'onClick');
    expect(textContent(modal())).toContain('关闭将取消资格');
    fire(button(modal(), '取消'), 'onClick');
    expect(setFlag).not.toHaveBeenCalled();
    fire(button(modal(), '关闭标记'), 'onClick');
    fire(button(modal(), '确认关闭'), 'onClick');
    await flush();
    expect(textContent(modal())).toContain('试用资格无资格新用户标记关提醒偏好已关闭提醒');
    expect(textContent(modal())).not.toContain('登记已领取');
    fire(button(modal(), '开启标记'), 'onClick');
    expect(textContent(modal())).toContain('开启将授予资格');
    expect(setFlag).toHaveBeenCalledOnce();
    fire(button(modal(), '确认开启'), 'onClick');
    await flush();
    expect(setFlag.mock.calls).toEqual([
      [user.userId, false],
      [user.userId, true],
    ]);
    expect(textContent(modal())).toContain('试用资格可领取新用户标记开提醒偏好已关闭提醒');
  });

  it('关闭提醒仍可登记，必须手输 11 位大陆号并二次核对，双击仅发一次', async () => {
    const { modal } = await openTrial();
    const claim = vi.spyOn(adminApi, 'claimUserTrial').mockResolvedValue({ user: claimed });
    expect(element(modal(), (node) => node.type === 'input').props.value).toBe('');
    for (const invalid of [
      '',
      '12800000000',
      '1380000002',
      '138000000211',
      '+8613800000021',
      '1380000002a',
    ]) {
      change(modal(), 'trial-phone', invalid);
      expect(button(modal(), '登记已领取').props.disabled).toBe(true);
    }
    change(modal(), 'trial-phone', '13800000021');
    fire(button(modal(), '登记已领取'), 'onClick');
    expect(textContent(modal())).toContain(`${user.name}（${user.userId}）与手机号 13800000021`);
    expect(claim).not.toHaveBeenCalled();
    const submit = button(modal(), '确认登记');
    fire(submit, 'onClick');
    fire(submit, 'onClick');
    cancelDialog(modal());
    expect(button(modal(), '关闭').props.disabled).toBe(true);
    await flush();
    expect(claim).toHaveBeenCalledExactlyOnceWith(user.userId, '13800000021');
    expectClaim(modal());
    expect(textContent(modal())).toContain('提醒偏好已关闭提醒');
    expect(textContent(modal())).not.toContain('该账号已于');
  });

  it('并发登记的 409 立即展示回执，不补发请求或宣称成功', async () => {
    const { modal, get } = await openTrial();
    vi.spyOn(adminApi, 'claimUserTrial').mockRejectedValue(
      new ApiClientError(409, 'TRIAL_ALREADY_CLAIMED', 'Already claimed', firstClaim),
    );
    confirmClaim(modal);
    await flush();
    expectClaim(modal());
    const alert = element(modal(), (node) => node.props.role === 'alert');
    expect(textContent(alert)).toBe('该账号已于 2026-05-05 09:30:12 由 客服甲 登记领取');
    expect(textContent(modal())).not.toContain('成功');
    expect(get).toHaveBeenCalledOnce();
  });

  it('改标冲突无回执时立即重查，重查失败不复用旧状态，重试后展示首次记录', async () => {
    const { modal, get } = await openTrial();
    get.mockRejectedValueOnce(unavailable).mockResolvedValueOnce({ user: claimed });
    vi.spyOn(adminApi, 'setUserTrialFlag').mockRejectedValue(
      new ApiClientError(409, 'TRIAL_ALREADY_CLAIMED', 'Already claimed'),
    );
    fire(button(modal(), '关闭标记'), 'onClick');
    fire(button(modal(), '确认关闭'), 'onClick');
    await flush();
    expectReadOnly(modal());
    expect(get).toHaveBeenCalledTimes(2);
    await flush();
    expect(textContent(modal())).toContain(unavailable.message);
    expect(textContent(modal())).not.toContain('无资格');
    fire(button(modal(), '重试'), 'onClick');
    modal();
    await flush();
    expectClaim(modal());
    expect(textContent(modal())).toContain('该账号已于 2026-05-05 09:30:12 由 客服甲 登记领取');
  });

  it('核号冲突先移除旧卡片，刷新后按新号重新核对', async () => {
    const { modal, get } = await openTrial();
    const updated = { ...eligible, phoneNumber: '+8613900000000' };
    get.mockResolvedValueOnce({ user: updated });
    const claim = vi
      .spyOn(adminApi, 'claimUserTrial')
      .mockRejectedValueOnce(new ApiClientError(409, 'TRIAL_PHONE_MISMATCH', 'Mismatch'))
      .mockResolvedValueOnce({
        user: {
          ...updated,
          trial: {
            ...eligible.trial,
            status: 'claimed',
            claim: { ...firstClaim, claimedPhoneNumber: updated.phoneNumber },
          },
        },
      });
    confirmClaim(modal);
    await flush();
    expect(textContent(modal())).toContain('手机号与账号当前已验证的号码不符');
    expect(textContent(modal())).not.toContain('13800000021');
    expect(get).toHaveBeenCalledTimes(2);
    await flush();
    expect(textContent(modal())).toContain(updated.phoneNumber);
    expect(element(modal(), (node) => node.type === 'input').props.value).toBe('');
    confirmClaim(modal, '13900000000');
    await flush();
    expect(claim.mock.calls).toEqual([
      [user.userId, '13800000021'],
      [user.userId, '13900000000'],
    ]);
    expectReadOnly(modal());
    expect(textContent(modal())).toContain('核验手机号+8613900000000');
    expect(textContent(modal())).not.toContain('不符');
  });

  it.each([
    ['TRIAL_NOT_ELIGIBLE', 'active', '已无试用资格', '试用资格无资格'],
    ['ACCOUNT_DISABLED', 'disabled', '已禁用', '账号已禁用，仅可查看'],
    ['ACCOUNT_DELETED', 'deleted', '已注销', '账号已注销，仅可查看'],
  ] as const)('%s 明报并重查，禁止按旧状态继续登记', async (code, status, error, expected) => {
    const { modal, get } = await openTrial();
    get.mockResolvedValueOnce({
      user: {
        ...eligible,
        status,
        trial:
          status === 'active'
            ? { status: 'ineligible', claim: null, isNewUser: false, reminderDismissed: false }
            : eligible.trial,
      },
    });
    vi.spyOn(adminApi, 'claimUserTrial').mockRejectedValue(new ApiClientError(409, code, code));
    confirmClaim(modal);
    await flush();
    expectReadOnly(modal());
    expect(get).toHaveBeenCalledTimes(2);
    await flush();
    expect(textContent(element(modal(), (node) => node.props.role === 'alert'))).toContain(error);
    expect(textContent(modal())).toContain(expected);
    if (status === 'active') {
      expect(textContent(modal())).toContain('开启标记');
      expect(textContent(modal())).not.toContain('登记已领取');
    } else expectReadOnly(modal());
  });

  it('读写 401 都交回会话处理，写入 503 不改变领取状态', async () => {
    const expired = new ApiClientError(401, 'ADMIN_UNAUTHORIZED', 'Expired');
    const { modal, get, render, onSessionExpired } = await openTrial();
    vi.spyOn(adminApi, 'claimUserTrial')
      .mockRejectedValueOnce(unavailable)
      .mockRejectedValueOnce(expired);
    confirmClaim(modal);
    await flush();
    expect(textContent(modal())).toContain(unavailable.message);
    expect(textContent(modal())).toContain('试用资格可领取');
    confirmClaim(modal);
    await flush();
    expect(onSessionExpired).toHaveBeenCalledOnce();
    cancelDialog(modal());
    render();
    get.mockRejectedValueOnce(expired);
    fire(button(menu(render), '新用户试用'), 'onClick');
    modal();
    await flush();
    expect(onSessionExpired).toHaveBeenCalledTimes(2);
  });
});
