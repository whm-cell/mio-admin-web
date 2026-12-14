import { useEffect, useRef, useState } from 'react';
import { adminApi, ApiClientError, CODE_LABELS } from '../api';
import type { AdminUserDetail, AdminUserTrial } from '../types';
import { useCatalogDialog } from './CreateModelModal';

const qualifications = { eligible: '可领取', ineligible: '无资格', claimed: '已领取' };
const claimTime = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'medium' });

export function trialFields(trial: AdminUserTrial) {
  const fields = [
    ['试用资格', qualifications[trial.status]],
    ['新用户标记', trial.isNewUser ? '开' : '关'],
    ['提醒偏好', trial.reminderDismissed ? '已关闭提醒' : '开启'],
  ];
  if (trial.status === 'claimed') {
    const { claimedAt, claimedByAdminName, claimedPhoneNumber } = trial.claim;
    fields.push(
      ['首次领取时间', claimTime.format(new Date(claimedAt))],
      ['经办管理员', claimedByAdminName],
      ['核验手机号', claimedPhoneNumber],
    );
  }
  return fields;
}

const secondary =
  'cursor-pointer rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50 disabled:cursor-default disabled:opacity-50';
const primary =
  'cursor-pointer rounded-lg bg-indigo-600 px-3 py-2 text-white hover:bg-indigo-700 disabled:cursor-default disabled:opacity-50';

type Change = { kind: 'flag'; isNewUser: boolean } | { kind: 'claim'; phoneNumber: string };

