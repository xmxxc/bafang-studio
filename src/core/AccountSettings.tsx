import { useEffect, useState } from 'react';
import { core, coreHref } from './client';
import { EmailLinkForm, WeChatLinkPanel } from './settings/LinkForms';
import { rememberGitHubLink } from './settings/github-return';
import { errorText } from './settings/errors';
import type { StudioAccount } from './client';
import LegacyMigration from './LegacyMigration';
import AccessTokens from './settings/AccessTokens';
import AccountData from './settings/AccountData';

type Method = { type: 'email' | 'github' | 'wechat'; display: string };
const names = { email: '邮箱', github: 'GitHub', wechat: '微信' };
const button =
  'rounded-xl px-4 py-2 text-sm font-medium bg-[var(--color-primary)] text-white disabled:opacity-50';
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
  const [loadFailed, setLoadFailed] = useState(false);
  const [open, setOpen] = useState<'wechat' | 'email' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [migration, setMigration] = useState(false);
  const load = async () => {
    try {
      const result = await core<{ items: Method[] }>('/v1/me/login-methods');
      setMethods(result.items);
      setLoadFailed(false);
      return result.items;
    } catch (error) {
      setMethods(null);
      setLoadFailed(true);
      throw error;
    }
  };
  useEffect(() => {
    let active = true;
    core<{ items: Method[] }>('/v1/me/login-methods')
      .then((result) => {
        if (active) setMethods(result.items);
      })
      .catch((e) => {
        if (active) {
          setLoadFailed(true);
          setError(errorText(e));
        }
      });
    return () => {
      active = false;
    };
  }, [account.id]);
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
  function methodAction(type: Method['type'], linked: boolean, only: boolean) {
    const label = names[type];
    if (linked && only) return <span className="method-only">唯一登录方式</span>;
    if (linked)
      return (
        <button
          type="button"
          className="method-action"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await core(`/v1/me/login-methods/${type}`, { method: 'DELETE' });
              await load();
              onChange();
              setNotice(`${label}已解绑。`);
            })
          }
        >
          解绑{label}
        </button>
      );
    if (type === 'github')
      return (
        <a
          className="method-action"
          href={`${coreHref('/v1/auth/github')}?intent=link`}
          onClick={(event) => {
            if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)
              rememberGitHubLink(account.id);
          }}
        >
          关联 GitHub
        </a>
      );
    const expanded = open === type;
    return (
      <button
        type="button"
        className="method-action"
        aria-expanded={expanded}
        disabled={busy}
        onClick={() => setOpen(expanded ? null : type)}
      >
        {expanded ? '收起' : `关联${label}`}
      </button>
    );
  }
  return (
    <div className="account-settings mx-auto w-full max-w-3xl space-y-4 p-4">
      <h1 className="text-xl font-bold">个人设置</h1>
      {account.nickname && <p className="text-sm text-gray-500">{account.nickname}</p>}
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
      <section className={section} aria-labelledby="methods-heading">
        <h2 id="methods-heading" className="font-semibold">
          登录方式
        </h2>
        {loadFailed && (
          <button
            type="button"
            className="method-action"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await load();
              })
            }
          >
            重试登录方式
          </button>
        )}
        {!loadFailed && methods === null && <p role="status">正在加载登录方式…</p>}
        {methods && (
          <ul className="method-list">
            {(['email', 'wechat', 'github'] as const).map((type) => {
              const current = methods.find((method) => method.type === type);
              const label = names[type];
              const expanded = open === type;
              return (
                <li key={type}>
                  <div className="method-row">
                    <div className="method-info">
                      <strong>{label}</strong>
                      <span>
                        {current ? (type === 'wechat' ? '微信已关联' : current.display) : '未关联'}
                      </span>
                    </div>
                    {methodAction(type, !!current, methods.length === 1)}
                  </div>
                  {!current && expanded && (
                    <div className="method-panel">
                      {type === 'email' ? (
                        <EmailLinkForm
                          busy={busy}
                          run={run}
                          setNotice={setNotice}
                          onLinked={async () => {
                            setOpen(null);
                            await load();
                            onChange();
                            setNotice('邮箱已关联。');
                          }}
                        />
                      ) : (
                        <WeChatLinkPanel
                          busy={busy}
                          run={run}
                          onCheck={async () => {
                            const items = await load();
                            if (items.some((method) => method.type === 'wechat')) {
                              setOpen(null);
                              onChange();
                              setNotice('微信已关联。');
                            } else setNotice('等待小程序确认关联。');
                          }}
                        />
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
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
