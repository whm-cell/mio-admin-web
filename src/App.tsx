import {
  Activity,
  AudioLines,
  Bell,
  Blocks,
  CloudDownload,
  Cpu,
  History,
  PanelsTopLeft,
  KeyRound,
  LogOut,
  PlusSquare,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  UserCog,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ComponentProps } from 'react';
import { adminApi } from './api';
import { AnnouncementsPage } from './components/AnnouncementsPage';
import { useModelWorkspaceStore } from './components/modelWorkspaceStore';
import { AccountSettingsPage } from './components/AccountSettingsPage';
import { ComputeWorkersPage } from './components/ComputeWorkersPage';
import { DynamicModelsPage } from './components/DynamicModelsPage';
import { GlobalSettingsPage } from './components/GlobalSettingsPage';
import { HomeExamplesPage } from './components/HomeExamplesPage';
import { LoginPage } from './components/LoginPage';
import { ManualModelsPage } from './components/ManualModelsPage';
import { MonitoringPage } from './components/MonitoringPage';
import { OneLinkAuthSandboxPage } from './components/OneLinkAuthSandboxPage';
import { OneLinkModelsPage } from './components/OneLinkModelsPage';
import { RevisionsPage } from './components/RevisionsPage';
import { TemplatesPage } from './components/TemplatesPage';
import { UsersPage } from './components/UsersPage';
import { VoiceLibraryPage } from './components/VoiceLibraryPage';
import type { AdminAccount } from './types';

export type ModelNavKey =
  'models-dynamic' | 'models-onelink' | 'models-manual' | 'models-templates' | 'models-voices';

export type NavKey =
  | ModelNavKey
  | 'users'
  | 'announcements'
  | 'home-examples'
  | 'monitoring'
  | 'workers'
  | 'revisions'
  | 'settings'
  | 'onelink-sandbox'
  | 'account';

interface NavEntry {
  key: NavKey;
  label: string;
  title?: string;
  icon: LucideIcon;
}

interface NavGroup {
  label: string;
  items: readonly NavEntry[];
}

const MODEL_NAV_ITEMS: readonly NavEntry[] = [
  { key: 'models-dynamic', label: '动态模型', icon: Sparkles },
  { key: 'models-onelink', label: '基础模型', icon: CloudDownload },
  { key: 'models-manual', label: '手动模型', icon: PlusSquare },
  { key: 'models-templates', label: '快捷模板', icon: Blocks },
  { key: 'models-voices', label: '音色库', icon: AudioLines },
];

const NAV_GROUPS: readonly NavGroup[] = [
  { label: '模型', items: MODEL_NAV_ITEMS },
  {
    label: '运营',
    items: [
      { key: 'users', label: '人员管理', icon: Users },
      { key: 'announcements', label: '系统通知', icon: Bell },
      { key: 'home-examples', label: '首页示例', icon: PanelsTopLeft },
    ],
  },
  {
    label: '运维',
    items: [
      { key: 'monitoring', label: '运行监控', icon: Activity },
      { key: 'workers', label: '计算 Worker', icon: Cpu },
      { key: 'revisions', label: '变更与回滚', icon: History },
    ],
  },
  {
    label: '系统',
    items: [
      { key: 'settings', label: '全局配置', icon: SlidersHorizontal },
      {
        key: 'onelink-sandbox',
        label: '万联验证沙箱',
        title: '万联单点登录联调验证',
        icon: KeyRound,
      },
    ],
  },
];

const ACCOUNT_NAV_ITEM: NavEntry = {
  key: 'account',
  label: '管理员账号',
  title: '管理员账号设置',
  icon: UserCog,
};