function TrialActions({
  user,
  saving,
  onSubmit,
}: {
  user: AdminUserDetail;
  saving: boolean;
  onSubmit: (change: Change) => void;
}) {
  const [phone, setPhone] = useState('');
  const [confirm, setConfirm] = useState<Change | null>(null);
  const valid = /^1[3-9]\d{9}$/.test(phone);
  const { trial } = user;

  if (confirm) {
    return (
      <div className="mt-4 rounded-lg bg-amber-50 p-3 text-amber-950">
        <p className="break-words leading-5">
          {confirm.kind === 'flag'
            ? `${confirm.isNewUser ? '开启将授予资格' : '关闭将取消资格'}，用户的提醒偏好保持不变。`
            : `请确认账号 ${user.name}（${user.userId}）与手机号 ${confirm.phoneNumber}。登记后无法撤销。`}
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            className={secondary}
            disabled={saving}
            onClick={() => setConfirm(null)}
          >
            取消
          </button>
          <button
            type="button"
            className={primary}
            disabled={saving}
            onClick={() => {
              onSubmit(confirm);
              setConfirm(null);
            }}
          >
            {confirm.kind === 'claim' ? '确认登记' : confirm.isNewUser ? '确认开启' : '确认关闭'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-3 border-t border-slate-200 pt-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">纠正新用户标记</span>
        <button
          type="button"
          className={secondary}
          disabled={saving}
          onClick={() => setConfirm({ kind: 'flag', isNewUser: !trial.isNewUser })}
        >
          {trial.isNewUser ? '关闭标记' : '开启标记'}
        </button>
      </div>
      {trial.status === 'eligible' &&
        (!user.phoneNumber || !user.phoneNumberVerified ? (
          <p className="text-amber-800">登记前需用户先完成手机号绑定并验证</p>
        ) : (
          <div>
            <label htmlFor="trial-phone" className="font-medium">
              客户提供的 11 位大陆手机号
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="trial-phone"
                type="tel"
                inputMode="numeric"
                autoComplete="off"
                placeholder="手动输入手机号"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 outline-none focus:border-indigo-500"
                value={phone}
                disabled={saving}
                aria-invalid={!!phone && !valid}
                onChange={(event) => setPhone(event.target.value)}
              />
              <button
                type="button"
                className={primary}
                disabled={saving || !valid}
                onClick={() => valid && setConfirm({ kind: 'claim', phoneNumber: phone })}
              >
                登记已领取
              </button>
            </div>
            {phone && !valid && (
              <p role="alert" className="mt-1 text-rose-700">
                请输入正确的 11 位大陆手机号
              </p>
            )}
          </div>
        ))}
    </div>
  );
}

function errorMessage(error: unknown) {
  return (error instanceof ApiClientError && CODE_LABELS[error.code]) || '请求失败，请稍后重试';
}

export function UserTrialModal({
  userId,
  onClose,
  onSessionExpired,
}: {
  userId: string;
  onClose: () => void;
  onSessionExpired: () => void;
}) {
  const [user, setUser] = useState<AdminUserDetail | null>(null);
  const [readError, setReadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<{ code?: string; message: string } | null>(null);
  const pending = useRef(false);
  const expired = useRef(onSessionExpired);
  const dialog = useCatalogDialog('user-trial-title', onClose, saving, 'max-w-md');

  useEffect(() => {
    expired.current = onSessionExpired;
  }, [onSessionExpired]);

  useEffect(() => {
    let current = true;
    adminApi.getUser(userId).then(
      ({ user }) => {
        if (current) setUser(user);
      },
      (error) => {
        if (!current) return;
        if (error instanceof ApiClientError && error.status === 401) expired.current();
        else setReadError(errorMessage(error));
      },
    );
    return () => {
      current = false;
    };
  }, [userId, attempt]);

  function reload() {
    setUser(null);
    setReadError('');
    setAttempt((value) => value + 1);
  }

  async function submit(change: Change) {
    if (!user || pending.current) return;
    pending.current = true;
    setSaving(true);
    setFailure(null);
    try {
      const result =
        change.kind === 'flag'
          ? await adminApi.setUserTrialFlag(userId, change.isNewUser)
          : await adminApi.claimUserTrial(userId, change.phoneNumber);
      setUser(result.user);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) return expired.current();
      setFailure({
        code: error instanceof ApiClientError ? error.code : undefined,
        message: errorMessage(error),
      });
      if (error instanceof ApiClientError && error.status === 409) {
        if (error.code === 'TRIAL_ALREADY_CLAIMED' && error.claim) {
          setUser({ ...user, trial: { ...user.trial, status: 'claimed', claim: error.claim } });
        } else {
          reload();
        }
      }
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const claim = user?.trial.claim;
  return (
    <dialog {...dialog}>
      <div className="flex items-center justify-between">
        <h2 id="user-trial-title" className="text-sm font-semibold text-slate-900">
          新用户试用
        </h2>
        <button type="button" className={secondary} onClick={onClose} disabled={saving}>
          关闭
        </button>
      </div>
      {failure && (
        <p role="alert" className="mt-3 break-words text-rose-700">
          {claim && failure.code === 'TRIAL_ALREADY_CLAIMED'
            ? `该账号已于 ${claimTime.format(new Date(claim.claimedAt))} 由 ${claim.claimedByAdminName} 登记领取`
            : failure.message}
        </p>
      )}
      {readError ? (
        <div role="alert" className="mt-4 flex items-center justify-between gap-2 text-rose-700">
          读取试用信息失败，{readError}
          <button type="button" className={secondary} onClick={reload}>
            重试
          </button>
        </div>
      ) : !user ? (
        <p role="status" className="mt-4 text-slate-500">
          正在读取试用信息…
        </p>
      ) : (
        <>
          <dl className="mt-3 space-y-2 tabular-nums text-slate-800">
            {[
              ['昵称', user.name],
              ['用户 ID', user.userId],
              ['展示 ID', user.displayId ?? '—'],
              [
                '当前手机号',
                user.phoneNumber
                  ? `${user.phoneNumber}（${user.phoneNumberVerified ? '已验证' : '未验证'}）`
                  : '未绑定',
              ],
              ...trialFields(user.trial),
            ].map(([label, value]) => (
              <div key={label} className="flex gap-3">
                <dt className="w-20 shrink-0 text-slate-500">{label}</dt>
                <dd className="break-all">{value}</dd>
              </div>
            ))}
          </dl>
          {user.status !== 'active' ? (
            <p className="mt-4 text-amber-800">
              账号已{user.status === 'disabled' ? '禁用' : '注销'}，仅可查看，无法改标或登记
            </p>
          ) : (
            user.trial.status !== 'claimed' && (
              <TrialActions key={user.trial.status} user={user} saving={saving} onSubmit={submit} />
            )
          )}
          {saving && (
            <p role="status" className="mt-3 text-slate-500">
              提交中…
            </p>
          )}
        </>
      )}
    </dialog>
  );
}
