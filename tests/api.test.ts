import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, adminApi, userAuthApi } from '../src/api';
import { parseSubjectImageConcurrency } from '../src/components/DramaSettingsCard';
import type {
  AdminDynamicSceneView,
  AdminPlatformDefaultItem,
  CustomProviderPolicy,
  CustomProviderPolicyUpdate,
  DramaSettings,
  DramaSettingsUpdate,
  GlobalSettingsResponse,
  OneLinkModelSpecItem,
  UpdateGlobalSettingsInput,
} from '../src/types';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('adminApi', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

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
          { error: { code: 'UNMAPPED_SERVER_CODE', message: 'Backend detail message' } },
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
    });
  });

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

  it('calls GET and PATCH /api/v1/admin/settings/global with typed payloads', async () => {
    const initialResponse: GlobalSettingsResponse = {
      settings: {
        auth: {
          emailPasswordEnabled: true,
          smsMode: 'live',
          smsBypassCode: null,
        },
        revision: 0,
        updatedBy: null,
        updatedAt: null,
      },
      runtime: {
        envEmailPasswordDefault: true,
        smsProviderConfigured: true,
      },
    };
    const updatePayload: UpdateGlobalSettingsInput = {
      expectedRevision: 0,
      auth: {
        emailPasswordEnabled: false,
        smsMode: 'bypass',
        smsBypassCode: '888888',
      },
    };
    const updatedResponse: GlobalSettingsResponse = {
      settings: {
        auth: updatePayload.auth,
        revision: 1,
        updatedBy: 'miioo_admin',
        updatedAt: '2026-04-01T12:00:00.000Z',
      },
      runtime: {
        envEmailPasswordDefault: true,
        smsProviderConfigured: true,
      },
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(initialResponse))
      .mockResolvedValueOnce(jsonResponse(updatedResponse));
    vi.stubGlobal('fetch', fetchMock);

    const fetched = await adminApi.getGlobalSettings();
    expect(fetched).toEqual(initialResponse);

    const [getUrl, getInit] = fetchMock.mock.calls[0]!;
    expect(getUrl).toBe('/api/v1/admin/settings/global');
    expect(getInit?.method).toBeUndefined();
    expect(getInit?.credentials).toBe('include');
    expect(new Headers(getInit?.headers).has('Content-Type')).toBe(false);

    const updated = await adminApi.updateGlobalSettings(updatePayload);
    expect(updated).toEqual(updatedResponse);

    const [patchUrl, patchInit] = fetchMock.mock.calls[1]!;
    expect(patchUrl).toBe('/api/v1/admin/settings/global');
    expect(patchInit?.method).toBe('PATCH');
    expect(patchInit?.credentials).toBe('include');
    expect(new Headers(patchInit?.headers).get('Content-Type')).toBe('application/json');
    expect(patchInit?.body).toBe(JSON.stringify(updatePayload));
  });

  it('reads and patches drama settings with the revision and concurrency on the admin endpoint', async () => {
    const initial: DramaSettings = {
      revision: 0,
      subjectImageConcurrency: 8,
      bounds: { min: 3, max: 24, default: 8 },
      updatedBy: null,
      updatedAt: null,
    };
    const payload: DramaSettingsUpdate = {
      expectedRevision: initial.revision,
      subjectImageConcurrency: 20,
    };
    const updated: DramaSettings = {
      ...initial,
      revision: 1,
      subjectImageConcurrency: payload.subjectImageConcurrency,
      updatedBy: 'admin-test',
      updatedAt: '2026-05-09T12:00:00.000Z',
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(initial))
      .mockResolvedValueOnce(jsonResponse(updated));
    vi.stubGlobal('fetch', fetchMock);

    await expect(adminApi.getDramaSettings()).resolves.toEqual(initial);
    const [getUrl, getInit] = fetchMock.mock.calls[0]!;
    expect(getUrl).toBe('/api/v1/admin/settings/drama');
    expect(getInit?.method ?? 'GET').toBe('GET');
    expect(getInit?.body).toBeUndefined();
    expect(getInit?.cache).toBe('no-store');
    expect(getInit?.credentials).toBe('include');

    await expect(adminApi.updateDramaSettings(payload)).resolves.toEqual(updated);
    const [patchUrl, patchInit] = fetchMock.mock.calls[1]!;
    expect(patchUrl).toBe('/api/v1/admin/settings/drama');
    expect(patchInit?.method).toBe('PATCH');
    expect(patchInit?.body).toBe(JSON.stringify(payload));
    expect(patchInit?.credentials).toBe('include');
    expect(new Headers(patchInit?.headers).get('Content-Type')).toBe('application/json');
  });

  it('surfaces a stale drama revision and an invalid concurrency as API errors', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: { code: 'SETTINGS_CONFLICT' } }, 409))
      .mockResolvedValueOnce(jsonResponse({ error: { code: 'ADMIN_INPUT_INVALID' } }, 400));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      adminApi.updateDramaSettings({ expectedRevision: 2, subjectImageConcurrency: 7 }),
    ).rejects.toMatchObject({ status: 409, code: 'SETTINGS_CONFLICT' });
    await expect(
      adminApi.updateDramaSettings({ expectedRevision: 3, subjectImageConcurrency: 2.5 }),
    ).rejects.toMatchObject({ status: 400, code: 'ADMIN_INPUT_INVALID' });
  });

  it('reads and patches the custom provider policy with the admin session and exact revision', async () => {
    const path = '/api/v1/admin/settings/custom-providers';
    const initial: CustomProviderPolicy = {
      enabled: false,
      allowLoopback: false,
      revision: 0,
      updatedBy: null,
      updatedAt: null,
    };
    const update: CustomProviderPolicyUpdate = { expectedRevision: 0, enabled: true };
    const saved: CustomProviderPolicy = {
      enabled: true,
      allowLoopback: false,
      revision: 1,
      updatedBy: 'fixture-admin',
      updatedAt: '2026-12-10T00:00:00Z',
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(initial))
      .mockResolvedValueOnce(jsonResponse(saved));
    vi.stubGlobal('fetch', fetchMock);

    await expect(adminApi.getCustomProviderPolicy()).resolves.toEqual(initial);
    await expect(adminApi.updateCustomProviderPolicy(update)).resolves.toEqual(saved);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      path,
      expect.objectContaining({
        cache: 'no-store',
        credentials: 'include',
      }),
    );
    expect(fetchMock.mock.calls[0]?.[1]?.method ?? 'GET').toBe('GET');
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      path,
      expect.objectContaining({
        method: 'PATCH',
        credentials: 'include',
        body: JSON.stringify(update),
      }),
    );
    expect(new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get('Content-Type')).toBe(
      'application/json',
    );
  });

  it.each([true, false])('passes through a loopback setting of %s', async (allowLoopback) => {
    const update: CustomProviderPolicyUpdate = {
      expectedRevision: 1,
      enabled: true,
      allowLoopback,
    };
    const saved: CustomProviderPolicy = {
      enabled: true,
      allowLoopback,
      revision: 2,
      updatedBy: 'fixture-admin',
      updatedAt: '2026-12-10T00:00:00Z',
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(saved));
    vi.stubGlobal('fetch', fetchMock);

    await expect(adminApi.updateCustomProviderPolicy(update)).resolves.toEqual(saved);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/admin/settings/custom-providers',
      expect.objectContaining({
        method: 'PATCH',
        credentials: 'include',
        body: JSON.stringify(update),
      }),
    );
  });

  it('maps 409 SETTINGS_CONFLICT to localized ApiClientError', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            code: 'SETTINGS_CONFLICT',
            message: 'Settings revision conflict',
          },
        },
        409,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const err = await adminApi
      .updateGlobalSettings({
        expectedRevision: 2,
        auth: {
          emailPasswordEnabled: true,
          smsMode: 'disabled',
          smsBypassCode: null,
        },
      })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiClientError);
    expect(err).toMatchObject({
      status: 409,
      code: 'SETTINGS_CONFLICT',
      message: '全局配置已被其他操作更新，请刷新最新配置后再保存',
    });
  });

  it('calls compute worker observability and dynamic limit endpoints with accurate paths and payloads', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          now: '2026-04-01T00:00:00.000Z',
          instances: { online: 1, stale: 0, offline: 0, unseen: 0 },
          aggregate: {
            usage: { total: 1, encode: 1, probe: 0 },
            applied: { total: 2, encode: 1, probe: 1 },
            hard: { total: 4, encode: 2, probe: 2 },
            waiting: { total: 0, encode: 0, probe: 0 },
            heldResources: 0,
          },
          outbox: { transcode: 0, media: 0, total: 0 },
          broker: { ready: null, unacknowledged: null },
          peaks: [],
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ workers: [], total: 0, offset: 0 }))
      .mockResolvedValueOnce(
        jsonResponse({
          instanceId: 'worker-a.1',
          status: 'unseen',
          bootId: null,
          observedAt: null,
          receivedAt: null,
          ageMs: null,
          clockUncertain: false,
          gap: null,
          draining: false,
          snapshot: null,
          desired: null,
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ executions: [] }))
      .mockResolvedValueOnce(
        jsonResponse({
          executionId: '550e8400-e29b-41d4-a716-446655440001',
          instanceId: 'worker-a.1',
          bootId: '550e8400-e29b-41d4-a716-446655440009',
          protocol: 'media',
          jobId: '550e8400-e29b-41d4-a716-446655440000',
          attemptId: '550e8400-e29b-41d4-a716-446655440002',
          inspectionId: null,
          resource: 'encode',
          slots: 1,
          state: 'active',
          uncertain: false,
          queuedAt: null,
          acquiredAt: '2026-04-01T00:00:00.000Z',
          endedAt: null,
          lastAt: '2026-04-01T00:00:02.000Z',
          businessState: 'running',
          businessStage: 'encode',
          timeline: [],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          since: '2026-04-01T00:00:00.000Z',
          until: '2026-04-01T01:00:00.000Z',
          points: [],
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ changes: [] }))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            commandId: '550e8400-e29b-41d4-a716-446655440099',
            revision: 3,
            requestedAt: '2026-04-01T00:00:05.000Z',
            limits: { total: 0, encode: 0, probe: 0 },
            status: 'pending',
          },
          202,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    await adminApi.getComputeSummary();
    await adminApi.listComputeWorkers({ limit: 32, offset: 0 });
    await adminApi.getComputeWorker('worker-a.1');
    await adminApi.listComputeExecutions({
      instanceId: 'worker-a.1',
      jobId: '550e8400-e29b-41d4-a716-446655440000',
      state: 'active',
      limit: 25,
    });
    await adminApi.getComputeExecution('550e8400-e29b-41d4-a716-446655440001');
    await adminApi.getComputeHistory({
      instanceId: 'worker-a.1',
      since: '2026-04-01T00:00:00.000Z',
      until: '2026-04-01T01:00:00.000Z',
      limit: 120,
    });
    await adminApi.listComputeLimits({ instanceId: 'worker-a.1', limit: 20 });
    const putRes = await adminApi.updateComputeWorkerLimits('worker-a.1', {
      expectedRevision: 2,
      total: 0,
      encode: 0,
      probe: 0,
    });

    expect(putRes.status).toBe('pending');
    expect(putRes.revision).toBe(3);

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/admin/compute/summary');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/admin/compute/workers?limit=32&offset=0');
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/api/v1/admin/compute/workers/worker-a.1');
    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      '/api/v1/admin/compute/executions?instanceId=worker-a.1&jobId=550e8400-e29b-41d4-a716-446655440000&state=active&limit=25',
    );
    expect(fetchMock.mock.calls[4]?.[0]).toBe(
      '/api/v1/admin/compute/executions/550e8400-e29b-41d4-a716-446655440001',
    );
    expect(fetchMock.mock.calls[5]?.[0]).toBe(
      '/api/v1/admin/compute/history?instanceId=worker-a.1&since=2026-04-01T00%3A00%3A00.000Z&until=2026-04-01T01%3A00%3A00.000Z&limit=120',
    );
    expect(fetchMock.mock.calls[6]?.[0]).toBe(
      '/api/v1/admin/compute/limits?instanceId=worker-a.1&limit=20',
    );
    const [putUrl, putInit] = fetchMock.mock.calls[7]!;
    expect(putUrl).toBe('/api/v1/admin/compute/workers/worker-a.1/limits');
    expect(putInit?.method).toBe('PUT');
    expect(putInit?.credentials).toBe('include');
    expect(new Headers(putInit?.headers).get('Content-Type')).toBe('application/json');
    expect(putInit?.body).toBe(
      JSON.stringify({ expectedRevision: 2, total: 0, encode: 0, probe: 0 }),
    );
  });

  it('maps compute worker error codes including 503 COMPUTE_OPS_UNAVAILABLE and 409 WORKER_REVISION_CONFLICT', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'COMPUTE_OPS_UNAVAILABLE', message: 'Unavailable' } }, 503),
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'WORKER_REVISION_CONFLICT', message: 'Conflict' } }, 409),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(adminApi.getComputeSummary()).rejects.toMatchObject({
      status: 503,
      code: 'COMPUTE_OPS_UNAVAILABLE',
      message: '后端未启用计算 Worker 观测或计算观测服务暂不可用',
    });

    await expect(
      adminApi.updateComputeWorkerLimits('worker-a', {
        expectedRevision: 1,
        total: 2,
        encode: 1,
        probe: 1,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'WORKER_REVISION_CONFLICT',
      message: '其他操作员已更新该实例的配置修订，请刷新最新配置后重填',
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
      eligibleModelIds: ['internal-edit', 'masked-edit-fallback'],
      modelStates: [],
      updatedBy: 'admin',
      updatedAt: '2026-12-07T00:00:00.000Z',
    };
    const updated = {
      ...sceneItem,
      revision: 2,
      eligibleModelIds: ['internal-edit', 'masked-edit-fallback', 'masked-edit-new'],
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

  it('looks up, claims and updates a new-user benefit with the admin session', async () => {
    const account = {
      userId: 'user/1',
      nickname: '核对昵称',
      phone: '13800000000',
      isNewUser: false,
      claimedAt: '2026-12-14T06:00:00.000Z',
      claimedBy: { userId: 'admin-1', nickname: 'benefit-admin' },
    };
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => jsonResponse(account));
    vi.stubGlobal('fetch', fetchMock);
    await adminApi.lookupNewUserBenefit('13800000000');
    await adminApi.claimNewUserBenefit('user/1', '13800000000', 'claim-key_1');
    await adminApi.setNewUserBenefitFlag('user/1', true);
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET'])).toEqual([
      ['/api/v1/admin/new-user-benefits/lookup?phone=13800000000', 'GET'],
      ['/api/v1/admin/new-user-benefits/user%2F1/claim', 'POST'],
      ['/api/v1/admin/new-user-benefits/user%2F1', 'PATCH'],
    ]);
    const claim = fetchMock.mock.calls[1]?.[1];
    expect(claim?.credentials).toBe('include');
    expect(claim?.body).toBe(JSON.stringify({ expectedPhone: '13800000000' }));
    expect(new Headers(claim?.headers).get('Idempotency-Key')).toBe('claim-key_1');
    expect(new Headers(claim?.headers).get('Content-Type')).toBe('application/json');
    expect(fetchMock.mock.calls[2]?.[1]?.body).toBe(JSON.stringify({ isNewUser: true }));
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: { code: 'TRIAL_NOT_CLAIMABLE' } }, 409));
    await expect(
      adminApi.claimNewUserBenefit('user/1', '13800000000', 'other-key'),
    ).rejects.toMatchObject({
      status: 409,
      code: 'TRIAL_NOT_CLAIMABLE',
      message: '该账号不是新用户且没有领取记录，不能补记',
    });
  });
});

