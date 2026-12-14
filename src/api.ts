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
  AdminUserDetail,
  AdminUserItem,
  AdminUsersListResponse,
  Category,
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
  DiscoveryResult,
  DramaSettings,
  DramaSettingsUpdate,
  GlobalSettingsResponse,
  MaterialAuthSettings,
  MaterialAuthSettingsUpdate,
  NewUserBenefitAccount,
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

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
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

interface ModelMutationInput {
  rawModelId: string;
  displayLabel?: string | null;
  vendorLabel?: string | null;
  category?: Category | null;
  description?: string | null;
  userVisible?: boolean;
  callNotes?: string | null;
}

export const CODE_LABELS: Record<string, string> = {
  USER_NOT_FOUND: '用户不存在',
  ACCOUNT_DELETED: '该账号已注销，无法修改或恢复',
  NOTIFICATIONS_UNAVAILABLE: '后端未启用系统通知服务或通知数据库暂不可用',
  ANNOUNCEMENT_NOT_FOUND: '未找到目标系统通知，可能已被删除',
  ANNOUNCEMENT_INPUT_INVALID:
    '通知内容或参数不合法，请检查标题（1–200 字）、正文（1–16000 字）与生效时间',
  ADMIN_UNAUTHORIZED: '管理员登录已过期，请重新登录',
  ADMIN_UNAVAILABLE: '管理服务暂不可用，请稍后重试',
  MATERIAL_AUTH_UNAVAILABLE: '真人认证服务尚未就绪，请检查后端素材服务配置后刷新',
  ADMIN_INVALID_CREDENTIALS: '用户名或密码错误',
  ADMIN_PASSWORD_MISMATCH: '当前原始密码不正确',
  ADMIN_USERNAME_TAKEN: '该用户名已被占用',
  ADMIN_INPUT_INVALID: '输入参数格式不符合要求',
  MODEL_ALREADY_EXISTS: '该模型 ID 已存在于平台模型主表中',
  MODEL_NOT_FOUND: '未在平台模型主表中找到目标模型',
  MODEL_ROUTE_REQUIRED: '请先发布并启用该型号的路由，再上架',
  PLATFORM_DEFAULT_IN_USE: '该模型正作为平台默认模型使用，请先在顶部切换或清空平台默认后再操作',
  SCENE_NOT_FOUND: '未找到目标垂直业务场景配置',
  SCENE_BINDING_IN_USE: '该模型正被垂直业务场景绑定，请先在「动态模型配置」中解绑或替换后再操作',
  MODEL_CONTEXT_WINDOW_REQUIRED: '对话模型必须先配置上下文窗口 (contextWindow)，才能设为平台默认',
  MODEL_MAX_OUTPUT_TOKENS_REQUIRED:
    '对话模型必须先配置最大输出 Token (maxOutputTokens)，才能设为平台默认',
  MODEL_HIDDEN: '模型已隐藏，请先开启白名单可见后再设为平台默认',
  MODEL_USAGE_UNSUPPORTED: '该模型不支持设为当前用途的默认模型',
  MODEL_ROUTE_DISABLED: '该用途路由已停用，请先启用路由后再设为平台默认',
  ADAPTER_PENDING: '该用途路由尚未就绪，暂不能设为平台默认',
  TEMPLATE_KEY_TAKEN: '模板唯一标识 (templateKey) 已存在',
  TEMPLATE_NOT_FOUND: '未找到目标快捷模板',
  PROBE_KEY_REQUIRED: '请输入 OneLink API Key，或先保存一把常用探测 Key',
  PROBE_CREDENTIAL_UNAVAILABLE: '已保存的探测 Key 无法解密，请重新输入并保存',
  PROVIDER_KEY_INVALID: 'API Key 格式不合法（不能包含空白或掩码字符）',
  ROUTE_INVALID: '协议路由参数校验未通过，请检查驱动路径、尺寸/张数或异步配置是否合法',
  ROUTE_NOT_FOUND: '未找到目标模型路由记录',
  REVISION_NOT_FOUND: '未找到目标历史版本记录',
  REVISION_NOT_RESTORABLE: '删除类型的历史记录无路由快照，请选择上一条有效版本进行恢复',
  SETTINGS_CONFLICT: '全局配置已被其他操作更新，请刷新最新配置后再保存',
  ORIGIN_DENIED: '当前前端访问域名不在后端允许 Origin 列表内（检查 MIO_ADMIN_ALLOWED_ORIGINS）',
  COMPUTE_OPS_UNAVAILABLE: '后端未启用计算 Worker 观测或计算观测服务暂不可用',
  WORKER_NOT_FOUND: '未找到指定的计算 Worker 实例',
  WORKER_NOT_OBSERVED: '该 Worker 实例尚无遥测快照，收到心跳后可调整并发上限',
  WORKER_REVISION_CONFLICT: '其他操作员已更新该实例的配置修订，请刷新最新配置后重填',
  WORKER_HARD_LIMIT_EXCEEDED: '提交上限超过该实例的部署硬上限，请检查总槽、编码与探测上限',
  HARD_LIMIT_EXCEEDED: 'Worker 拒绝了配置：提交上限超出当前部署硬上限',
  STALE_REVISION: 'Worker 已处理更新的修订，当前调限命令已过时',
  INSTANCE_MISMATCH: 'Worker 实例身份与目标实例不一致',
  LIMITS_INVALID: 'Worker 拒绝了无效并发上限配置',
  QUERY_INVALID: '查询参数格式无效，请检查实例 ID、状态或任务 UUID',
  BODY_INVALID: '提交的调限参数格式不合法，请输入非负整数',
  ONELINK_SSO_NOT_CONFIGURED: '服务端尚未完成万联单点登录环境变量配置',
  ONELINK_REGISTER_IN_PROGRESS: '万联客户端注册正在进行中，请稍候完成后再试',
  ONELINK_SSO_UNAVAILABLE: '万联单点登录服务当前未启用或暂不可用',
  ONELINK_CLIENT_NAME_INVALID: '万联客户端名称不符合上游校验规则',
  ONELINK_CLIENT_TEMPLATE_MISSING: '万联上游缺少对应的客户端注册模板配置',
  ONELINK_REGISTER_UPSTREAM_FAILED: '调用万联客户端注册上游接口失败，请结合 traceId 排查',
  ONELINK_UNAVAILABLE: '万联登录当前未开启或暂不可用',
  ONELINK_ALREADY_BOUND: '该登录方式已绑定，暂不能完成本次操作',
  ONELINK_PENDING_NOT_FOUND: '未找到待确认的万联授权会话，或会话已过期，请重新发起',
  ONELINK_PENDING_INVALID: '待确认的万联授权凭证无效，请重新发起万联授权',
  ONELINK_PENDING_ALREADY_COMPLETED: '该次万联授权已完成处理，请刷新当前状态',
  EXISTING_PHONE_NOT_FOUND: '未找到该手机号对应的已有 Mio 账号，请更换手机号或选择创建新账号',
  SESSION_REQUIRED:
    '需要 10 分钟内的有效 C 端登录会话才能执行绑定，请重新登录后再重新发起「绑定当前 C 端账号」',
  INVALID_OTP: '验证码错误或已过期，请重新核对或再次获取',
  INVALID_INPUT: '请求参数格式不合法，请检查输入后重试',
  AUTH_UNAVAILABLE: '认证服务当前暂不可用，请稍后重试',
  ACCOUNT_DISABLED: '当前账号已被停用，无法继续登录或绑定',
  PHONE_CONFLICT: '该登录方式已绑定，暂不能完成本次操作',
  SMS_UNAVAILABLE: '短信验证码服务当前未配置或已关闭',
  SMS_RATE_LIMITED: '验证码发送过于频繁，请稍后再试',
  UNAUTHORIZED: '当前未登录或会话已失效，请先登录',
  TRIAL_PHONE_UNBOUND: '该手机号未完成验证绑定，不能确认',
  TRIAL_PHONE_MISMATCH: '手机号已变化，请重新查询',
  TRIAL_NOT_CLAIMABLE: '该账号不是新用户且没有领取记录，不能补记',
  IDEMPOTENCY_CONFLICT: '这个提交标识已用于其他账号，请重新确认',
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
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
    try {
      const data = (await response.json()) as { error?: { code?: string; message?: string } };
      if (data?.error?.code) {
        code = data.error.code;
        message = CODE_LABELS[code] ?? data.error.message ?? message;
      }
    } catch {
      // Ignore non-JSON error body
    }
    throw new ApiClientError(response.status, code, message);
  }
  return (await response.json()) as T;
}

