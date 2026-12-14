import {
  Bell,
  Activity,
  Blocks,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  Cpu,
  Gift,
  History,
  KeyRound,
  Layers,
  LogOut,
  PlusSquare,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  UserCog,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ComponentProps } from 'react';
import { adminApi } from './api';
import { AnnouncementsPage } from './components/AnnouncementsPage';
import { AccountSettingsPage } from './components/AccountSettingsPage';
import { ComputeWorkersPage } from './components/ComputeWorkersPage';
import { DynamicModelsPage } from './components/DynamicModelsPage';
import { GlobalSettingsPage } from './components/GlobalSettingsPage';
import { LoginPage } from './components/LoginPage';
import { ManualModelsPage } from './components/ManualModelsPage';
import { MonitoringPage } from './components/MonitoringPage';
import { OneLinkAuthSandboxPage } from './components/OneLinkAuthSandboxPage';
import { OneLinkModelsPage } from './components/OneLinkModelsPage';
import { RevisionsPage } from './components/RevisionsPage';
import { TemplatesPage } from './components/TemplatesPage';
import { NewUserBenefitsPage } from './components/NewUserBenefitsPage';
import { UsersPage } from './components/UsersPage';
import type { AdminAccount } from './types';

export type ModelNavKey =
  'models-dynamic' | 'models-onelink' | 'models-manual' | 'models-templates';

export type NavKey =
  | ModelNavKey
  | 'users'
  | 'benefits'
  | 'announcements'
  | 'monitoring'
  | 'workers'
  | 'revisions'
  | 'settings'
  | 'onelink-sandbox'
  | 'account';

interface NavEntry {
  key: NavKey;
  label: string;
  subtitle: string;
  icon: typeof Layers;
}

const MODEL_SUB_ITEMS: readonly NavEntry[] = [
  { key: 'models-dynamic', label: '动态模型配置', subtitle: '', icon: Sparkles },
  { key: 'models-onelink', label: '基础模型配置', subtitle: '', icon: CloudDownload },
  { key: 'models-manual', label: '手动新增模型配置', subtitle: '', icon: PlusSquare },
  { key: 'models-templates', label: '快捷配置模板', subtitle: '', icon: Blocks },
];

const OTHER_NAV_ITEMS: readonly NavEntry[] = [
  { key: 'users', label: '人员管理', subtitle: 'C 端用户查询、改名与账号启停', icon: Users },
  { key: 'benefits', label: '新用户福利', subtitle: '按手机号核对并确认已经领取', icon: Gift },
  { key: 'announcements', label: '系统通知', subtitle: '纯文本通知草稿、发布与撤回', icon: Bell },
  {
    key: 'monitoring',
    label: '运行与中间件监控',
    subtitle: '生图/对话 + RabbitMQ & Redis 完整档',
    icon: Activity,
  },
  {
    key: 'workers',
    label: '计算 Worker',
    subtitle: 'Worker 实时并发槽位、占槽历史与动态调限',
    icon: Cpu,
  },
  {
    key: 'revisions',
    label: '变更记录与回滚',
    subtitle: '路由版本差异对比与全链路操作审计',
    icon: History,
  },
  {
    key: 'settings',
    label: '全局配置',
    subtitle: '登录认证、外部接入与运行限额',
    icon: SlidersHorizontal,
  },
  {
    key: 'onelink-sandbox',
    label: '万联登录验证沙箱',
    subtitle: 'C 端四路径同浏览器联调验证',
    icon: KeyRound,
  },
  {
    key: 'account',
    label: '管理员账号',
    subtitle: '修改用户名、密码与记住登录管理',
    icon: UserCog,
  },
];

const ALL_NAV_ITEMS: readonly NavEntry[] = [...MODEL_SUB_ITEMS, ...OTHER_NAV_ITEMS];
const NAV_KEYS = new Set<string>(ALL_NAV_ITEMS.map((item) => item.key));
const MODEL_NAV_KEYS = new Set<string>(MODEL_SUB_ITEMS.map((item) => item.key));

export function resolveInitialNav(search: string): NavKey {
  const params = new URLSearchParams(search);
  const nav = params.get('nav');
  if (nav && NAV_KEYS.has(nav)) {
    return nav as NavKey;
  }
  if (params.has('onelink_result')) {
    return 'onelink-sandbox';
  }
  return 'models-dynamic';
}