const ALL_NAV_ITEMS: readonly NavEntry[] = [
  ...NAV_GROUPS.flatMap((group) => group.items),
  ACCOUNT_NAV_ITEM,
];
const NAV_KEYS = new Set<string>(ALL_NAV_ITEMS.map((item) => item.key));
const MODEL_NAV_KEYS = new Set<string>(MODEL_NAV_ITEMS.map((item) => item.key));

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
  const modelWorkspace = useModelWorkspaceStore();
  const { reset: resetModelWorkspace, invalidateModels, invalidateDynamicScenes } = modelWorkspace;
  const [admin, setAdmin] = useState<AdminAccount | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeNav, setActiveNav] = useState<NavKey>(() =>
    resolveInitialNav(window.location.search),
  );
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
    const url = new URL(window.location.href);
    url.searchParams.set('nav', next);
    url.searchParams.delete('onelink_result');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  };

  const openRevisionsFor = (targetId: string, tab: 'routes' | 'audits' = 'routes') => {
    setRevisions({ initialRawModelId: targetId, initialTab: tab });
    handleSelectNav('revisions');
  };

  const handleRouteRolledBack = useCallback(() => {
    invalidateModels();
    invalidateDynamicScenes();
  }, [invalidateModels, invalidateDynamicScenes]);

  const clearSession = useCallback(() => {
    resetModelWorkspace();
    setAdmin(null);
  }, [resetModelWorkspace]);

  const handleLogout = async () => {
    await adminApi.logout().catch(() => {});
    clearSession();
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

  const currentNav = ALL_NAV_ITEMS.find((n) => n.key === activeNav) ?? MODEL_NAV_ITEMS[0]!;
  const isModelSectionActive = MODEL_NAV_KEYS.has(activeNav);
  const isAccountActive = activeNav === 'account';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      <aside className="w-full lg:w-56 lg:sticky lg:top-0 lg:h-dvh bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col shrink-0">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2.5 shrink-0">
          <div className="h-7 w-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="text-sm font-semibold text-slate-900 truncate">Mio Admin</span>
        </div>

        <nav aria-label="主导航" className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <div className="px-2.5 mb-1 text-[11px] font-medium text-slate-400">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = item.key === activeNav;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      title={item.title}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => handleSelectNav(item.key)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-xs transition cursor-pointer ${
                        active
                          ? 'bg-indigo-50 text-indigo-700 font-medium'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-normal'
                      }`}
                    >
                      <Icon
                        aria-hidden="true"
                        className={`h-4 w-4 shrink-0 ${
                          active ? 'text-indigo-600' : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-2.5 border-t border-slate-100 flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-label={ACCOUNT_NAV_ITEM.label}
            aria-current={isAccountActive ? 'page' : undefined}
            title={ACCOUNT_NAV_ITEM.title}
            onClick={() => handleSelectNav('account')}
            className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-left transition cursor-pointer ${
              isAccountActive
                ? 'bg-indigo-50 text-indigo-700'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <UserCog
              aria-hidden="true"
              className={`h-4 w-4 shrink-0 ${
                isAccountActive ? 'text-indigo-600' : 'text-slate-400'
              }`}
            />
            <span className="text-xs font-mono font-medium truncate">{admin.username}</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
            aria-label="退出登录"
            title="退出登录"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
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
            <DynamicModelsPage workspace={modelWorkspace} onOpenRevisions={openRevisionsFor} />
          )}
          {activeNav === 'models-onelink' && (
            <OneLinkModelsPage
              workspace={modelWorkspace}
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
              workspace={modelWorkspace}
              initialSearch={manualInitialSearch}
              onJumpToOneLink={(q) => {
                setOnelinkInitialSearch(q);
                handleSelectNav('models-onelink');
              }}
              onOpenRevisions={openRevisionsFor}
            />
          )}
          {activeNav === 'models-templates' && <TemplatesPage workspace={modelWorkspace} />}
          {activeNav === 'models-voices' && <VoiceLibraryPage onSessionExpired={clearSession} />}
          {activeNav === 'monitoring' && (
            <MonitoringPage onOpenComputeWorkers={() => handleSelectNav('workers')} />
          )}
          {activeNav === 'workers' && <ComputeWorkersPage onSessionExpired={clearSession} />}
          {activeNav === 'revisions' && (
            <RevisionsPage {...revisions} onRolledBack={handleRouteRolledBack} />
          )}
          {activeNav === 'users' && (
            <UsersPage onOpenRevisions={openRevisionsFor} onSessionExpired={clearSession} />
          )}
          {activeNav === 'announcements' && <AnnouncementsPage onSessionExpired={clearSession} />}
          {activeNav === 'home-examples' && <HomeExamplesPage onSessionExpired={clearSession} />}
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
