import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, CODE_LABELS, adminApi } from '../src/api';
import type {
  AdminDynamicSceneView,
  AdminPlatformDefaultItem,
  OneLinkModelSpecItem,
} from '../src/types';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('admin accounts and announcements', () => {
  it('uses the user detail, rename and account control contracts with the admin session', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        jsonResponse({ user: { userId: 'User_24-AX' }, revokedSessions: 3 }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const id = 'User_24-AX';
    const path = `/api/v1/admin/users/${id}`;
    await adminApi.getUser(id);
    await adminApi.renameUser(id, '木棉');
    await expect(adminApi.disableUser(id)).resolves.toMatchObject({ revokedSessions: 3 });
    await adminApi.enableUser(id);
    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET', init?.body]),
    ).toEqual([
      [path, 'GET', undefined],
      [path, 'PATCH', JSON.stringify({ name: '木棉' })],
      [`${path}/disable`, 'POST', '{}'],
      [`${path}/enable`, 'POST', '{}'],
    ]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.credentials).toBe('include');
      if (init?.body)
        expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    }
  });

  it('sends only the requested trial change and keeps the original claim on a 409', async () => {
    const claim = {
      claimedAt: '2026-06-01T02:03:04.000Z',
      claimedByAdminId: 'admin1',
      claimedByAdminName: '经办甲',
      claimedPhoneNumber: '+8613800000021',
    };
    const flags = { isNewUser: true, reminderDismissed: true };
    const eligible = {
      user: { phoneNumberVerified: true, trial: { ...flags, status: 'eligible', claim: null } },
    };
    const claimed = {
      user: { phoneNumberVerified: true, trial: { ...flags, status: 'claimed', claim } },
    };
    const error = { code: 'TRIAL_ALREADY_CLAIMED', message: 'Already claimed', requestId: 'r1' };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(eligible))
      .mockResolvedValueOnce(jsonResponse(claimed))
      .mockResolvedValueOnce(jsonResponse({ error, claim }, 409))
      .mockResolvedValueOnce(jsonResponse({ error }, 409));
    vi.stubGlobal('fetch', fetchMock);
    const phoneNumber = '13800000021';
    const path = '/api/v1/admin/users/a%2Fb';
    await expect(adminApi.setUserTrialFlag('a/b', true)).resolves.toEqual(eligible);
    await expect(adminApi.claimUserTrial('a/b', phoneNumber)).resolves.toEqual(claimed);
    await expect(adminApi.claimUserTrial('a/b', phoneNumber)).rejects.toMatchObject({
      status: 409,
      code: error.code,
      message: '该账号已登记领取，不能重复登记或修改标记',
      claim,
    });
    await expect(adminApi.setUserTrialFlag('a/b', false)).rejects.toMatchObject({
      status: 409,
      code: error.code,
      claim: undefined,
    });
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      [`${path}/trial-flag`, 'PATCH', JSON.stringify({ isNewUser: true })],
      [`${path}/trial-claim`, 'POST', JSON.stringify({ phoneNumber })],
      [`${path}/trial-claim`, 'POST', JSON.stringify({ phoneNumber })],
      [`${path}/trial-flag`, 'PATCH', JSON.stringify({ isNewUser: false })],
    ]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.credentials).toBe('include');
      expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    }
  });

  it.each([
    ['USER_NOT_FOUND', '用户不存在', 404],
    ['ACCOUNT_DELETED', '该账号已注销，无法修改或恢复', 409],
  ] as const)(
    'localizes %s when a user changes after the list loads',
    async (code, message, status) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: { code } }, status)));
      await expect(adminApi.renameUser('User_24-AX', '木棉')).rejects.toMatchObject({
        code,
        message,
        status,
      });
    },
  );

  it('uses all seven announcement contracts with encoded IDs and exact bodies', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
      jsonResponse({
        ok: true,
        announcement: { id: 'a/b' },
        items: [],
        page: 1,
        pageSize: 10,
        hasMore: false,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await adminApi.listAnnouncements();
    await adminApi.listAnnouncements(2, 5);
    await adminApi.getAnnouncement('a/b ?');
    const payload = {
      title: '通知',
      body: '<script>纯文本</script>',
      enabled: true,
      popup: false,
      effectiveAt: null,
    };
    await adminApi.createAnnouncement(payload);
    await adminApi.updateAnnouncement('a/b ?', { title: '新标题' });
    await adminApi.publishAnnouncement('a/b ?');
    await adminApi.unpublishAnnouncement('a/b ?');
    await adminApi.deleteAnnouncement('a/b ?');
    const base = '/api/v1/admin/announcements';
    const encoded = `${base}/a%2Fb%20%3F`;
    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET', init?.body]),
    ).toEqual([
      [`${base}?page=1&pageSize=10`, 'GET', undefined],
      [`${base}?page=2&pageSize=5`, 'GET', undefined],
      [encoded, 'GET', undefined],
      [base, 'POST', JSON.stringify(payload)],
      [encoded, 'PATCH', JSON.stringify({ title: '新标题' })],
      [`${encoded}/publish`, 'POST', '{}'],
      [`${encoded}/unpublish`, 'POST', '{}'],
      [encoded, 'DELETE', undefined],
    ]);
    for (const [, init] of fetchMock.mock.calls) expect(init?.credentials).toBe('include');
    expect(new Headers(fetchMock.mock.calls[7]?.[1]?.headers).has('Content-Type')).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it.each([
    ['NOTIFICATIONS_UNAVAILABLE', '后端未启用系统通知服务或通知数据库暂不可用', 503],
    ['ANNOUNCEMENT_NOT_FOUND', '未找到目标系统通知，可能已被删除', 404],
    [
      'ANNOUNCEMENT_INPUT_INVALID',
      '通知内容或参数不合法，请检查标题（1–200 字）、正文（1–16000 字）与生效时间',
      400,
    ],
  ])('localizes announcement error %s', async (code, message, status) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ error: { code } }, Number(status))),
    );
    await expect(adminApi.listAnnouncements()).rejects.toMatchObject({ code, message, status });
  });

  it('sends credentials: include and sets Content-Type: application/json when body is present', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          admin: {
            id: 'a1',
            username: 'miioo_admin',
            isSuperAdmin: true,
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          admin: {
            id: 'a1',
            username: 'miioo_admin',
            isSuperAdmin: true,
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
          },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const meRes = await adminApi.me();
    expect(meRes.admin.username).toBe('miioo_admin');

    const [meUrl, meInit] = fetchMock.mock.calls[0]!;
    expect(meUrl).toBe('/api/v1/admin/auth/me');
    expect(meInit?.credentials).toBe('include');
    expect(new Headers(meInit?.headers).has('Content-Type')).toBe(false);

    await adminApi.login('miioo_admin', 'password123');
    const [loginUrl, loginInit] = fetchMock.mock.calls[1]!;
    expect(loginUrl).toBe('/api/v1/admin/auth/login');
    expect(loginInit?.method).toBe('POST');
    expect(loginInit?.credentials).toBe('include');
    expect(new Headers(loginInit?.headers).get('Content-Type')).toBe('application/json');
    expect(loginInit?.body).toBe(
      JSON.stringify({ username: 'miioo_admin', password: 'password123' }),
    );
  });
});