export default function App() {
  const [admin, setAdmin] = useState<AdminAccount | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeNav, setActiveNav] = useState<NavKey>(() =>
    resolveInitialNav(window.location.search),
  );
  const [modelsExpanded, setModelsExpanded] = useState(true);
  const [revisions, setRevisions] = useState<ComponentProps<typeof RevisionsPage>>();
  const [onelinkInitialSearch, setOnelinkInitialSearch] = useState('');
  const [manualInitialSearch, setManualInitialSearch] = useState('');

  useEffect(() => {
    adminApi
      .me()
      .then((res) => setAdmin(res.admin))
      .catch(() => {
        setAdmin(null);
      })
      .finally(() => setCheckingSession(false));
  }, []);

  const handleSelectNav = (next: NavKey) => {
    setActiveNav(next);
    if (next !== 'revisions' && revisions?.initialTab === 'audits') setRevisions(undefined);
    if (MODEL_NAV_KEYS.has(next)) {
      setModelsExpanded(true);
    }
    const url = new URL(window.location.href);
    url.searchParams.set('nav', next);
    url.searchParams.delete('onelink_result');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  };

  const openRevisionsFor = (targetId: string, tab: 'routes' | 'audits' = 'routes') => {
    setRevisions({ initialRawModelId: targetId, initialTab: tab });
    handleSelectNav('revisions');
  };

  const handleLogout = async () => {
    await adminApi.logout().catch(() => {});
    setAdmin(null);
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-xs text-slate-500">
        正在核验管理员会话…
      </div>
    );
  }

  if (!admin) {
    return <LoginPage onAuthenticated={(next) => setAdmin(next)} />;
  }

  const currentNav = ALL_NAV_ITEMS.find((n) => n.key === activeNav) ?? MODEL_SUB_ITEMS[0]!;
  const isModelSectionActive = MODEL_NAV_KEYS.has(activeNav);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between shrink-0">
        <div className="p-4 space-y-5">
          <div className="flex items-center gap-2.5 px-2 pt-1">
            <div className="h-9 w-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-2xs">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900">Mio Admin</div>
              <div className="text-[11px] text-slate-500">动态治理与全栈监控</div>
            </div>
          </div>

          <nav className="space-y-1">
            {/* Top-level Model Management Group */}
            <div className="space-y-1">
              <button
                type="button"
                aria-expanded={modelsExpanded}
                onClick={() => setModelsExpanded((prev) => !prev)}
                className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 transition cursor-pointer ${
                  isModelSectionActive
                    ? 'bg-slate-100/90 text-slate-900'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Layers
                    className={`h-4 w-4 shrink-0 ${
                      isModelSectionActive ? 'text-indigo-600' : 'text-slate-400'
                    }`}
                  />
                  <span className="text-xs font-semibold">模型管理</span>
                </span>
                {modelsExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                )}
              </button>

              {modelsExpanded && (
                <div className="pl-3 space-y-0.5 border-l border-slate-200 ml-4">
                  {MODEL_SUB_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = item.key === activeNav;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleSelectNav(item.key)}
                        className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2.5 transition cursor-pointer ${
                          active
                            ? 'bg-indigo-50 text-indigo-900 border border-indigo-200/70'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                        }`}
                      >
                        <Icon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            active ? 'text-indigo-600' : 'text-slate-400'
                          }`}
                        />
                        <span className="text-xs font-medium truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {OTHER_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = item.key === activeNav;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSelectNav(item.key)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl flex items-start gap-3 transition cursor-pointer ${
                    active
                      ? 'bg-indigo-50 text-indigo-900 border border-indigo-200/70'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 mt-0.5 shrink-0 ${
                      active ? 'text-indigo-600' : 'text-slate-400'
                    }`}
                  />
                  <div>
                    <div className="text-xs font-semibold">{item.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{item.subtitle}</div>
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-100 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-mono font-semibold text-slate-900 truncate">
              {admin.username}
            </div>
            <div className="text-[11px] text-slate-500">超级管理员会话</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
            title="退出登录"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 flex flex-col">
        {!isModelSectionActive && (
          <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between">
            <h1 className="text-lg font-semibold text-slate-900">{currentNav.label}</h1>
            {activeNav === 'onelink-sandbox' && (
              <div className="text-xs text-slate-500 font-mono">
                API: /api/v1/me &amp; /api/auth/*
              </div>
            )}
          </header>
        )}

        <div className="p-6 max-w-[1440px] w-full mx-auto">
          {activeNav === 'models-dynamic' && (
            <DynamicModelsPage onOpenRevisions={openRevisionsFor} />
          )}
          {activeNav === 'models-onelink' && (
            <OneLinkModelsPage
              initialSearch={onelinkInitialSearch}
              onJumpToManual={(q) => {
                setManualInitialSearch(q);
                handleSelectNav('models-manual');
              }}
              onOpenRevisions={openRevisionsFor}
            />
          )}
          {activeNav === 'models-manual' && (
            <ManualModelsPage
              initialSearch={manualInitialSearch}
              onJumpToOneLink={(q) => {
                setOnelinkInitialSearch(q);
                handleSelectNav('models-onelink');
              }}
              onOpenRevisions={openRevisionsFor}
            />
          )}
          {activeNav === 'models-templates' && <TemplatesPage />}
          {activeNav === 'monitoring' && (
            <MonitoringPage onOpenComputeWorkers={() => handleSelectNav('workers')} />
          )}
          {activeNav === 'workers' && (
            <ComputeWorkersPage onSessionExpired={() => setAdmin(null)} />
          )}
          {activeNav === 'revisions' && <RevisionsPage {...revisions} />}
          {activeNav === 'users' && (
            <UsersPage onOpenRevisions={openRevisionsFor} onSessionExpired={() => setAdmin(null)} />
          )}
          {activeNav === 'benefits' && (
            <NewUserBenefitsPage onSessionExpired={() => setAdmin(null)} />
          )}
          {activeNav === 'announcements' && (
            <AnnouncementsPage onSessionExpired={() => setAdmin(null)} />
          )}
          {activeNav === 'settings' && (
            <GlobalSettingsPage onOpenRevisions={() => handleSelectNav('revisions')} />
          )}
          {activeNav === 'onelink-sandbox' && <OneLinkAuthSandboxPage />}
          {activeNav === 'account' && (
            <AccountSettingsPage admin={admin} onAdminUpdated={(next) => setAdmin(next)} />
          )}
        </div>
      </main>
    </div>
  );
}