describe('userAuthApi trial preview', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('registers, signs in, reads eligibility and dismisses with an empty body', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await userAuthApi.signUpEmail({
      name: '试用用户',
      email: 'trial@example.test',
      password: 'preview-password-42',
    });
    await userAuthApi.signInEmail({
      email: 'trial@example.test',
      password: 'preview-password-42',
    });
    fetchMock.mockImplementationOnce(async () => jsonResponse({ isNewUser: true }));
    await expect(userAuthApi.trialEligibility()).resolves.toEqual({ isNewUser: true });
    fetchMock.mockImplementationOnce(async () => jsonResponse({ isNewUser: false }));
    await expect(userAuthApi.dismissTrialReminder()).resolves.toEqual({ isNewUser: false });
    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET', init?.body]),
    ).toEqual([
      [
        '/api/auth/sign-up/email',
        'POST',
        JSON.stringify({
          name: '试用用户',
          email: 'trial@example.test',
          password: 'preview-password-42',
        }),
      ],
      [
        '/api/auth/sign-in/email',
        'POST',
        JSON.stringify({ email: 'trial@example.test', password: 'preview-password-42' }),
      ],
      ['/api/v1/me/trial-eligibility', 'GET', undefined],
      ['/api/v1/me/trial-reminder/dismiss', 'POST', '{}'],
    ]);
    for (const [, init] of fetchMock.mock.calls) expect(init?.credentials).toBe('include');
  });
});

describe('drama concurrency input', () => {
  it('accepts integers at both server bounds and rejects fractions and out-of-range values', () => {
    const bounds = { min: 5, max: 23, default: 9 };
    expect(parseSubjectImageConcurrency('5', bounds)).toBe(5);
    expect(parseSubjectImageConcurrency('23', bounds)).toBe(23);
    expect(parseSubjectImageConcurrency('4', bounds)).toBeNull();
    expect(parseSubjectImageConcurrency('24', bounds)).toBeNull();
    expect(parseSubjectImageConcurrency('7.5', bounds)).toBeNull();
  });

  it('keeps an empty draft distinct from an allowed zero', () => {
    const bounds = { min: 0, max: 6, default: 2 };
    expect(parseSubjectImageConcurrency('', bounds)).toBeNull();
    expect(parseSubjectImageConcurrency('0', bounds)).toBe(0);
  });
});
