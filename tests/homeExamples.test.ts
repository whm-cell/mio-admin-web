import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AdminUserItem,
  AdminUsersListResponse,
  HomeExample,
  HomeExampleCandidates,
  HomeExampleJob,
  HomeExamples,
} from '../src/types';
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
import { adminApi, CODE_LABELS } from '../src/api';
import { HomeExamplesPage } from '../src/components/HomeExamplesPage';

const updatedAt = '2026-12-01T12:00:00.000Z';
const owner: AdminUserItem = {
  userId: 'author_1',
  displayId: 'M10126',
  name: '林舟和他的动画工作室',
  phoneNumber: null,
  email: null,
  loginMethods: ['wechat'],
  status: 'active',
  createdAt: updatedAt,
};
const users: AdminUsersListResponse = {
  items: [owner],
  total: 1,
  page: 1,
  pageSize: 20,
  hasMore: false,
};
const canvas = {
  slot: 'canvas',
  revision: 9463,
  title: '海边的灯塔',
  coverUrl: 'https://assets.test/lighthouse.webp',
  sourceOwnerId: owner.userId,
  sourceOwnerName: owner.name,
  sourceProjectId: 'cb8ab56c-cbdd-4d87-9dbb-3580f370c146',
  updatedBy: 'admin-private',
  updatedAt,
} satisfies HomeExample;
const drama: HomeExample = {
  ...canvas,
  slot: 'drama',
  revision: 7,
  title: '舞台剧',
  coverUrl: null,
  sourceOwnerId: 'deleted-author',
  sourceOwnerName: null,
  sourceProjectId: 'a8af26e8-4a51-4cc2-86fb-0dc6b7787605',
};
const examples: HomeExamples = {
  slots: { canvas, drama },
  activeJobs: { canvas: null, drama: null },
};
const project = {
  projectId: '62b116cb-8276-47dd-b22a-debe5161b5ee',
  name: '河畔',
  updatedAt,
  isCurrentSourceExample: false,
};
const candidates: HomeExampleCandidates = { items: [project], nextCursor: null };
const cursor = `1796126400000001.${project.projectId}`;
const pending = {
  jobId: '77605d2b-4904-4690-a02b-db4edfd17379',
  slot: 'canvas',
  status: 'pending',
} as const;
const running: HomeExampleJob = { ...pending, status: 'running', errorCode: null };
const publishing: HomeExamples = { ...examples, activeJobs: { canvas: running, drama: null } };
const succeeded: HomeExampleJob = { ...running, status: 'succeeded' };
const replacement: HomeExample = {
  ...canvas,
  revision: canvas.revision + 1,
  title: '新示例',
  sourceProjectId: project.projectId,
  coverUrl: 'https://assets.test/river.webp',
};
const replaced: HomeExamples = { ...examples, slots: { canvas: replacement, drama } };
const homePath = '/api/v1/admin/home-examples';
const usersPath = '/api/v1/admin/users';
const projectsPath = `${usersPath}/${owner.userId}/example-candidates`;
const jobPath = `${homePath}/jobs/${pending.jobId}`;
const http = vi.fn<typeof fetch>();

function reply(...responses: unknown[]) {
  for (const data of responses) {
    http.mockResolvedValueOnce(data instanceof Response ? data : Response.json(data));
  }
}

function holdResponse() {
  let finish!: (body: unknown) => void;
  http.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = (body) => resolve(Response.json(body));
    }),
  );
  return finish;
}

