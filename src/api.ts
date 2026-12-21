import { CODE_LABELS } from './apiErrors';
import type {
  FormatPreviewItem,
  FormatPublishItem,
  InputFormatFetchItem,
  InputFormatsPatch,
  InputFormatTarget,
} from './inputFormatTypes';
import type { ModelAutofillResponse, ModelAutofillTarget } from './modelAutofillTypes';
import { PROVIDER_OPERATIONS } from './types';
import type {
  AdminAccount,
  AdminAnnouncement,
  AdminAnnouncementsListResponse,
  AdminAuditLog,
  AdminCatalogSummary,
  AdminDynamicSceneView,
  AdminModelItem,
  AdminOneLinkSsoView,
  AdminPlatformDefaultItem,
  AdminTrialClaim,
  AdminUserDetail,
  AdminUserItem,
  AdminUsersListResponse,
  CompleteOneLinkPayload,
  CompleteOneLinkResponse,
  ComputeExecutionDetailResponse,
  ComputeExecutionsListResponse,
  ComputeHistoryResponse,
  ComputeLimitsListResponse,
  ComputeSummaryResponse,
  ComputeWorkerExecutionState,
  ComputeWorkerView,
  ComputeWorkersListResponse,
  CustomProviderPolicy,
  CustomProviderPolicyUpdate,
  DiscoveryCandidateItem,
  MediaRoutePreview,
  DiscoveryResult,
  DramaSettings,
  DramaSettingsUpdate,
  GlobalSettingsResponse,
  HomeExampleSlot,
  HomeExampleJob,
  HomeExamples,
  HomeExampleCandidates,
  HomeExampleInput,
  MaterialAuthSettings,
  MaterialAuthSettingsUpdate,
  ModelMutationInput,
  ModelOriginSource,
  MonitoringData,
  MonitoringWindow,
  OneLinkAuthIntent,
  OneLinkModelSpecItem,
  OneLinkPendingCandidate,
  PlatformDefaultUsage,
  ProbeStatus,
  ProviderOperation,
  RegisterOneLinkSsoResponse,
  RouteImportSummary,
  RouteRevisionRecord,
  RouteTemplateItem,
  RouteTemplateUiHints,
  TemplatesListResponse,
  UpdateAdminOneLinkSsoInput,
  UpdateComputeWorkerLimitsInput,
  UpdateComputeWorkerLimitsResponse,
  UpdateGlobalSettingsInput,
  UserAuthMe,
  UserAuthProfile,
} from './types';

export { CODE_LABELS };

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly claim?: AdminTrialClaim;
  readonly detail?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    claim?: AdminTrialClaim,
    detail?: string,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.claim = claim;
    this.detail = detail;
  }
}

export function parseRouteJson(text: string): Record<string, unknown> & {
  operation: ProviderOperation;
} {
  const route: unknown = JSON.parse(text);
  if (route === null || typeof route !== 'object' || Array.isArray(route)) {
    throw new Error('路由 JSON 必须为对象');
  }
  const fields = route as Record<string, unknown>;
  const operation = PROVIDER_OPERATIONS.find((candidate) => candidate === fields.operation);
  if (!operation) throw new Error('路由 JSON 的 operation 无效');
  return { ...fields, operation };
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  decode: (response: Response) => Promise<T> = (response) => response.json(),
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`/api/v1/admin${path}`, {
    ...init,
    credentials: 'include',
    headers,
  });
  if (!response.ok) {
    let code = 'REQUEST_FAILED';
    let message = `请求失败 (HTTP ${response.status})`;
    let claim: AdminTrialClaim | undefined;
    let detail: string | undefined;
    try {
      const data = (await response.json()) as {
        error?: { code?: string; message?: unknown };
        claim?: AdminTrialClaim;
      };
      if (data?.error?.code) {
        code = data.error.code;
        const rawDetail = typeof data.error.message === 'string' ? data.error.message.trim() : '';
        if (
          code === 'ROUTE_INVALID' &&
          rawDetail &&
          rawDetail !== 'Model route specification is invalid'
        ) {
          detail = rawDetail;
          message = `${CODE_LABELS.ROUTE_INVALID}：${detail}`;
        } else {
          message = CODE_LABELS[code] ?? (rawDetail || message);
        }
        if (code === 'TRIAL_ALREADY_CLAIMED' && response.status === 409) claim = data.claim;
      }
    } catch {
      // Ignore non-JSON error body
    }
    throw new ApiClientError(response.status, code, message, claim, detail);
  }
  return decode(response);
}