describe('model catalog and session errors', () => {
  it('requests exact OneLink model IDs with the admin session and returns the three spec states', async () => {
    const ids = ['Acme/Prompt-v2', 'known-missing', 'rate-limited'];
    const response = {
      fetchedAt: '2026-12-08T02:00:00Z',
      items: [
        {
          rawModelId: ids[0]!,
          status: 'ok',
          contextWindow: 128_000,
          maxOutputTokens: null,
          supportsVision: false,
          contextRange: [128_000, 256_000],
          maxOutputRange: null,
          activeChannelCount: 2,
          warnings: ['CHANNEL_LIMITS_DIVERGED', 'MAX_OUTPUT_MISSING'],
        },
        { rawModelId: ids[1]!, status: 'not_found' },
        { rawModelId: ids[2]!, status: 'failed', errorCode: 'UPSTREAM_RATE_LIMITED' },
      ] satisfies OneLinkModelSpecItem[],
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(response));
    const signal = new AbortController().signal;
    vi.stubGlobal('fetch', fetchMock);

    await expect(adminApi.fetchOneLinkModelSpecs(ids, signal)).resolves.toEqual(response);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/admin/onelink/model-specs',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        signal,
        body: JSON.stringify({ rawModelIds: ids }),
      }),
    );
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('content-type')).toBe(
      'application/json',
    );
  });

  it('maps known API error codes to localized ApiClientError messages', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: 'ADMIN_PASSWORD_MISMATCH', message: 'Wrong password' } },
          401,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'ORIGIN_DENIED', message: 'Origin blocked' } }, 403),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: 'UNMAPPED_SERVER_CODE', message: ' Backend detail message ' } },
          422,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      adminApi.updateAccount({ currentPassword: 'old', newPassword: 'new-password' }),
    ).rejects.toMatchObject({
      status: 401,
      code: 'ADMIN_PASSWORD_MISMATCH',
      message: '当前原始密码不正确',
    });

    const originErr = await adminApi.logout().catch((e: unknown) => e);
    expect(originErr).toBeInstanceOf(ApiClientError);
    expect(originErr).toMatchObject({
      status: 403,
      code: 'ORIGIN_DENIED',
    });
    expect((originErr as ApiClientError).message).toContain('MIO_ADMIN_ALLOWED_ORIGINS');

    await expect(adminApi.listTemplates()).rejects.toMatchObject({
      status: 422,
      code: 'UNMAPPED_SERVER_CODE',
      message: 'Backend detail message',
      detail: undefined,
    });
  });

  it('preserves the ROUTE_INVALID reason for route publication and template creation', async () => {
    const detail = 'maxImages must not exceed maxInputs';
    const error = { code: 'ROUTE_INVALID', message: `  ${detail}  ` };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error }, 400)),
    );
    const expected = {
      status: 400,
      code: error.code,
      message: `${CODE_LABELS.ROUTE_INVALID}：${detail}`,
      detail,
    };
    const route = { operation: 'video.generate' };
    await expect(adminApi.publishRoute(route)).rejects.toMatchObject(expected);
    await expect(adminApi.publishBatchRoutes([route])).rejects.toMatchObject(expected);
    await expect(
      adminApi.createTemplate({ templateKey: 'video', label: '视频', routeTemplate: route }),
    ).rejects.toMatchObject(expected);
  });

  it.each([
    undefined,
    '',
    '   ',
    'Model route specification is invalid',
    ' Model route specification is invalid ',
    42,
  ])(
    'keeps only the ROUTE_INVALID label for a generic, empty or non-string message (%s)',
    async (message) => {
      const error = { code: 'ROUTE_INVALID', message };
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error }, 400)));
      await expect(adminApi.publishRoute({})).rejects.toMatchObject({
        message: CODE_LABELS.ROUTE_INVALID,
        detail: undefined,
      });
    },
  );

  it('falls back to HTTP status error when response body is non-JSON or missing error.code', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
      .mockResolvedValueOnce(jsonResponse({ unexpected: true }, 500));
    vi.stubGlobal('fetch', fetchMock);

    await expect(adminApi.getProbeStatus()).rejects.toMatchObject({
      status: 502,
      code: 'REQUEST_FAILED',
      message: '请求失败 (HTTP 502)',
    });

    await expect(adminApi.getProbeStatus()).rejects.toMatchObject({
      status: 500,
      code: 'REQUEST_FAILED',
      message: '请求失败 (HTTP 500)',
    });
  });

  it('builds query strings accurately in listModels and listRevisions', async () => {
    const platformDefaults: AdminPlatformDefaultItem[] = [
      {
        usage: 'chat',
        rawModelId: 'sample/chat',
        modelRef: 'onelink:sample/chat',
        displayLabel: '样例对话模型',
        updatedBy: 'admin-test',
        updatedAt: '2026-12-04T00:00:00.000Z',
      },
    ];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
      jsonResponse({
        summary: {
          totalModels: 0,
          benchmarkModels: 0,
          configuredEnabled: 0,
          configuredDisabled: 0,
          pendingRoutes: 0,
          hiddenFromUsers: 0,
        },
        items: [],
        platformDefaults,
        routeRevisions: [],
        auditLogs: [],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(adminApi.listModels()).resolves.toMatchObject({ platformDefaults });
    await expect(
      adminApi.listModels({
        q: 'seedream 4',
        category: 'image',
        status: '',
        visibility: 'visible',
      }),
    ).resolves.toMatchObject({ items: [], platformDefaults });
    await adminApi.listRevisions();
    await adminApi.listRevisions('vendor/model-x', 20);

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/admin/models');
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      '/api/v1/admin/models?q=seedream+4&category=image&visibility=visible',
    );
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/api/v1/admin/revisions?limit=50');
    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      '/api/v1/admin/revisions?limit=20&rawModelId=vendor%2Fmodel-x',
    );
  });

  it('sets and clears a platform default with the exact PUT payload and returned defaults', async () => {
    const defaultEntry: AdminPlatformDefaultItem = {
      usage: 'video',
      rawModelId: 'sample/video',
      modelRef: 'onelink:sample/video',
      displayLabel: '样例视频模型',
      updatedBy: 'admin-test',
      updatedAt: '2026-12-04T00:00:00.000Z',
    };
    const configured = { platformDefaults: [defaultEntry] };
    const cleared = {
      platformDefaults: [{ ...defaultEntry, rawModelId: null, modelRef: null, displayLabel: null }],
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(configured))
      .mockResolvedValueOnce(jsonResponse(cleared));
    vi.stubGlobal('fetch', fetchMock);

    await expect(adminApi.setPlatformDefault('video', 'sample/video')).resolves.toEqual(configured);
    await expect(adminApi.setPlatformDefault('video', null)).resolves.toEqual(cleared);

    expect(fetchMock.mock.calls).toEqual(
      ['sample/video', null].map((rawModelId) => [
        '/api/v1/admin/models/defaults',
        {
          method: 'PUT',
          credentials: 'include',
          headers: new Headers({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ usage: 'video', rawModelId }),
        },
      ]),
    );
  });

  it('localizes a missing chat output limit when setting a platform default', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: 'MODEL_MAX_OUTPUT_TOKENS_REQUIRED',
              message: 'An output token limit is required.',
            },
          },
          409,
        ),
      ),
    );

    await expect(adminApi.setPlatformDefault('chat', 'sample-chat')).rejects.toMatchObject({
      status: 409,
      code: 'MODEL_MAX_OUTPUT_TOKENS_REQUIRED',
      message: '对话模型必须先配置最大输出 Token (maxOutputTokens)，才能设为平台默认',
    });
  });
});

