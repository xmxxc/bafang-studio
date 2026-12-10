import { useEffect, useState } from 'react';
import { core, coreHref } from './client';
import { errorText } from './settings/errors';
import type { StudioAccount } from './client';
import LegacyMigration from './LegacyMigration';
import AccessTokens from './settings/AccessTokens';
import AccountData from './settings/AccountData';

type Method = { type: 'email' | 'github' | 'wechat'; display: string };
const names = { email: '邮箱', github: 'GitHub', wechat: '微信' };
const button =
  'rounded-xl px-4 py-2 text-sm font-medium bg-[var(--color-primary)] text-white disabled:opacity-50';
const input =
  'w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-transparent px-3 py-2';
const section = 'rounded-2xl bg-white dark:bg-gray-800 p-4 space-y-3 shadow-sm';

export default function AccountSettings({
  account,
  onLogout,
  onChange,
}: {
  account: StudioAccount;
  onLogout: () => void;
  onChange: () => void;
}) {
  const [methods, setMethods] = useState<Method[] | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [bind, setBind] = useState<{ code: string; expiresAt: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [migration, setMigration] = useState(false);
  const load = async () => {
    const result = await core<{ items: Method[] }>('/v1/me/login-methods');
    setMethods(result.items);
  };
  useEffect(() => {
    let active = true;
    core<{ items: Method[] }>('/v1/me/login-methods')
      .then((result) => {
        if (active) setMethods(result.items);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [account.id]);
  useEffect(() => {
    if (!bind) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [bind]);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const expired = bind
    ? !Number.isFinite(Date.parse(bind.expiresAt)) || now >= Date.parse(bind.expiresAt)
    : false;
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 text-gray-900 dark:text-gray-100">
      <h1 className="text-xl font-bold">账户设置</h1>
      <p className="text-sm text-gray-500">当前账户：{account.nickname || account.id}</p>
      {error && (
        <p role="alert" className="text-sm text-red-500">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-emerald-600">
          {notice}
        </p>
      )}
      <section className={section}>
        <h2 className="font-semibold">登录方式</h2>
        {methods === null ? (
          <p>正在加载登录方式…</p>
        ) : methods.length === 0 ? (
          <p>暂无登录方式</p>
        ) : (
          <ul className="space-y-2">
            {methods.map((method) => (
              <li key={method.type} className="flex items-center justify-between gap-3">
                <span>
                  {names[method.type]}：{method.display}
                </span>
                <button
                  disabled={busy}
                  className="text-sm text-red-500"
                  onClick={() =>
                    void run(async () => {
                      await core(`/v1/me/login-methods/${method.type}`, { method: 'DELETE' });
                      await load();
                      onChange();
                      setNotice('已解绑登录方式。');
                    })
                  }
                >
                  解绑{names[method.type]}
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await core('/v1/auth/email/link', { method: 'POST', body: { email, code } });
              setCode('');
              await load();
              onChange();
              setNotice('邮箱已关联。');
            });
          }}
        >
          <label className="block text-sm">
            关联邮箱
            <input
              className={input}
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <button
            type="button"
            className={button}
            disabled={busy || !email}
            onClick={() =>
              void run(async () => {
                await core('/v1/auth/email/link/request', { method: 'POST', body: { email } });
                setNotice('验证码已发送，请查收邮箱。');
              })
            }
          >
            发送验证码
          </button>
          <label className="block text-sm">
            邮箱验证码
            <input
              className={input}
              inputMode="numeric"
              pattern="[0-9]{6}"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <button className={button} disabled={busy}>
            关联邮箱
          </button>
        </form>
        <a
          className="block text-sm text-blue-500"
          href={`${coreHref('/v1/auth/github')}?intent=link`}
        >
          关联 GitHub
        </a>
        <div>
          <button
            className={button}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                setBind(null);
                const result = await core<{ code: string; expiresAt: string }>(
                  '/v1/auth/bind-code',
                  { method: 'POST' },
                );
                setNow(Date.now());
                setBind(result);
              })
            }
          >
            生成小程序绑定码
          </button>
          <p className="text-sm text-gray-500">
            请在小程序中输入绑定码并明确确认关联。重新生成会使旧码失效。
          </p>
          {bind &&
            (expired ? (
              <p>绑定码已过期，请重新生成。</p>
            ) : (
              <p>
                绑定码：<strong>{bind.code}</strong>，有效期至{' '}
                {new Date(bind.expiresAt).toLocaleString()}
              </p>
            ))}
        </div>
      </section>
      <AccessTokens />
      <AccountData onLogout={onLogout} />
      <section className={section}>
        <h2 className="font-semibold">本地数据迁移</h2>
        <button className={button} onClick={() => setMigration(!migration)}>
          {migration ? '收起迁移' : '迁移本地数据'}
        </button>
        {migration && <LegacyMigration account={account} onChange={onChange} />}
      </section>
      <button
        className={button}
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await core('/v1/auth/logout', { method: 'POST' });
            onLogout();
          })
        }
      >
        退出登录
      </button>
    </div>
  );
}
