import { useEffect, useState } from 'react';
import { core } from '../client';
type ActionProps = { busy: boolean; run: (action: () => Promise<void>) => Promise<void> };
const input =
  'w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-transparent px-3 py-2';
const button =
  'rounded-xl px-4 py-2 text-sm font-medium bg-[var(--color-primary)] text-white disabled:opacity-50';

export function EmailLinkForm({
  busy,
  run,
  setNotice,
  onLinked,
}: ActionProps & { setNotice: (text: string) => void; onLinked: () => Promise<void> }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await core('/v1/auth/email/link', {
            method: 'POST',
            body: { email, code },
          });
          await onLinked();
        });
      }}
    >
      <label className="block text-sm">
        邮箱地址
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
            await core('/v1/auth/email/link/request', {
              method: 'POST',
              body: { email },
            });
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
          autoComplete="one-time-code"
          maxLength={6}
          pattern="[0-9]{6}"
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </label>
      <button className={button} disabled={busy || !email.trim() || !/^\d{6}$/.test(code)}>
        确认关联邮箱
      </button>
    </form>
  );
}

export function WeChatLinkPanel({
  busy,
  run,
  onCheck,
}: ActionProps & { onCheck: () => Promise<void> }) {
  const [bind, setBind] = useState<{ code: string; expiresAt: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!bind) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [bind]);
  const expired = bind
    ? !Number.isFinite(Date.parse(bind.expiresAt)) || now >= Date.parse(bind.expiresAt)
    : false;
  return (
    <div>
      <button
        className={button}
        disabled={busy}
        onClick={() =>
          void run(async () => {
            setBind(null);
            const result = await core<{ code: string; expiresAt: string }>('/v1/auth/bind-code', {
              method: 'POST',
            });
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
      <button
        type="button"
        className="method-action"
        disabled={busy}
        onClick={() => void run(onCheck)}
      >
        检查关联状态
      </button>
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
  );
}