export { request as adminRequest };

export const MODEL_SPECS_BATCH_LIMIT = 20;

interface TemplateInput {
  templateKey: string;
  label: string;
  description?: string;
  sortOrder?: number;
  routeTemplate: Record<string, unknown>;
  uiHints?: RouteTemplateUiHints;
}

export interface AnnouncementInput {
  title: string;
  body: string;
  enabled?: boolean;
  popup?: boolean;
  effectiveAt?: string | null;
}

export const adminApi = {
  listUsers: (
    {
      q,
      status,
      page,
      pageSize = 20,
    }: {
      q?: string;
      status?: AdminUserItem['status'];
      page: number;
      pageSize?: number;
    } = { page: 1 },
  ) => {
    const search = new URLSearchParams();
    const keyword = q?.trim();
    if (keyword) search.set('q', keyword);
    if (status) search.set('status', status);
    search.set('page', String(page));
    search.set('pageSize', String(pageSize));
    return request<AdminUsersListResponse>(`/users?${search}`);
  },

  getUser: (userId: string) =>
    request<{ user: AdminUserDetail }>(`/users/${encodeURIComponent(userId)}`),

  setUserTrialFlag: (userId: string, isNewUser: boolean) =>
    request<{ user: AdminUserDetail }>(`/users/${encodeURIComponent(userId)}/trial-flag`, {
      method: 'PATCH',
      body: JSON.stringify({ isNewUser }),
    }),

  claimUserTrial: (userId: string, phoneNumber: string) =>
    request<{ user: AdminUserDetail }>(`/users/${encodeURIComponent(userId)}/trial-claim`, {
      method: 'POST',
      body: JSON.stringify({ phoneNumber }),
    }),

  renameUser: (userId: string, name: string) =>
    request<{ user: AdminUserItem }>(`/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),

  disableUser: (userId: string) =>
    request<{ user: AdminUserItem; revokedSessions: number }>(
      `/users/${encodeURIComponent(userId)}/disable`,
      { method: 'POST', body: JSON.stringify({}) },
    ),

  enableUser: (userId: string) =>
    request<{ user: AdminUserItem; revokedSessions: number }>(
      `/users/${encodeURIComponent(userId)}/enable`,
      { method: 'POST', body: JSON.stringify({}) },
    ),

  getHomeExamples: () => request<HomeExamples>('/home-examples'),

  listExampleCandidates: (
    userId: string,
    {
      kind,
      q,
      cursor,
      limit,
    }: { kind: HomeExampleSlot; q?: string; cursor?: string; limit?: number },
  ) => {
    const params = new URLSearchParams({ kind });
    if (q?.trim()) params.set('q', q.trim());
    if (cursor !== undefined) params.set('cursor', cursor);
    if (limit !== undefined) params.set('limit', String(limit));
    return request<HomeExampleCandidates>(
      `/users/${encodeURIComponent(userId)}/example-candidates?${params}`,
    );
  },

  publishHomeExample: (slot: HomeExampleSlot, input: HomeExampleInput) =>
    request<{ jobId: string; slot: HomeExampleSlot; status: 'pending' }>(`/home-examples/${slot}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),

  getHomeExampleJob: (jobId: string) =>
    request<HomeExampleJob>(`/home-examples/jobs/${encodeURIComponent(jobId)}`),

  clearHomeExample: (slot: HomeExampleSlot, expectedRevision: number) =>
    request<{ slot: HomeExampleSlot; cleared: true; revision: number }>(`/home-examples/${slot}`, {
      method: 'DELETE',
      body: JSON.stringify({ expectedRevision }),
    }),

  listAnnouncements: (page = 1, pageSize = 10) =>
    request<AdminAnnouncementsListResponse>(`/announcements?page=${page}&pageSize=${pageSize}`),

  getAnnouncement: (id: string) =>
    request<{ announcement: AdminAnnouncement }>(`/announcements/${encodeURIComponent(id)}`),

  createAnnouncement: (payload: AnnouncementInput) =>
    request<{ announcement: AdminAnnouncement }>('/announcements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAnnouncement: (id: string, payload: Partial<AnnouncementInput>) =>
    request<{ announcement: AdminAnnouncement }>(`/announcements/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  publishAnnouncement: (id: string) =>
    request<{ announcement: AdminAnnouncement }>(
      `/announcements/${encodeURIComponent(id)}/publish`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    ),

  unpublishAnnouncement: (id: string) =>
    request<{ announcement: AdminAnnouncement }>(
      `/announcements/${encodeURIComponent(id)}/unpublish`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    ),

  deleteAnnouncement: (id: string) =>
    request<{ ok: boolean }>(`/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  me: () => request<{ admin: AdminAccount }>('/auth/me'),

  login: (username: string, password: string) =>
    request<{ admin: AdminAccount }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  logout: () =>
    request<{ ok: boolean }>('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  updateAccount: (payload: { username?: string; currentPassword?: string; newPassword?: string }) =>
    request<{ admin: AdminAccount }>('/account', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getProbeStatus: () => request<ProbeStatus>('/onelink/probe'),

  discoverOneLink: (payload: { apiKey?: string; saveKey?: boolean }) =>
    request<DiscoveryResult>('/onelink/discover', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  fetchOneLinkModelSpecs: (rawModelIds: readonly string[], signal?: AbortSignal) =>
    request<{ fetchedAt: string; items: OneLinkModelSpecItem[] }>('/onelink/model-specs', {
      method: 'POST',
      body: JSON.stringify({ rawModelIds }),
      ...(signal ? { signal } : {}),
    }),

  fetchInputFormats: (targets: readonly InputFormatTarget[], signal?: AbortSignal) =>
    request<{ items: InputFormatFetchItem[] }>('/models/fetch-input-formats', {
      method: 'POST',
      body: JSON.stringify({ targets }),
      signal,
    }),

  fetchModelAutofill: (targets: readonly ModelAutofillTarget[], signal?: AbortSignal) =>
    request<ModelAutofillResponse>('/models/autofill', {
      method: 'POST',
      body: JSON.stringify({ targets }),
      signal,
    }),

  exportInputFormats: () =>
    request<InputFormatsPatch>('/models/input-formats/export', {
      method: 'GET',
      cache: 'no-store',
    }),

  previewInputFormats: (patch: InputFormatsPatch, signal?: AbortSignal) =>
    request<{ items: FormatPreviewItem[] }>('/models/input-formats/preview', {
      method: 'POST',
      body: JSON.stringify(patch),
      signal,
    }),

  publishInputFormats: (patch: { schemaVersion: 1; items: FormatPublishItem[] }) =>
    request<RouteImportSummary>('/models/input-formats/publish', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),

  listDiscoveryCandidates: () =>
    request<{
      totalProbeModels: number;
      newCount: number;
      existingCount: number;
      ignoredCount: number;
      candidates: DiscoveryCandidateItem[];
    }>('/onelink/candidates'),

  clearProbeKey: () =>
    request<{ ok: boolean }>('/onelink/probe', {
      method: 'DELETE',
    }),

  ignoreOneLinkCandidates: (rawModelIds: string[]) =>
    request<{ ignored: number }>('/onelink/ignored', {
      method: 'POST',
      body: JSON.stringify({ rawModelIds }),
    }),

  unignoreOneLinkCandidates: (rawModelIds: string[]) =>
    request<{ removed: number }>('/onelink/ignored', {
      method: 'DELETE',
      body: JSON.stringify({ rawModelIds }),
    }),

  listDynamicModels: () =>
    request<{ items: AdminDynamicSceneView[] }>('/dynamic-models', { cache: 'no-store' }),

  updateDynamicModel: (
    sceneKey: string,
    payload: {
      expectedRevision: number;
      enabled: boolean;
      primaryModelId: string | null;
      fallbackModelIds: string[];
    },
  ) =>
    request<{ item: AdminDynamicSceneView }>(`/dynamic-models/${encodeURIComponent(sceneKey)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  importModels: (items: (ModelMutationInput & { supplierMetadata?: Record<string, unknown> })[]) =>
    request<{ imported: number; updated: number; skipped: number }>('/models/import', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),

  listModels: (
    params: {
      q?: string;
      category?: string;
      status?: string;
      visibility?: 'visible' | 'hidden';
      originSource?: ModelOriginSource;
    } = {},
  ) => {
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v) search.set(k, v);
    }
    const qs = search.toString();
    return request<{
      summary: AdminCatalogSummary;
      items: AdminModelItem[];
      platformDefaults: AdminPlatformDefaultItem[];
    }>(`/models${qs ? `?${qs}` : ''}`);
  },

  setPlatformDefault: (usage: PlatformDefaultUsage, rawModelId: string | null) =>
    request<{ platformDefaults: AdminPlatformDefaultItem[] }>('/models/defaults', {
      method: 'PUT',
      body: JSON.stringify({ usage, rawModelId }),
    }),

  createModel: (payload: ModelMutationInput) =>
    request<{ model: Record<string, unknown> }>('/models', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateModel: (payload: ModelMutationInput) =>
    request<{ model: Record<string, unknown> }>('/models', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteModel: (rawModelId: string, ignoreFutureImports = false, summary?: string) =>
    request<{ ok: boolean; rawModelId: string; deletedRoutesCount: number }>('/models', {
      method: 'DELETE',
      body: JSON.stringify({
        rawModelId,
        ignoreFutureImports,
        ...(summary ? { summary } : {}),
      }),
    }),

  previewRoute: (route: Record<string, unknown>, signal?: AbortSignal) =>
    request<MediaRoutePreview>('/routes/preview', {
      method: 'POST',
      signal,
      body: JSON.stringify({ route }),
    }),

  publishRoute: (route: Record<string, unknown>, summary?: string) =>
    request<RouteImportSummary>('/routes', {
      method: 'POST',
      body: JSON.stringify({ route, ...(summary ? { summary } : {}) }),
    }),

  publishBatchRoutes: (
    routes: unknown[],
    summary?: string,
    expectedDeclarationVersions?: readonly number[],
  ) =>
    request<RouteImportSummary>('/routes', {
      method: 'POST',
      body: JSON.stringify({
        routes,
        ...(summary ? { summary } : {}),
        expectedDeclarationVersions,
      }),
    }),

  deleteRoute: (rawModelId: string, operation: ProviderOperation, summary?: string) =>
    request<{ deleted: { id: string; declarationVersion: number; action: string } }>('/routes', {
      method: 'DELETE',
      body: JSON.stringify({ rawModelId, operation, ...(summary ? { summary } : {}) }),
    }),

  rollbackRoute: (revisionId: string, summary?: string) =>
    request<{
      revisionId: string;
      rawModelId: string;
      operation: string;
      declarationVersion: number;
      unchanged: boolean;
    }>('/routes/rollback', {
      method: 'POST',
      body: JSON.stringify({ revisionId, ...(summary ? { summary } : {}) }),
    }),

  listTemplates: () => request<TemplatesListResponse>('/templates'),

  createTemplate: (payload: TemplateInput) =>
    request<{ template: RouteTemplateItem }>('/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTemplate: (payload: TemplateInput & { id: string }) =>
    request<{ template: RouteTemplateItem }>('/templates', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteTemplate: (id: string) =>
    request<{ ok: boolean }>('/templates', {
      method: 'DELETE',
      body: JSON.stringify({ id }),
    }),

  listRevisions: (rawModelId?: string, limit = 50) => {
    const search = new URLSearchParams({ limit: String(limit) });
    if (rawModelId) search.set('rawModelId', rawModelId);
    return request<{ routeRevisions: RouteRevisionRecord[]; auditLogs: AdminAuditLog[] }>(
      `/revisions?${search.toString()}`,
    );
  },

  getMonitoring: (window: MonitoringWindow = '7d') =>
    request<MonitoringData>(`/monitoring?window=${window}`),

  getGlobalSettings: () => request<GlobalSettingsResponse>('/settings/global'),

  updateGlobalSettings: (payload: UpdateGlobalSettingsInput) =>
    request<GlobalSettingsResponse>('/settings/global', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getCustomProviderPolicy: () =>
    request<CustomProviderPolicy>('/settings/custom-providers', { cache: 'no-store' }),

  updateCustomProviderPolicy: (payload: CustomProviderPolicyUpdate) =>
    request<CustomProviderPolicy>('/settings/custom-providers', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getMaterialAuthSettings: () =>
    request<MaterialAuthSettings>('/settings/material-auth', { cache: 'no-store' }),

  updateMaterialAuthSettings: (payload: MaterialAuthSettingsUpdate) =>
    request<MaterialAuthSettings>('/settings/material-auth', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getDramaSettings: () => request<DramaSettings>('/settings/drama', { cache: 'no-store' }),

  updateDramaSettings: (payload: DramaSettingsUpdate) =>
    request<DramaSettings>('/settings/drama', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getComputeSummary: (options?: { signal?: AbortSignal }) =>
    request<ComputeSummaryResponse>('/compute/summary', {
      cache: 'no-store',
      ...(options?.signal ? { signal: options.signal } : {}),
    }),

  listComputeWorkers: (
    params: { limit?: number; offset?: number } = {},
    options?: { signal?: AbortSignal },
  ) => {
    const search = new URLSearchParams();
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    if (params.offset !== undefined) search.set('offset', String(params.offset));
    const qs = search.toString();
    return request<ComputeWorkersListResponse>(`/compute/workers${qs ? `?${qs}` : ''}`, {
      cache: 'no-store',
      ...(options?.signal ? { signal: options.signal } : {}),
    });
  },

  getComputeWorker: (instanceId: string, options?: { signal?: AbortSignal }) =>
    request<ComputeWorkerView>(`/compute/workers/${encodeURIComponent(instanceId)}`, {
      cache: 'no-store',
      ...(options?.signal ? { signal: options.signal } : {}),
    }),

  listComputeExecutions: (
    params: {
      instanceId?: string;
      jobId?: string;
      state?: ComputeWorkerExecutionState;
      limit?: number;
    } = {},
    options?: { signal?: AbortSignal },
  ) => {
    const search = new URLSearchParams();
    if (params.instanceId) search.set('instanceId', params.instanceId);
    if (params.jobId) search.set('jobId', params.jobId);
    if (params.state) search.set('state', params.state);
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    const qs = search.toString();
    return request<ComputeExecutionsListResponse>(`/compute/executions${qs ? `?${qs}` : ''}`, {
      cache: 'no-store',
      ...(options?.signal ? { signal: options.signal } : {}),
    });
  },

  getComputeExecution: (executionId: string, options?: { signal?: AbortSignal }) =>
    request<ComputeExecutionDetailResponse>(
      `/compute/executions/${encodeURIComponent(executionId)}`,
      {
        cache: 'no-store',
        ...(options?.signal ? { signal: options.signal } : {}),
      },
    ),

  getComputeHistory: (
    params: { instanceId?: string; since?: string; until?: string; limit?: number } = {},
    options?: { signal?: AbortSignal },
  ) => {
    const search = new URLSearchParams();
    if (params.instanceId) search.set('instanceId', params.instanceId);
    if (params.since) search.set('since', params.since);
    if (params.until) search.set('until', params.until);
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    const qs = search.toString();
    return request<ComputeHistoryResponse>(`/compute/history${qs ? `?${qs}` : ''}`, {
      cache: 'no-store',
      ...(options?.signal ? { signal: options.signal } : {}),
    });
  },

  listComputeLimits: (
    params: { instanceId?: string; limit?: number } = {},
    options?: { signal?: AbortSignal },
  ) => {
    const search = new URLSearchParams();
    if (params.instanceId) search.set('instanceId', params.instanceId);
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    const qs = search.toString();
    return request<ComputeLimitsListResponse>(`/compute/limits${qs ? `?${qs}` : ''}`, {
      cache: 'no-store',
      ...(options?.signal ? { signal: options.signal } : {}),
    });
  },

  updateComputeWorkerLimits: (instanceId: string, payload: UpdateComputeWorkerLimitsInput) =>
    request<UpdateComputeWorkerLimitsResponse>(
      `/compute/workers/${encodeURIComponent(instanceId)}/limits`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    ),

  getOneLinkSso: () => request<AdminOneLinkSsoView>('/onelink/sso'),

  updateOneLinkSso: (payload: UpdateAdminOneLinkSsoInput) =>
    request<AdminOneLinkSsoView>('/onelink/sso', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  registerOneLinkSso: () =>
    request<RegisterOneLinkSsoResponse>('/onelink/sso/register', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
};

async function userRequest<T>(absoluteApiPath: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(absoluteApiPath, {
    ...init,
    credentials: 'include',
    headers,
  });
  if (!response.ok) {
    let code = 'REQUEST_FAILED';
    let message = `请求失败 (HTTP ${response.status})`;
    try {
      const data = (await response.json()) as {
        error?: { code?: string; message?: string };
        code?: string;
        message?: string;
      };
      const rawCode = data?.error?.code ?? data?.code;
      const rawMessage = data?.error?.message ?? data?.message;
      if (typeof rawCode === 'string' && rawCode.trim() !== '') {
        code = rawCode;
        message =
          CODE_LABELS[code] ??
          (typeof rawMessage === 'string' && rawMessage.trim() !== '' ? rawMessage : message);
      } else if (typeof rawMessage === 'string' && rawMessage.trim() !== '') {
        message = rawMessage;
      }
    } catch {
      // Ignore non-JSON error body
    }
    throw new ApiClientError(response.status, code, message);
  }
  const text = await response.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

export const userAuthApi = {
  me: () => userRequest<UserAuthMe>('/api/v1/me'),

  profile: () => userRequest<UserAuthProfile>('/api/v1/me/profile'),

  signOut: () =>
    userRequest<unknown>('/api/auth/sign-out', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  sendPhoneLoginOtp: (phoneNumber: string) =>
    userRequest<{ status: boolean }>('/api/auth/phone-number/send-otp', {
      method: 'POST',
      body: JSON.stringify({ phoneNumber }),
    }),

  verifyPhoneLogin: (phoneNumber: string, code: string) =>
    userRequest<{ status: boolean }>('/api/auth/phone-number/verify', {
      method: 'POST',
      body: JSON.stringify({ phoneNumber, code }),
    }),

  sendPhoneBindingOtp: (phoneNumber: string) =>
    userRequest<{ status: boolean }>('/api/auth/phone-binding/send-otp', {
      method: 'POST',
      body: JSON.stringify({ phoneNumber }),
    }),

  confirmPhoneBinding: (phoneNumber: string, code: string) =>
    userRequest<{ status: boolean }>('/api/auth/phone-binding/confirm', {
      method: 'POST',
      body: JSON.stringify({ phoneNumber, code }),
    }),

  startOneLink: (intent: OneLinkAuthIntent, returnPath: string) =>
    userRequest<{ url: string }>('/api/auth/onelink/start', {
      method: 'POST',
      body: JSON.stringify({ intent, returnPath }),
    }),

  getOneLinkPending: () => userRequest<OneLinkPendingCandidate>('/api/auth/onelink/pending'),

  cancelOneLinkPending: () =>
    userRequest<{ ok: boolean }>('/api/auth/onelink/cancel', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  sendOneLinkExistingOtp: (phoneNumber: string) =>
    userRequest<{ status: boolean }>('/api/auth/onelink/existing/send-otp', {
      method: 'POST',
      body: JSON.stringify({ phoneNumber }),
    }),

  completeOneLink: (payload: CompleteOneLinkPayload) =>
    userRequest<CompleteOneLinkResponse>('/api/auth/onelink/complete', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
