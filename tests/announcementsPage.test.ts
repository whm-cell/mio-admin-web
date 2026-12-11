import { createElement } from 'react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HookFrame, button, element, fire, textContent } from './componentHarness';
import { adminApi, ApiClientError } from '../src/api';
import { AnnouncementsPage } from '../src/components/AnnouncementsPage';
import type { AdminAnnouncement } from '../src/types';

const source: AdminAnnouncement = {
  id: 'notice/1',
  title: '系统通知',
  body: '<script>alert(1)</script>\n**纯文本**',
  status: 'draft',
  enabled: true,
  popup: false,
  effectiveAt: '2026-05-01T12:34:56.789Z',
  publishedAt: null,
  createdAt: '2026-05-01T00:00:00Z',
  updatedAt: '2026-05-01T00:00:00Z',
};
const result = (page = 1) => ({ items: [source], page, pageSize: 10, hasMore: page === 1 });
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

function setup() {
  const frame = new HookFrame();
  const expired = vi.fn();
  const render = () =>
    frame.render(() => createElement(AnnouncementsPage, { onSessionExpired: expired }));
  return { render, expired };
}
function input(tree: ReactNode, id: string, value: string) {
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

describe('AnnouncementsPage', () => {
  beforeEach(() => {
    vi.spyOn(adminApi, 'listAnnouncements').mockResolvedValue(result());
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows loading, a 503 explanation and retry, and handles 401', async () => {
    vi.mocked(adminApi.listAnnouncements).mockRejectedValueOnce(
      new ApiClientError(
        503,
        'NOTIFICATIONS_UNAVAILABLE',
        '后端未启用系统通知服务或通知数据库暂不可用',
      ),
    );
    const { render, expired } = setup();
    expect(textContent(render())).toContain('正在加载');
    await flush();
    expect(textContent(render())).toContain('后端未启用系统通知服务');
    fire(button(render(), '重试'), 'onClick');
    render();
    await flush();
    expect(textContent(render())).toContain('草稿');
    expect(expired).not.toHaveBeenCalled();
    vi.mocked(adminApi.listAnnouncements).mockRejectedValueOnce(
      new ApiClientError(401, 'ADMIN_UNAUTHORIZED', '管理员登录已过期，请重新登录'),
    );
    const other = setup();
    other.render();
    await flush();
    other.render();
    expect(other.expired).toHaveBeenCalledOnce();
  });

  it('creates a draft with defaults, retains failed input and prevents duplicate submission', async () => {
    const create = vi
      .spyOn(adminApi, 'createAnnouncement')
      .mockRejectedValueOnce(
        new ApiClientError(400, 'ANNOUNCEMENT_INPUT_INVALID', '通知内容或参数不合法'),
      )
      .mockResolvedValue({ announcement: source });
    const publish = vi.spyOn(adminApi, 'publishAnnouncement');
    const { render } = setup();
    render();
    await flush();
    fire(button(render(), '新建通知'), 'onClick');
    input(render(), 'announcement-title', '😀'.repeat(200));
    input(render(), 'announcement-body', source.body);
    expect(textContent(render())).toContain('200 / 1–200');
    expect(button(render(), '保存草稿').props.disabled).toBe(false);
    const tree = render();
    submit(tree);
    submit(tree);
    await flush();
    expect(create).toHaveBeenCalledTimes(1);
    expect(textContent(render())).toContain('通知内容或参数不合法');
    expect(element(render(), (node) => node.props.id === 'announcement-body').props.value).toBe(
      source.body,
    );
    const html = renderToStaticMarkup(render());
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    submit(render());
    await flush();
    render();
    await flush();
    expect(create).toHaveBeenLastCalledWith({
      title: '😀'.repeat(200),
      body: source.body,
      enabled: true,
      popup: false,
      effectiveAt: null,
    });
    expect(publish).not.toHaveBeenCalled();
    expect(textContent(render())).not.toContain('保存草稿');
  });

  it('patches only changed fields and preserves untouched date precision', async () => {
    const update = vi
      .spyOn(adminApi, 'updateAnnouncement')
      .mockResolvedValue({ announcement: source });
    const { render } = setup();
    render();
    await flush();
    fire(button(render(), '编辑'), 'onClick');
    expect(button(render(), '保存修改').props.disabled).toBe(true);
    submit(render());
    expect(update).not.toHaveBeenCalled();
    input(render(), 'announcement-title', '修改标题');
    submit(render());
    await flush();
    expect(update).toHaveBeenCalledExactlyOnceWith(source.id, { title: '修改标题' });
  });

  it('converts local dates to ISO and allows clearing the effective date', async () => {
    const update = vi
      .spyOn(adminApi, 'updateAnnouncement')
      .mockResolvedValue({ announcement: source });
    const { render } = setup();
    render();
    await flush();
    fire(button(render(), '编辑'), 'onClick');
    const local = '2026-06-02T10:20:30.123';
    input(render(), 'announcement-effective', local);
    submit(render());
    await flush();
    expect(update).toHaveBeenLastCalledWith(source.id, {
      effectiveAt: new Date(local).toISOString(),
    });
    render();
    await flush();
    fire(button(render(), '编辑'), 'onClick');
    input(render(), 'announcement-effective', '');
    submit(render());
    await flush();
    expect(update).toHaveBeenLastCalledWith(source.id, { effectiveAt: null });
  });

  it('validates Unicode code point bounds for both fields', async () => {
    const { render } = setup();
    render();
    await flush();
    fire(button(render(), '新建通知'), 'onClick');
    input(render(), 'announcement-title', '😀'.repeat(201));
    input(render(), 'announcement-body', '文');
    expect(button(render(), '保存草稿').props.disabled).toBe(true);
    input(render(), 'announcement-title', '😀');
    input(render(), 'announcement-body', '😀'.repeat(16000));
    expect(button(render(), '保存草稿').props.disabled).toBe(false);
    input(render(), 'announcement-body', '😀'.repeat(16001));
    expect(button(render(), '保存草稿').props.disabled).toBe(true);
    input(render(), 'announcement-body', '');
    expect(button(render(), '保存草稿').props.disabled).toBe(true);
  });

  it('publishes and withdraws while keeping the list on operation failure', async () => {
    const publish = vi
      .spyOn(adminApi, 'publishAnnouncement')
      .mockRejectedValueOnce(new Error('发布失败，请重试'))
      .mockResolvedValue({ announcement: { ...source, status: 'published' } });
    const unpublish = vi
      .spyOn(adminApi, 'unpublishAnnouncement')
      .mockRejectedValueOnce(new Error('撤回失败'))
      .mockResolvedValue({ announcement: source });
    const { render } = setup();
    render();
    await flush();
    fire(button(render(), '发布'), 'onClick');
    await flush();
    expect(textContent(render())).toContain('发布失败，请重试');
    expect(textContent(render())).toContain(source.title);
    fire(button(render(), '重试'), 'onClick');
    await flush();
    expect(publish).toHaveBeenLastCalledWith(source.id);
    expect(textContent(render())).toContain('已发布');
    fire(button(render(), '撤回'), 'onClick');
    await flush();
    expect(textContent(render())).toContain('撤回失败');
    fire(button(render(), '重试'), 'onClick');
    await flush();
    expect(unpublish).toHaveBeenCalledTimes(2);
    expect(unpublish).toHaveBeenLastCalledWith(source.id);
    expect(publish).toHaveBeenCalledTimes(2);
    expect(textContent(render())).toContain('草稿');
  });

  it('requires irreversible-delete confirmation, supports cancellation and retains failures', async () => {
    const remove = vi
      .spyOn(adminApi, 'deleteAnnouncement')
      .mockRejectedValueOnce(new Error('删除失败'))
      .mockResolvedValue({ ok: true });
    const { render } = setup();
    render();
    await flush();
    fire(button(render(), '删除'), 'onClick');
    expect(textContent(render())).toContain('不可恢复');
    fire(button(render(), '取消'), 'onClick');
    expect(remove).not.toHaveBeenCalled();
    fire(button(render(), '删除'), 'onClick');
    fire(button(render(), '确认删除'), 'onClick');
    await flush();
    expect(textContent(render()).split('删除失败')).toHaveLength(2);
    const dialog = element(render(), (node) => node.props.role === 'dialog');
    fire(button(dialog, '重试'), 'onClick');
    await flush();
    expect(remove).toHaveBeenCalledWith(source.id);
    expect(textContent(render())).toContain('暂无系统通知');
  });

  it.each(['publish', 'unpublish', 'delete'] as const)(
    'handles operation 401 for %s',
    async (action) => {
      vi.mocked(adminApi.listAnnouncements).mockResolvedValue({
        ...result(),
        items: [{ ...source, status: action === 'unpublish' ? 'published' : 'draft' }],
      });
      const method =
        action === 'publish'
          ? 'publishAnnouncement'
          : action === 'unpublish'
            ? 'unpublishAnnouncement'
            : 'deleteAnnouncement';
      vi.spyOn(adminApi, method).mockRejectedValue(
        new ApiClientError(401, 'ADMIN_UNAUTHORIZED', '管理员登录已过期，请重新登录'),
      );
      const { render, expired } = setup();
      render();
      await flush();
      fire(
        button(render(), action === 'publish' ? '发布' : action === 'unpublish' ? '撤回' : '删除'),
        'onClick',
      );
      if (action === 'delete') fire(button(render(), '确认删除'), 'onClick');
      await flush();
      expect(expired).toHaveBeenCalledOnce();
      expect(textContent(render())).toContain(source.title);
      expect(textContent(render())).toContain('管理员登录已过期');
    },
  );

  it('uses server page and hasMore for simple pagination', async () => {
    vi.mocked(adminApi.listAnnouncements).mockImplementation(async (page = 1) => result(page));
    const { render } = setup();
    render();
    await flush();
    expect(button(render(), '上一页').props.disabled).toBe(true);
    fire(button(render(), '下一页'), 'onClick');
    render();
    await flush();
    expect(adminApi.listAnnouncements).toHaveBeenLastCalledWith(2);
    expect(textContent(render())).toContain('第 2 页');
    expect(button(render(), '下一页').props.disabled).toBe(true);
    fire(button(render(), '上一页'), 'onClick');
    render();
    await flush();
    expect(adminApi.listAnnouncements).toHaveBeenLastCalledWith(1);
  });
});
