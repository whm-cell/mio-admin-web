import { useEffect, useRef, useState } from 'react';
import { ApiClientError, userAuthApi } from '../api';
import type { UserAuthMe } from '../types';

type Phase = 'guest' | 'loading' | 'visible' | 'hidden';
type Identity = { userId: string; name: string; phone: string | null };

const PHONE = /^(?:\+86)?1[3-9]\d{9}$/;

function authError(error: unknown) {
  if (!(error instanceof ApiClientError)) return '请求失败，请稍后重试';
  return error.message;
}

function TrialAccessForms({
  busy,
  onError,
  onEnter,
}: {
  busy: boolean;
  onError: (message: string | null) => void;
  onEnter: (action: () => Promise<unknown>) => void;
}) {
  const [emailMode, setEmailMode] = useState<'sign-up' | 'sign-in'>('sign-up');
  const [name, setName] = useState('试用用户');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');

  async function sendCode() {
    if (!PHONE.test(phone.trim())) {
      onError('请输入 11 位大陆手机号');
      return;
    }
    try {
      await userAuthApi.sendPhoneLoginOtp(phone.trim());
      onError(null);
    } catch (failure) {
      onError(`${authError(failure)}。正式短信发不出时，先到「全局配置」改成固定验证码。`);
    }
  }

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <form
        aria-label="邮箱登录"
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (
            password.length < 12 ||
            password.length > 128 ||
            (emailMode === 'sign-up' && name.trim().length < 1)
          ) {
            onError('昵称不能为空，密码需要 12 至 128 位');
            return;
          }
          onEnter(() =>
            emailMode === 'sign-up'
              ? userAuthApi.signUpEmail({ name: name.trim(), email: email.trim(), password })
              : userAuthApi.signInEmail({ email: email.trim(), password }),
          );
        }}
      >
        <div className="flex gap-2">
          <button type="button" onClick={() => setEmailMode('sign-up')}>
            注册
          </button>
          <button type="button" onClick={() => setEmailMode('sign-in')}>
            登录
          </button>
        </div>
        {emailMode === 'sign-up' && (
          <input
            id="trial-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-label="昵称"
            className="h-8 w-full rounded-lg border border-slate-200 px-2"
          />
        )}
        <input
          id="trial-email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-label="邮箱"
          className="h-8 w-full rounded-lg border border-slate-200 px-2"
        />
        <input
          id="trial-password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-label="密码"
          className="h-8 w-full rounded-lg border border-slate-200 px-2"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-slate-900 px-3 py-2 text-white disabled:opacity-50"
        >
          {emailMode === 'sign-up' ? '邮箱注册' : '邮箱登录'}
        </button>
      </form>
      <form
        aria-label="手机号登录"
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!/^\d{6}$/.test(code)) {
            onError('请输入 6 位验证码');
            return;
          }
          onEnter(() => userAuthApi.verifyPhoneLogin(phone.trim(), code));
        }}
      >
        <input
          id="trial-phone"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          aria-label="手机号"
          placeholder="13800000000"
          className="h-8 w-full rounded-lg border border-slate-200 px-2"
        />
        <input
          id="trial-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          aria-label="验证码"
          className="h-8 w-full rounded-lg border border-slate-200 px-2"
        />
        <button type="button" disabled={busy} onClick={() => void sendCode()}>
          发送验证码
        </button>
        <button
          type="submit"
          disabled={busy}
          className="ml-2 rounded-lg bg-slate-900 px-3 py-2 text-white disabled:opacity-50"
        >
          手机号登录
        </button>
      </form>
    </div>
  );
}