const error = (status: number, code: string) => Response.json({ error: { code } }, { status });
const requests = () => http.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${url}`);
const writes = () =>
  http.mock.calls.flatMap(([url, init]) =>
    init?.body ? [{ url, method: init.method, body: JSON.parse(String(init.body)) }] : [],
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('fetch', http);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  const unexpected = requests().filter((_, i) => http.mock.results[i].value === undefined);
  http.mockReset();
  expect(unexpected).toEqual([]);
});

describe('home example HTTP contract', () => {
  it('uses admin cookies, preserves cursor and revision 0, and sends only the specified fields', async () => {
    const query = { kind: 'canvas', q: '  雪+山 & 远方  ', cursor, limit: 8 } as const;
    const input = {
      userId: owner.userId,
      projectId: project.projectId,
      expectedRevision: 0,
      title: replacement.title,
    };
    const cleared = { slot: 'drama', cleared: true, revision: drama.revision };
    reply(
      examples,
      candidates,
      candidates,
      Response.json(pending, { status: 202 }),
      running,
      cleared,
    );
    await expect(adminApi.getHomeExamples()).resolves.toEqual(examples);
    await expect(adminApi.listExampleCandidates(owner.userId, query)).resolves.toEqual(candidates);
    await adminApi.listExampleCandidates(owner.userId, { kind: 'drama', q: '  ' });
    await expect(adminApi.publishHomeExample('canvas', input)).resolves.toEqual(pending);
    await expect(adminApi.getHomeExampleJob(pending.jobId)).resolves.toEqual(running);
    await expect(adminApi.clearHomeExample('drama', drama.revision)).resolves.toEqual(cleared);

    const params = new URLSearchParams({ kind: 'canvas', q: '雪+山 & 远方', cursor, limit: '8' });
    expect(requests()).toEqual([
      `GET ${homePath}`,
      `GET ${projectsPath}?${params}`,
      `GET ${projectsPath}?kind=drama`,
      `PUT ${homePath}/canvas`,
      `GET ${jobPath}`,
      `DELETE ${homePath}/drama`,
    ]);
    expect(writes()).toEqual([
      { method: 'PUT', url: `${homePath}/canvas`, body: input },
      { method: 'DELETE', url: `${homePath}/drama`, body: { expectedRevision: drama.revision } },
    ]);
    for (const [, init] of http.mock.calls) {
      expect(init?.credentials).toBe('include');
      expect(new Headers(init?.headers).get('Content-Type')).toBe(
        init?.body ? 'application/json' : null,
      );
    }
  });

  it.each([
    [404, 'USER_NOT_FOUND'],
    [404, 'PROJECT_NOT_FOUND'],
    [409, 'PROJECT_ARCHIVED'],
    [409, 'HOME_EXAMPLE_REVISION_CONFLICT'],
    [409, 'HOME_EXAMPLE_PUBLISH_IN_PROGRESS'],
  ] as const)('keeps HTTP %i and the specific publication error %s', async (status, code) => {
    reply(error(status, code));
    expect(CODE_LABELS[code]).toMatch(/[\u4e00-\u9fff]/);
    await expect(
      adminApi.publishHomeExample('canvas', {
        userId: owner.userId,
        projectId: project.projectId,
        expectedRevision: canvas.revision,
      }),
    ).rejects.toMatchObject({ status, code, message: CODE_LABELS[code] });
  });
});

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
type Render = () => ReactNode;

async function settle(render: Render) {
  render();
  await flush();
  return render();
}

function setup() {
  const frame = new HookFrame();
  const expired = vi.fn();
  const render = () =>
    frame.render(() => createElement(HomeExamplesPage, { onSessionExpired: expired }));
  return { render, expired, unmount: () => frame.render(() => null) };
}

function card(tree: ReactNode, label: '画布示例' | '漫剧示例') {
  return element(tree, (node) => node.type === 'article' && node.props['aria-label'] === label);
}

const picker = (tree: ReactNode) => dialog(tree, 'home-example-picker-title');
const confirmation = (tree: ReactNode) => dialog(tree, 'home-example-clear-title');

function click(tree: ReactNode, label: string) {
  const action = button(tree, label);
  expect(action.props.disabled).not.toBe(true);
  fire(action, 'onClick');
}

function change(tree: ReactNode, label: string, value: string) {
  fire(
    element(tree, (node) => node.type === 'input' && node.props['aria-label'] === label),
    'onChange',
    { target: { value } },
  );
}

function userOption(tree: ReactNode, name = owner.name) {
  return element(
    tree,
    (node) => node.type === 'button' && node.props['aria-label'] === `选择 ${name}`,
  );
}

function radio(tree: ReactNode, id = project.projectId) {
  return element(tree, (node) => node.props.type === 'radio' && node.props.value === id);
}

async function chooseReplacement(render: Render) {
  reply(users, candidates);
  click(card(render(), '画布示例'), '更换项目');
  fire(userOption(await settle(render)), 'onClick');
  fire(radio(await settle(render)), 'onChange');
  return picker(render());
}

describe('HomeExamplesPage', () => {
  it('opens the operations navigation item and renders just two previews without audit data', async () => {
    vi.stubGlobal('window', { location: { search: '?nav=home-examples' } });
    reply(
      {
        admin: {
          id: '1',
          username: '运营员',
          isSuperAdmin: false,
          createdAt: updatedAt,
          updatedAt,
        },
      },
      examples,
    );
    const frame = new HookFrame();
    const render = () => frame.render(() => createElement(App));
    await settle(render);
    const tree = await settle(render);
    const nav = element(tree, (node) => node.type === 'nav');
    expect(textContent(nav)).toMatch(/运营.*首页示例.*运维/);
    expect(button(nav, '首页示例').props['aria-current']).toBe('page');
    expect(requests()).toEqual(['GET /api/v1/admin/auth/me', `GET ${homePath}`]);

    const section = element(tree, (node) => node.props['aria-label'] === '首页示例');
    expect(allElements(section).filter((node) => node.type === 'article')).toHaveLength(2);
    const first = card(section, '画布示例');
    const second = card(section, '漫剧示例');
    expect(element(first, (node) => node.type === 'img').props.src).toBe(canvas.coverUrl);
    for (const title of [canvas.title, owner.name]) {
      const label = element(first, (node) => node.props.title === title);
      expect(textContent(label)).toBe(title);
      expect(label.props.className).toContain('truncate');
    }
    expect(textContent(second)).toContain(drama.title);
    expect(textContent(second)).toContain('作者已注销');
    expect(allElements(second).some((node) => node.type === 'img')).toBe(false);
    for (const value of [
      canvas.sourceProjectId,
      drama.sourceProjectId,
      canvas.sourceOwnerId,
      drama.sourceOwnerId,
      canvas.updatedBy,
      String(canvas.revision),
      canvas.updatedAt,
    ]) {
      expect(textContent(section)).not.toContain(value);
    }
  });

  it('keeps the original preview until the new job succeeds and its own slot reloads', async () => {
    reply(examples);
    const { render } = setup();
    await settle(render);
    const selection = await chooseReplacement(render);
    change(selection, '示例标题', '  新示例  ');
    const confirm = button(picker(render()), '确定');
    expect(confirm.props.disabled).toBe(false);
    reply(Response.json(pending, { status: 202 }), { ...running, status: 'pending' }, running);
    fire(confirm, 'onClick');
    fire(confirm, 'onClick');
    expect(writes()).toEqual([
      {
        method: 'PUT',
        url: `${homePath}/canvas`,
        body: {
          userId: owner.userId,
          projectId: project.projectId,
          title: replacement.title,
          expectedRevision: canvas.revision,
        },
      },
    ]);
    await settle(render);
    await flush();
    const during = card(render(), '画布示例');
    expect(textContent(during)).toContain('发布中');
    expect(textContent(during)).toContain(canvas.title);
    expect(textContent(during)).not.toContain(replacement.title);
    expect(element(during, (node) => node.type === 'img').props.src).toBe(canvas.coverUrl);
    expect(button(during, '更换项目').props.disabled).toBe(true);
    expect(button(during, '取消示例').props.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(textContent(card(render(), '画布示例'))).toContain(canvas.title);
    expect(requests().slice(-2)).toEqual([`GET ${jobPath}`, `GET ${jobPath}`]);

    reply(succeeded);
    const finishRefresh = holdResponse();
    await vi.advanceTimersByTimeAsync(1500);
    const refreshing = card(render(), '画布示例');
    expect(textContent(refreshing)).toContain('正在刷新');
    expect(textContent(refreshing)).toContain(canvas.title);
    expect(requests().slice(-2)).toEqual([`GET ${jobPath}`, `GET ${homePath}`]);

    // The outstanding canvas read still contains a drama that is cleared in the meantime.
    click(card(render(), '漫剧示例'), '取消示例');
    reply({ slot: 'drama', cleared: true, revision: drama.revision });
    click(confirmation(render()), '确认取消');
    await settle(render);
    expect(textContent(card(render(), '漫剧示例'))).not.toContain(drama.title);
    finishRefresh(replaced);
    const updated = await settle(render);
    const current = card(updated, '画布示例');
    expect(textContent(current)).toContain(replacement.title);
    expect(textContent(current)).not.toContain(canvas.title);
    expect(element(current, (node) => node.type === 'img').props.src).toBe(replacement.coverUrl);
    expect(button(current, '更换项目').props.disabled).toBe(false);
    expect(textContent(card(updated, '漫剧示例'))).toContain('指定项目');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('restores unfinished jobs, retries the failed read explicitly and surfaces an actual job failure', async () => {
    reply(error(503, 'ADMIN_UNAVAILABLE'), publishing, error(503, 'ADMIN_UNAVAILABLE'));
    const { render } = setup();
    const failed = await settle(render);
    expect(textContent(failed)).toContain(CODE_LABELS.ADMIN_UNAVAILABLE);
    click(failed, '重试');
    await settle(render);
    await flush();
    const paused = card(render(), '画布示例');
    expect(textContent(paused)).toContain(canvas.title);
    expect(textContent(paused)).toContain(CODE_LABELS.ADMIN_UNAVAILABLE);
    expect(button(paused, '取消示例').props.disabled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    reply({ ...running, status: 'failed', errorCode: 'HOME_EXAMPLE_COPY_FAILED' });
    click(paused, '重试');
    const tree = await settle(render);
    expect(requests()).toEqual([
      `GET ${homePath}`,
      `GET ${homePath}`,
      `GET ${jobPath}`,
      `GET ${jobPath}`,
    ]);
    const original = card(tree, '画布示例');
    expect(textContent(original)).toContain(canvas.title);
    expect(textContent(original)).toContain(CODE_LABELS.HOME_EXAMPLE_COPY_FAILED);
    expect(button(original, '更换项目').props.disabled).toBe(false);
    expect(textContent(card(tree, '漫剧示例'))).not.toContain(CODE_LABELS.HOME_EXAMPLE_COPY_FAILED);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('retries only the failed slot read after success and stops polling on unmount', async () => {
    const secondJob = { ...running, jobId: '9d10697d-e499-4d89-94df-7ec63b30c360' };
    reply(publishing, succeeded, error(503, 'ADMIN_UNAVAILABLE'));
    const { render, unmount } = setup();
    await settle(render);
    await flush();
    const paused = card(await settle(render), '画布示例');
    expect(textContent(paused)).toContain(canvas.title);
    expect(textContent(paused)).toContain(CODE_LABELS.ADMIN_UNAVAILABLE);

    reply({ ...replaced, activeJobs: { canvas: secondJob, drama: null } }, secondJob);
    click(paused, '重试');
    const reloaded = card(await settle(render), '画布示例');
    await flush();
    expect(textContent(reloaded)).toContain(replacement.title);
    expect(textContent(reloaded)).toContain('发布中');
    expect(requests()).toEqual([
      `GET ${homePath}`,
      `GET ${jobPath}`,
      `GET ${homePath}`,
      `GET ${homePath}`,
      `GET ${homePath}/jobs/${secondJob.jobId}`,
    ]);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the selection on an archived project, then resolves a version conflict without replaying the write', async () => {
    reply(examples);
    const { render } = setup();
    await settle(render);
    const selection = await chooseReplacement(render);
    reply(error(409, 'PROJECT_ARCHIVED'));
    click(selection, '确定');
    const failed = await settle(render);
    expect(textContent(picker(failed))).toContain(CODE_LABELS.PROJECT_ARCHIVED);
    expect(radio(failed).props.checked).toBe(true);
    expect(textContent(card(failed, '画布示例'))).toContain(canvas.title);

    reply(error(409, 'HOME_EXAMPLE_REVISION_CONFLICT'));
    const complete = holdResponse();
    click(picker(failed), '确定');
    const conflict = await settle(render);
    expect(allElements(conflict).some((node) => node.props.role === 'dialog')).toBe(false);
    expect(textContent(card(conflict, '画布示例'))).toContain(canvas.title);
    complete(replaced);
    const updated = card(await settle(render), '画布示例');
    expect(textContent(updated)).toContain(CODE_LABELS.HOME_EXAMPLE_REVISION_CONFLICT);
    expect(textContent(updated)).toContain(replacement.title);
    expect(requests().slice(-3)).toEqual([
      `PUT ${homePath}/canvas`,
      `PUT ${homePath}/canvas`,
      `GET ${homePath}`,
    ]);
    expect(writes()).toHaveLength(2);
  });

  it('requires confirmation before clearing, preserves a failed deletion and sends the actual revision once per attempt', async () => {
    reply(examples);
    const { render } = setup();
    await settle(render);
    click(card(render(), '画布示例'), '取消示例');
    const first = confirmation(render());
    expect(textContent(first)).toContain(canvas.title);
    click(first, '取消');
    expect(textContent(card(render(), '画布示例'))).toContain(canvas.title);
    expect(writes()).toEqual([]);

    click(card(render(), '画布示例'), '取消示例');
    const confirm = button(confirmation(render()), '确认取消');
    reply(error(503, 'ADMIN_UNAVAILABLE'));
    fire(confirm, 'onClick');
    fire(confirm, 'onClick');
    const failed = await settle(render);
    expect(textContent(confirmation(failed))).toContain(CODE_LABELS.ADMIN_UNAVAILABLE);
    expect(textContent(card(failed, '画布示例'))).toContain(canvas.title);
    expect(writes()).toHaveLength(1);

    reply({ slot: 'canvas', cleared: true, revision: canvas.revision });
    click(confirmation(failed), '确认取消');
    const cleared = await settle(render);
    const request = {
      method: 'DELETE',
      url: `${homePath}/canvas`,
      body: { expectedRevision: canvas.revision },
    };
    expect(writes()).toEqual([request, request]);
    const empty = textContent(card(cleared, '画布示例'));
    expect(empty).toContain('指定项目');
    expect(empty).not.toContain('取消示例');
    expect(empty).not.toContain(canvas.title);
    expect(textContent(card(cleared, '漫剧示例'))).toContain(drama.title);
  });

  it('reconciles a clear performed by another admin without repeating DELETE', async () => {
    reply(examples, error(404, 'HOME_EXAMPLE_NOT_CONFIGURED'), {
      ...examples,
      slots: { canvas: null, drama },
    });
    const { render } = setup();
    await settle(render);
    click(card(render(), '画布示例'), '取消示例');
    click(confirmation(render()), '确认取消');
    const refreshing = await settle(render);
    expect(textContent(card(refreshing, '画布示例'))).toContain(canvas.title);
    const updated = card(await settle(render), '画布示例');
    expect(textContent(updated)).toContain(CODE_LABELS.HOME_EXAMPLE_NOT_CONFIGURED);
    expect(textContent(updated)).not.toContain(canvas.title);
    expect(button(updated, '指定项目').props.disabled).toBe(false);
    expect(requests()).toEqual([`GET ${homePath}`, `DELETE ${homePath}/canvas`, `GET ${homePath}`]);
  });
});

describe('administrator session expiry', () => {
  it.each([
    ['initial read', []],
    ['poll', [publishing]],
    ['slot refresh', [publishing, succeeded]],
  ] as const)('ends the session on a 401 from %s', async (_, initialResponses) => {
    reply(...initialResponses, error(401, 'UNAUTHORIZED'));
    const { render, expired } = setup();
    for (let i = 0; i <= initialResponses.length; i++) await settle(render);
    expect(expired).toHaveBeenCalledOnce();
    expect(http).toHaveBeenCalledTimes(initialResponses.length + 1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['clear', 'publish'])('ends the session on a 401 during %s', async (action) => {
    reply(examples);
    const { render, expired } = setup();
    await settle(render);
    if (action === 'clear') {
      click(card(render(), '画布示例'), '取消示例');
      reply(error(401, 'UNAUTHORIZED'));
      click(confirmation(render()), '确认取消');
    } else {
      const selection = await chooseReplacement(render);
      reply(error(401, 'UNAUTHORIZED'));
      click(selection, '确定');
    }
    const tree = await settle(render);
    expect(expired).toHaveBeenCalledOnce();
    expect(writes()).toHaveLength(1);
    expect(textContent(card(tree, '画布示例'))).toContain(canvas.title);
  });

  it.each(['users', 'candidates'])('ends the session on a 401 while listing %s', async (stage) => {
    reply(examples);
    const { render, expired } = setup();
    await settle(render);
    click(card(render(), '画布示例'), '更换项目');
    if (stage === 'candidates') {
      reply(users);
      fire(userOption(await settle(render)), 'onClick');
    }
    reply(error(401, stage === 'users' ? 'ADMIN_UNAUTHORIZED' : 'UNAUTHORIZED'));
    await settle(render);
    expect(expired).toHaveBeenCalledOnce();
    expect(writes()).toHaveLength(0);
  });
});

describe('HomeExamplePickerModal', () => {
  it('paginates a debounced user search and ignores old results when changing the author', async () => {
    const deleted = { ...owner, name: '林林', userId: 'gone', status: 'deleted' };
    const second = { ...owner, name: '林琪', userId: 'author_2', displayId: 'M10127' };
    const pageTwo = { ...users, total: 22, page: 2, items: [owner, second] };
    reply(examples);
    const { render } = setup();
    await settle(render);
    const staleUsers = holdResponse();
    click(card(render(), '画布示例'), '更换项目');
    change(picker(render()), '搜索用户', '  林  ');
    render();
    await vi.advanceTimersByTimeAsync(299);
    expect(requests()).toEqual([`GET ${homePath}`, `GET ${usersPath}?page=1&pageSize=20`]);
    reply({ ...users, total: 22, hasMore: true, items: [deleted] });
    await vi.advanceTimersByTimeAsync(1);
    await settle(render);
    staleUsers(users);
    const first = picker(await settle(render));
    expect(userOption(first, deleted.name).props.disabled).toBe(true);
    expect(textContent(first)).not.toContain(owner.name);
    expect(button(first, '上一页').props.disabled).toBe(true);

    reply(pageTwo);
    click(first, '下一页');
    const people = picker(await settle(render));
    expect(button(people, '下一页').props.disabled).toBe(true);
    const staleProjects = holdResponse();
    fire(userOption(people), 'onClick');
    const loading = picker(render());
    expect(button(loading, '确定').props.disabled).toBe(true);
    reply(pageTwo);
    click(loading, '重新选人');
    const back = picker(await settle(render));
    expect(element(back, (node) => node.props.type === 'search').props.value).toBe('林');
    reply({ items: [{ ...project, name: '另一位作者的项目' }], nextCursor: null });
    fire(userOption(back, second.name), 'onClick');
    await settle(render);
    staleProjects(candidates);
    const current = picker(await settle(render));
    expect(textContent(current)).toContain('另一位作者的项目');
    expect(textContent(current)).not.toContain(project.name);
    const query = `${usersPath}?q=${encodeURIComponent('林')}`;
    expect(requests().slice(2)).toEqual([
      `GET ${query}&page=1&pageSize=20`,
      `GET ${query}&page=2&pageSize=20`,
      `GET ${projectsPath}?kind=canvas`,
      `GET ${query}&page=2&pageSize=20`,
      `GET ${usersPath}/${second.userId}/example-candidates?kind=canvas`,
    ]);
    click(current, '取消');
    expect(textContent(card(render(), '画布示例'))).toContain(canvas.title);
    expect(writes()).toEqual([]);
  });

  it('allows one project, resets selection on search and forwards the exact cursor in both directions', async () => {
    const old = {
      ...project,
      projectId: canvas.sourceProjectId,
      name: canvas.title,
      isCurrentSourceExample: true,
    };
    const firstPage = { ...candidates, nextCursor: cursor };
    reply(examples, users, { items: [old, project], nextCursor: null });
    const { render } = setup();
    await settle(render);
    click(card(render(), '画布示例'), '更换项目');
    fire(userOption(await settle(render)), 'onClick');
    const choose = picker(await settle(render));
    expect(textContent(choose)).toContain('当前示例');
    expect(button(choose, '确定').props.disabled).toBe(true);
    fire(radio(choose, old.projectId), 'onChange');
    change(render(), '示例标题', '上一项的标题');
    fire(radio(render()), 'onChange');
    const selected = picker(render());
    expect(radio(selected, old.projectId).props.checked).toBe(false);
    expect(radio(selected).props.checked).toBe(true);
    expect(element(selected, (node) => node.props['aria-label'] === '示例标题').props.value).toBe(
      '',
    );
    change(selected, '示例标题', '😀'.repeat(101));
    expect(button(render(), '确定').props.disabled).toBe(true);
    change(render(), '示例标题', '😀'.repeat(100));
    expect(button(render(), '确定').props.disabled).toBe(false);

    change(render(), '搜索项目', '  河  ');
    const editing = picker(render());
    expect(button(editing, '确定').props.disabled).toBe(true);
    reply(firstPage, { items: [{ ...old, name: '河灯' }], nextCursor: null }, firstPage);
    fire(
      element(editing, (node) => node.type === 'form'),
      'onSubmit',
      { preventDefault() {} },
    );
    const filtered = picker(await settle(render));
    expect(radio(filtered).props.checked).toBe(false);
    expect(button(filtered, '确定').props.disabled).toBe(true);
    fire(radio(filtered), 'onChange');
    click(picker(render()), '下一页');
    const next = picker(await settle(render));
    expect(textContent(next)).toContain('河灯');
    expect(button(next, '确定').props.disabled).toBe(true);
    expect(button(next, '下一页').props.disabled).toBe(true);
    click(next, '上一页');
    const previous = picker(await settle(render));
    expect(radio(previous).props.checked).toBe(false);
    expect(button(previous, '上一页').props.disabled).toBe(true);
    const query = `GET ${projectsPath}?kind=canvas&q=${encodeURIComponent('河')}`;
    expect(requests().slice(-3)).toEqual([query, `${query}&cursor=${cursor}`, query]);
    expect(writes()).toEqual([]);
  });

  it('retries candidate loading and publishes to an empty drama slot with revision zero and no blank title', async () => {
    const empty = { ...examples, slots: { canvas, drama: null } };
    const published = {
      ...drama,
      title: project.name,
      sourceProjectId: project.projectId,
      sourceOwnerId: owner.userId,
      sourceOwnerName: owner.name,
    };
    reply(empty, users, error(503, 'ADMIN_UNAVAILABLE'), candidates);
    const { render } = setup();
    await settle(render);
    click(card(render(), '漫剧示例'), '指定项目');
    fire(userOption(await settle(render)), 'onClick');
    const failed = picker(await settle(render));
    expect(textContent(failed)).toContain(CODE_LABELS.ADMIN_UNAVAILABLE);
    click(failed, '重试');
    fire(radio(await settle(render)), 'onChange');
    change(render(), '示例标题', '   ');
    reply(
      Response.json({ ...pending, slot: 'drama' }, { status: 202 }),
      { ...succeeded, slot: 'drama' },
      { ...examples, slots: { canvas, drama: published } },
    );
    click(picker(render()), '确定');
    const creating = card(await settle(render), '漫剧示例');
    expect(textContent(creating)).toContain('发布中');
    expect(textContent(creating)).not.toContain(project.name);
    expect(writes()).toEqual([
      {
        method: 'PUT',
        url: `${homePath}/drama`,
        body: { userId: owner.userId, projectId: project.projectId, expectedRevision: 0 },
      },
    ]);
    await flush();
    const tree = await settle(render);
    expect(requests().slice(2)).toEqual([
      `GET ${projectsPath}?kind=drama`,
      `GET ${projectsPath}?kind=drama`,
      `PUT ${homePath}/drama`,
      `GET ${jobPath}`,
      `GET ${homePath}`,
    ]);
    expect(textContent(card(tree, '漫剧示例'))).toContain(project.name);
    expect(textContent(card(tree, '画布示例'))).toContain(canvas.title);
  });
});