export const MODEL_SPECS_BATCH_LIMIT = 20;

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

  publishRoute: (route: Record<string, unknown>, summary?: string) =>
    request<{
      total: number;
      inserted: number;
      updated: number;
      unchanged: number;
      revisions: { id: string; declarationVersion: number; action: string }[];
    }>('/routes', {
      method: 'POST',
      body: JSON.stringify({ route, ...(summary ? { summary } : {}) }),
    }),

  publishBatchRoutes: (
    routes: unknown[],
    summary?: string,
    expectedDeclarationVersions?: readonly number[],
  ) =>
    request<{
      total: number;
      inserted: number;
      updated: number;
      unchanged: number;
    }>('/routes', {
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

  createTemplate: (payload: {
    templateKey: string;
    label: string;
    description?: string;
    sortOrder?: number;
    routeTemplate: Record<string, unknown>;
    uiHints?: RouteTemplateUiHints;
  }) =>
    request<{ template: RouteTemplateItem }>('/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTemplate: (payload: {
    id: string;
    templateKey: string;
    label: string;
    description?: string;
    sortOrder?: number;
    routeTemplate: Record<string, unknown>;
    uiHints?: RouteTemplateUiHints;
  }) =>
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

  lookupNewUserBenefit: (phone: string) =>
    request<NewUserBenefitAccount>(`/new-user-benefits/lookup?phone=${encodeURIComponent(phone)}`),

  claimNewUserBenefit: (userId: string, expectedPhone: string, idempotencyKey: string) =>
    request<NewUserBenefitAccount>(`/new-user-benefits/${encodeURIComponent(userId)}/claim`, {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ expectedPhone }),
    }),

  setNewUserBenefitFlag: (userId: string, isNewUser: boolean) =>
    request<NewUserBenefitAccount>(`/new-user-benefits/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ isNewUser }),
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

  signUpEmail: (input: { name: string; email: string; password: string }) =>
    userRequest<unknown>('/api/auth/sign-up/email', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  signInEmail: (input: { email: string; password: string }) =>
    userRequest<unknown>('/api/auth/sign-in/email', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  trialEligibility: () => userRequest<{ isNewUser?: unknown }>('/api/v1/me/trial-eligibility'),

  dismissTrialReminder: () =>
    userRequest<{ isNewUser?: unknown }>('/api/v1/me/trial-reminder/dismiss', {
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
