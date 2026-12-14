import { useEffect, useRef, useState } from 'react';
import { adminApi, ApiClientError, CODE_LABELS } from '../api';
import type { NewUserBenefitAccount } from '../types';
import { NewUserTrialPreview } from './NewUserTrialPreview';

const NATIONAL_PHONE = /^1[3-9]\d{9}$/;
const claimedTime = new Intl.DateTimeFormat('sv-SE', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'UTC',
});

function benefitError(error: unknown) {
  if (!(error instanceof ApiClientError)) return '请求失败，请稍后重试';
  if (error.code === 'NOT_FOUND') return '没有该手机号的账号';
  if (error.code === 'QUERY_INVALID' || error.code === 'ADMIN_INPUT_INVALID') {
    return '请输入 11 位大陆手机号';
  }
  return CODE_LABELS[error.code] ?? '请求失败，请稍后重试';
}

function formatClaimedAt(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : claimedTime.format(date);
}

function BenefitAccountCard({
  account,
  canClaim,
  confirming,
  busy,
  onStartClaim,
  onCancelClaim,
  onConfirmClaim,
  onSetFlag,
}: {
  account: NewUserBenefitAccount;
  canClaim: boolean;
  confirming: boolean;
  busy: boolean;
  onStartClaim: () => void;
  onCancelClaim: () => void;
  onConfirmClaim: () => void;
  onSetFlag: (isNewUser: boolean) => void;
}) {
  return (
    <section
      aria-labelledby="benefit-account-title"
      className="rounded-xl border border-slate-200 bg-white p-5 text-xs"
    >
      <h2 id="benefit-account-title" className="text-sm font-semibold text-slate-900">
        账号核对
      </h2>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-slate-500">手机号</dt>
          <dd className="mt-1 font-medium text-slate-900">{account.phone ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-slate-500">昵称</dt>
          <dd className="mt-1 font-medium text-slate-900">{account.nickname}</dd>
        </div>
        <div>
          <dt className="text-slate-500">账号编号</dt>
          <dd className="mt-1 font-mono text-slate-900">{account.userId}</dd>
        </div>
        <div>
          <dt className="text-slate-500">标记</dt>
          <dd className="mt-1 font-medium text-slate-900">
            {account.isNewUser ? '标记：新用户' : '标记：非新用户'}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">领取</dt>
          <dd className="mt-1 font-medium text-slate-900">
            {account.claimedAt ? '领取：已领取' : '领取：尚未领取'}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">领取时间</dt>
          <dd className="mt-1 text-slate-900">
            {account.claimedAt ? formatClaimedAt(account.claimedAt) : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">处理管理员</dt>
          <dd className="mt-1 text-slate-900">{account.claimedBy?.nickname ?? '—'}</dd>
        </div>
      </dl>
      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white disabled:cursor-default disabled:bg-slate-200 disabled:text-slate-500"
          disabled={!canClaim || confirming || busy}
          onClick={onStartClaim}
        >
          已经领取
        </button>
        <button
          type="button"
          className="rounded-lg border border-slate-200 px-3 py-2 text-slate-700 disabled:cursor-default disabled:text-slate-400"
          disabled={busy || !account.isNewUser}
          onClick={() => onSetFlag(false)}
        >
          关闭新用户标记
        </button>
        <button
          type="button"
          className="rounded-lg border border-slate-200 px-3 py-2 text-slate-700 disabled:cursor-default disabled:text-slate-400"
          disabled={busy || account.isNewUser}
          onClick={() => onSetFlag(true)}
        >
          打开新用户标记
        </button>
      </div>
      {confirming && (
        <div className="mt-4 rounded-lg bg-amber-50 p-4 text-amber-950">
          <p>确认手机号 {account.phone} 已经领取。确认后标记变为假，并保留这一次领取记录。</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white disabled:opacity-50"
              disabled={busy}
              onClick={onConfirmClaim}
            >
              确认领取
            </button>
            <button
              type="button"
              className="rounded-lg border border-amber-200 px-3 py-2"
              disabled={busy}
              onClick={onCancelClaim}
            >
              取消
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export function NewUserBenefitsPage({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [phone, setPhone] = useState('');
  const [account, setAccount] = useState<NewUserBenefitAccount | null>(null);
  const [queriedPhone, setQueriedPhone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const epoch = useRef(0);
  const expired = useRef(onSessionExpired);
  useEffect(() => {
    expired.current = onSessionExpired;
  }, [onSessionExpired]);
  useEffect(
    () => () => {
      epoch.current += 1;
    },
    [],
  );

  const canClaim = Boolean(
    account &&
    account.isNewUser &&
    account.claimedAt === null &&
    account.phone === phone &&
    phone === queriedPhone,
  );

  function changePhone(value: string) {
    setPhone(value);
    if (value === queriedPhone) return;
    epoch.current += 1;
    pending.current = false;
    setBusy(false);
    setAccount(null);
    setQueriedPhone(null);
    setConfirming(false);
  }

  function reject(generation: number, failure: unknown, clearAccount: boolean) {
    if (generation !== epoch.current) return;
    if (failure instanceof ApiClientError && failure.status === 401) {
      expired.current();
      return;
    }
    if (clearAccount) {
      setAccount(null);
      setQueriedPhone(null);
      setConfirming(false);
    }
    setError(benefitError(failure));
  }

  async function search() {
    if (!NATIONAL_PHONE.test(phone)) {
      setError('请输入 11 位大陆手机号');
      return;
    }
    if (pending.current) return;
    const generation = ++epoch.current;
    pending.current = true;
    setBusy(true);
    setError(null);
    setAccount(null);
    setQueriedPhone(null);
    setConfirming(false);
    try {
      const found = await adminApi.lookupNewUserBenefit(phone);
      if (generation !== epoch.current) return;
      setAccount(found);
      setQueriedPhone(phone);
    } catch (failure) {
      reject(generation, failure, false);
    } finally {
      if (generation === epoch.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  async function claim() {
    if (!account || !canClaim || !account.phone || pending.current) return;
    const generation = epoch.current;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const saved = await adminApi.claimNewUserBenefit(
        account.userId,
        account.phone,
        crypto.randomUUID(),
      );
      if (generation !== epoch.current) return;
      setAccount(saved);
      setConfirming(false);
    } catch (failure) {
      reject(
        generation,
        failure,
        failure instanceof ApiClientError && failure.code === 'TRIAL_PHONE_MISMATCH',
      );
    } finally {
      if (generation === epoch.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  async function setFlag(isNewUser: boolean) {
    if (!account || account.isNewUser === isNewUser || phone !== queriedPhone || pending.current)
      return;
    const generation = epoch.current;
    pending.current = true;
    setBusy(true);
    setError(null);
    setConfirming(false);
    try {
      const saved = await adminApi.setNewUserBenefitFlag(account.userId, isNewUser);
      if (generation !== epoch.current) return;
      setAccount(saved);
    } catch (failure) {
      reject(generation, failure, false);
    } finally {
      if (generation === epoch.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  return (
    <div className="space-y-4 text-xs">
      <NewUserTrialPreview />
      <ol className="grid gap-2 rounded-xl border border-slate-200 bg-white p-4 text-slate-700 sm:grid-cols-3">
        <li>1. 输入已绑定手机号</li>
        <li>2. 核对昵称和账号</li>
        <li>3. 确认已经领取</li>
      </ol>
      <form
        aria-label="查询福利账号"
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <div className="min-w-0 flex-1">
          <label htmlFor="benefit-phone" className="text-slate-600">
            手机号
          </label>
          <input
            id="benefit-phone"
            value={phone}
            inputMode="numeric"
            autoComplete="off"
            disabled={busy}
            onChange={(event) => changePhone(event.target.value)}
            placeholder="13800000000"
            className="mt-1 h-9 w-full max-w-sm rounded-lg border border-slate-200 px-3 outline-none focus:border-indigo-500"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="h-9 rounded-lg bg-indigo-600 px-4 font-medium text-white disabled:opacity-50"
        >
          查询
        </button>
      </form>
      {phone.length > 0 && !NATIONAL_PHONE.test(phone) && (
        <p role="alert" className="text-rose-700">
          请输入 11 位大陆手机号
        </p>
      )}
      {error && (
        <p role="alert" className="text-rose-700">
          {error}
        </p>
      )}
      {account && (
        <BenefitAccountCard
          account={account}
          canClaim={canClaim}
          confirming={confirming}
          busy={busy}
          onStartClaim={() => setConfirming(true)}
          onCancelClaim={() => setConfirming(false)}
          onConfirmClaim={() => void claim()}
          onSetFlag={(isNewUser) => void setFlag(isNewUser)}
        />
      )}
    </div>
  );
}