describe('model management', () => {
  it('serializes the catalog import, create and update contracts', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ imported: 1, updated: 0, skipped: 0 }))
      .mockResolvedValueOnce(jsonResponse({ model: { rawModelId: 'fixture/manual' } }, 201))
      .mockResolvedValueOnce(jsonResponse({ model: { rawModelId: 'fixture/manual' } }));
    vi.stubGlobal('fetch', fetchMock);

    const items = [
      {
        rawModelId: 'fixture/import',
        category: 'image' as const,
        supplierMetadata: { description: '上游描述' },
      },
    ];
    const create = {
      rawModelId: 'fixture/manual',
      displayLabel: '新建型号',
      vendorLabel: null,
      category: 'chat' as const,
      description: null,
      callNotes: null,
    };
    const update = { rawModelId: create.rawModelId, userVisible: true };

    await adminApi.importModels(items);
    await adminApi.createModel(create);
    await adminApi.updateModel(update);

    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      ['/api/v1/admin/models/import', 'POST', JSON.stringify({ items })],
      ['/api/v1/admin/models', 'POST', JSON.stringify(create)],
      ['/api/v1/admin/models', 'PATCH', JSON.stringify(update)],
    ]);
  });

  it('localizes the visibility conflict when a model has no enabled route', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ error: { code: 'MODEL_ROUTE_REQUIRED' } }, 409)),
    );

    await expect(
      adminApi.updateModel({ rawModelId: 'fixture/manual', userVisible: true }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'MODEL_ROUTE_REQUIRED',
      message: '请先发布并启用该型号的路由，再上架',
    });
  });

  it.each([
    [
      'chat',
      'MODEL_CONTEXT_WINDOW_REQUIRED',
      '对话模型必须先配置上下文窗口 (contextWindow)，才能设为平台默认',
    ],
    ['chat', 'MODEL_HIDDEN', '模型已隐藏，请先开启白名单可见后再设为平台默认'],
    ['chat', 'MODEL_ROUTE_DISABLED', '该用途路由已停用，请先启用路由后再设为平台默认'],
    ['image', 'MODEL_USAGE_UNSUPPORTED', '该模型不支持设为当前用途的默认模型'],
    ['voice', 'ADAPTER_PENDING', '该用途路由尚未就绪，暂不能设为平台默认'],
    ['music', 'MODEL_USAGE_UNSUPPORTED', '该模型不支持设为当前用途的默认模型'],
  ] as const)(
    'shows the localized message for a %s platform default with %s',
    async (usage, code, message) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: { code } }, 409)));
      await expect(adminApi.setPlatformDefault(usage, `sample/${usage}`)).rejects.toMatchObject({
        code,
        message,
      });
    },
  );

  it('explains how to release a default before making its model unavailable', async () => {
    const code = 'PLATFORM_DEFAULT_IN_USE';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: { code } }, 409)));
    await expect(adminApi.deleteModel('sample/video')).rejects.toMatchObject({
      code,
      message: '该模型正作为平台默认模型使用，请先在顶部切换或清空平台默认后再操作',
    });
  });

  it('calls dynamic-models, OneLink ignore/unignore, and originSource filter endpoints cleanly', async () => {
    const sceneItem: AdminDynamicSceneView = {
      sceneKey: 'image.inpaint',
      label: '局部涂抹重绘',
      domain: 'image',
      requiredOperation: 'image.generate',
      consumerStatus: 'active',
      description: '带 PNG 遮罩的局部重绘专用模型与降级链',
      enabled: true,
      revision: 1,
      primaryModelId: 'internal-edit',
      fallbackModelIds: ['masked-edit-fallback'],
      modelStates: [],
      updatedBy: 'admin',
      updatedAt: '2026-12-07T00:00:00.000Z',
    };
    const updated = {
      ...sceneItem,
      revision: 2,
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ items: [sceneItem] }))
      .mockResolvedValueOnce(jsonResponse({ item: updated }))
      .mockResolvedValueOnce(jsonResponse({ ignored: 2 }))
      .mockResolvedValueOnce(jsonResponse({ removed: 1 }))
      .mockResolvedValueOnce(jsonResponse({ summary: {}, items: [], platformDefaults: [] }))
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'SCENE_BINDING_IN_USE', message: 'In use' } }, 409),
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'SCENE_NOT_FOUND', message: 'Not found' } }, 404),
      );
    vi.stubGlobal('fetch', fetchMock);

    expect((await adminApi.listDynamicModels()).items).toEqual([sceneItem]);
    expect(
      (
        await adminApi.updateDynamicModel('image.inpaint', {
          expectedRevision: 1,
          enabled: true,
          primaryModelId: sceneItem.primaryModelId,
          fallbackModelIds: sceneItem.fallbackModelIds,
        })
      ).item,
    ).toEqual(updated);
    expect(await adminApi.ignoreOneLinkCandidates(['a', 'b'])).toEqual({ ignored: 2 });
    expect(await adminApi.unignoreOneLinkCandidates(['a'])).toEqual({ removed: 1 });
    await adminApi.listModels({ originSource: 'admin-manual' });

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/admin/dynamic-models');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/admin/dynamic-models/image.inpaint');
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('PUT');
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/api/v1/admin/onelink/ignored');
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[3]?.[0]).toBe('/api/v1/admin/onelink/ignored');
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe('DELETE');
    expect(fetchMock.mock.calls[4]?.[0]).toBe('/api/v1/admin/models?originSource=admin-manual');

    await expect(adminApi.deleteModel('internal-upscale')).rejects.toMatchObject({
      status: 409,
      code: 'SCENE_BINDING_IN_USE',
      message: '该模型正被垂直业务场景绑定，请先在「动态模型配置」中解绑或替换后再操作',
    });
    await expect(
      adminApi.updateDynamicModel('unknown.scene', {
        expectedRevision: 0,
        enabled: false,
        primaryModelId: null,
        fallbackModelIds: [],
      }),
    ).rejects.toMatchObject({
      status: 404,
      code: 'SCENE_NOT_FOUND',
      message: '未找到目标垂直业务场景配置',
    });
  });
});

