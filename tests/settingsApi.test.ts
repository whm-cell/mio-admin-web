import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, adminApi } from '../src/api';
import { parseSubjectImageConcurrency } from '../src/components/DramaSettingsCard';
import type {
  CustomProviderPolicy,
  CustomProviderPolicyUpdate,
  DramaSettings,
  DramaSettingsUpdate,
  GlobalSettingsResponse,
  UpdateGlobalSettingsInput,
} from '../src/types';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('settings', () => {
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
});

describe('compute', () => {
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