export function NewUserTrialPreview() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [offerOpen, setOfferOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const epoch = useRef(0);
  const pending = useRef(false);

  async function readEligibility(generation: number, session: UserAuthMe) {
    setPhase('loading');
    setOfferOpen(false);
    const profile = await userAuthApi.profile();
    if (generation !== epoch.current) return;
    setIdentity({
      userId: session.userId,
      name: profile.name,
      phone: profile.phoneNumber,
    });
    try {
      const eligibility = await userAuthApi.trialEligibility();
      if (generation !== epoch.current) return;
      setPhase(eligibility.isNewUser === true ? 'visible' : 'hidden');
    } catch {
      if (generation !== epoch.current) return;
      setPhase('hidden');
    }
  }

  useEffect(() => {
    const generation = ++epoch.current;
    void (async () => {
      try {
        const session = await userAuthApi.me();
        if (generation !== epoch.current) return;
        await readEligibility(generation, session);
      } catch (failure) {
        if (generation !== epoch.current) return;
        setIdentity(null);
        setPhase(failure instanceof ApiClientError && failure.status === 401 ? 'guest' : 'hidden');
      }
    })();
    return () => {
      epoch.current += 1;
    };
  }, []);

  async function enter(action: () => Promise<unknown>) {
    if (pending.current) return;
    const generation = ++epoch.current;
    pending.current = true;
    setBusy(true);
    setError(null);
    setPhase('loading');
    try {
      await action();
      if (generation !== epoch.current) return;
      const session = await userAuthApi.me();
      if (generation !== epoch.current) return;
      await readEligibility(generation, session);
    } catch (failure) {
      if (generation !== epoch.current) return;
      setIdentity(null);
      setPhase('guest');
      setError(authError(failure));
    } finally {
      if (generation === epoch.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  async function dismiss() {
    if (phase !== 'visible' || pending.current) return;
    const generation = epoch.current;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await userAuthApi.dismissTrialReminder();
      if (generation !== epoch.current) return;
      if (result.isNewUser === false) {
        setPhase('hidden');
        setOfferOpen(false);
      } else {
        setError('关闭提醒没有生效，入口仍按原状态显示');
      }
    } catch (failure) {
      if (generation !== epoch.current) return;
      setError(authError(failure));
    } finally {
      if (generation === epoch.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  async function refresh() {
    if (!identity || pending.current) return;
    const generation = epoch.current;
    pending.current = true;
    setBusy(true);
    setError(null);
    setPhase('loading');
    try {
      const eligibility = await userAuthApi.trialEligibility();
      if (generation !== epoch.current) return;
      setPhase(eligibility.isNewUser === true ? 'visible' : 'hidden');
    } catch {
      if (generation !== epoch.current) return;
      setPhase('hidden');
    } finally {
      if (generation === epoch.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  async function leave() {
    const generation = ++epoch.current;
    pending.current = false;
    setBusy(false);
    setOfferOpen(false);
    setIdentity(null);
    setPhase('guest');
    setError(null);
    try {
      await userAuthApi.signOut();
    } catch (failure) {
      if (generation !== epoch.current) return;
      setError(authError(failure));
    }
  }

  const showOffer = phase === 'guest' || phase === 'visible';

  return (
    <section
      aria-labelledby="trial-preview-title"
      className="rounded-xl border border-dashed border-indigo-200 bg-indigo-50/40 p-4 text-xs"
    >
      <h2 id="trial-preview-title" className="text-sm font-semibold text-slate-900">
        C 端试用入口走查
      </h2>
      <p className="mt-1 text-slate-600">
        这是连真实认证接口的预览。未登录直接展示入口；登录后只在资格严格为真时展示。管理员领取或本人关闭后，点「重新读取」核对。
      </p>
      <p className="mt-2 text-slate-600">
        按手机号让管理员领取前，账号须已验证手机号。纯邮箱账号查不到。正式短信发不出时，先到「全局配置」改成固定验证码。
      </p>
      {identity && (
        <p className="mt-3 text-slate-800">
          当前账号 {identity.name} · {identity.userId}
          {identity.phone ? ` · ${identity.phone}` : ' · 未绑定手机号'}
        </p>
      )}
      {phase === 'loading' && <p className="mt-3 text-slate-500">正在读取资格，入口暂时隐藏。</p>}
      {phase === 'hidden' && identity && (
        <p className="mt-3 text-slate-700">当前账号不展示试用入口。</p>
      )}
      {showOffer && (
        <button
          type="button"
          className="mt-3 rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white"
          onClick={() => setOfferOpen(true)}
        >
          免费试用 / 新用户专享
        </button>
      )}
      {offerOpen && (
        <div className="mt-3 rounded-lg bg-white p-4 shadow-sm">
          <p>扫码领取由人工完成。这里只展示说明，不发放 Key，也不扣额度。</p>
          {phase === 'visible' ? (
            <button
              type="button"
              className="mt-3 rounded-lg border border-slate-200 px-3 py-2"
              disabled={busy}
              onClick={() => void dismiss()}
            >
              不再提醒
            </button>
          ) : (
            <p className="mt-3 text-slate-500">登录后可以关闭本人的营销提醒。</p>
          )}
          <button
            type="button"
            className="mt-3 ml-2 text-slate-500"
            onClick={() => setOfferOpen(false)}
          >
            关闭说明
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-rose-700">
          {error}
        </p>
      )}
      {phase === 'guest' && (
        <TrialAccessForms busy={busy} onError={setError} onEnter={(action) => void enter(action)} />
      )}
      {identity && (
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={busy} onClick={() => void refresh()}>
            重新读取
          </button>
          <button type="button" onClick={() => void leave()}>
            退出登录
          </button>
        </div>
      )}
    </section>
  );
}