describe('input format endpoints', () => {
  it('uses the admin session, exact namespaced targets and versioned patch envelopes', async () => {
    const target = { rawModelId: 'org/model', operation: 'chat' as const };
    const formats = { image: ['image/png'], video: [], audio: [] };
    const source = { source: 'openai-docs', sourceVersion: 'sha256-fixture' };
    const fetched = {
      items: [
        {
          ...target,
          status: 'ok',
          suggestedFormats: formats,
          ...source,
          sourceUrl: 'https://example.org/docs',
          ignoredUpstreamFormats: ['image/gif'],
          warnings: ['UPSTREAM_FORMATS_FILTERED'],
        },
        { ...target, operation: 'audio.clone', status: 'unsupported_vendor', reason: 'No mapping' },
      ],
    };
    const patch = {
      schemaVersion: 1 as const,
      items: [
        { ...target, vendor: 'openai', driver: 'openai-chat', inputFormats: formats, ...source },
      ],
    };
    const preview = {
      items: [
        {
          ...target,
          status: 'ready_to_update',
          declarationVersion: 12,
          currentFormats: { ...formats, image: ['image/jpeg'] },
          nextFormats: formats,
        },
      ],
    };
    const publish = {
      schemaVersion: 1 as const,
      items: [{ ...patch.items[0], expectedDeclarationVersion: 12 }],
    };
    const receipt = {
      total: 1,
      inserted: 0,
      updated: 1,
      unchanged: 0,
      revisions: [{ ...target, id: 'revision', action: 'update', declarationVersion: 13 }],
    };
    const autofilled = {
      fetchedAt: '2026-12-05T05:00:00.000Z',
      items: [
        {
          ...target,
          status: 'ok',
          fields: { contextWindow: 128_000 },
          onelink: { status: 'ok' },
          officialDocs: { status: 'ok', sourceUrl: 'https://example.org', sourceVersion: 'v1' },
          warnings: [],
        },
      ],
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(fetched))
      .mockResolvedValueOnce(jsonResponse(autofilled))
      .mockResolvedValueOnce(jsonResponse(patch))
      .mockResolvedValueOnce(jsonResponse(preview))
      .mockResolvedValueOnce(jsonResponse(receipt));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const targets = [target, { ...target, operation: 'audio.clone' as const }];
    await expect(adminApi.fetchInputFormats(targets, controller.signal)).resolves.toEqual(fetched);
    const draft = {
      vendor: 'openai',
      driver: 'openai-chat',
      submitPath: '/v1/chat/completions',
      acceptsReferences: false,
    };
    const autofillTargets = [{ ...target, draft }];
    await expect(adminApi.fetchModelAutofill(autofillTargets, controller.signal)).resolves.toEqual(
      autofilled,
    );
    await expect(adminApi.exportInputFormats()).resolves.toEqual(patch);
    await expect(adminApi.previewInputFormats(patch)).resolves.toEqual(preview);
    await expect(adminApi.publishInputFormats(publish)).resolves.toEqual(receipt);
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal);
    expect(fetchMock.mock.calls[1][1]?.signal).toBe(controller.signal);
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      ['/api/v1/admin/models/fetch-input-formats', 'POST', JSON.stringify({ targets })],
      ['/api/v1/admin/models/autofill', 'POST', JSON.stringify({ targets: autofillTargets })],
      ['/api/v1/admin/models/input-formats/export', 'GET', undefined],
      ['/api/v1/admin/models/input-formats/preview', 'POST', JSON.stringify(patch)],
      ['/api/v1/admin/models/input-formats/publish', 'POST', JSON.stringify(publish)],
    ]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.credentials).toBe('include');
      if (init?.body)
        expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    }
  });
});
