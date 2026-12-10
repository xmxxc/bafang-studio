import { useEffect, useRef, useState } from 'react';
import { core, coreHref } from './client';

type QrMode = 'manual' | 'official';

interface QrTicket {
  ticketId: string;
  expiresAt: string;
  image: { contentType: 'image/png' | 'image/jpeg'; base64: string };
}

export default function Login({ onAuthenticated }: { onAuthenticated: () => Promise<void> }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [ticket, setTicket] = useState<QrTicket | null>(null);
  const [qrState, setQrState] = useState('');
  const [qrMode, setQrMode] = useState<QrMode | null>(null);
  const qrPoll = useRef<AbortController | null>(null);
  const qrRequest = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      qrRequest.current?.abort();
      qrPoll.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (!ticket) return;
    const controller = new AbortController();
    qrPoll.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      if (controller.signal.aborted) return;
      if (Date.now() >= Date.parse(ticket.expiresAt)) {
        setTicket(null);
        setQrState('二维码已过期，请重新生成');
        return;
      }
      try {
        const result = await core<{ status: 'pending' | 'confirmed' | 'expired' | 'consumed' }>(
          `/v1/auth/wechat/qr/${encodeURIComponent(ticket.ticketId)}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (result.status === 'confirmed') {
          setQrState('登录成功，正在载入账户');
          await onAuthenticated();
        } else if (result.status === 'pending') {
          timer = setTimeout(poll, 2000);
        } else {
          setTicket(null);
          setQrState(
            result.status === 'expired' ? '二维码已过期，请重新生成' : '二维码已使用，请重新生成',
          );
        }
      } catch {
        if (!controller.signal.aborted) {
          setTicket(null);
          setQrState('查询扫码状态失败，请重新生成二维码');
        }
      }
    };
    void poll();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [ticket, onAuthenticated]);

  const requestCode = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await core<{ retryAfterSeconds: number }>('/v1/auth/email/request', {
        method: 'POST',
        body: { email: email.trim() },
      });
      setMessage(`验证码已发送，请查收。${result.retryAfterSeconds} 秒后可再次请求。`);
    } catch {
      setError('验证码发送失败，请检查邮箱或稍后重试。');
    } finally {
      setBusy(false);
    }
  };
  const login = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await core('/v1/auth/email/login', {
        method: 'POST',
        body: { email: email.trim(), code, device: 'web' },
      });
      await onAuthenticated();
    } catch {
      setError('登录失败，请检查验证码或稍后重试。');
    } finally {
      setBusy(false);
    }
  };
  const cancelQr = () => {
    qrRequest.current?.abort();
    qrPoll.current?.abort();
    setTicket(null);
    setQrMode(null);
    setQrState('已取消扫码');
  };
  const startQr = async (mode: QrMode) => {
    qrRequest.current?.abort();
    qrPoll.current?.abort();
    const controller = new AbortController();
    qrRequest.current = controller;
    setTicket(null);
    setQrMode(mode);
    setQrState('正在生成二维码');
    setError('');
    try {
      const result = await core<QrTicket>('/v1/auth/wechat/qr', {
        method: 'POST',
        ...(mode === 'manual' ? { body: { mode: 'manual' } } : {}),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setTicket(result);
      setQrState(
        mode === 'manual'
          ? '打开八方来财小程序，点击我的 → 扫一扫登录网页'
          : '请使用微信扫描小程序码并确认登录',
      );
    } catch {
      if (!controller.signal.aborted) setQrState('二维码生成失败，请重试');
    }
  };

  return (
    <section className="core-login glass-card">
      <div className="core-login__intro">
        <h1>登录八方来财</h1>
        <p>登录后查看和管理你的基金账本。</p>
      </div>
      <form onSubmit={login} className="core-login__form">
        <label htmlFor="login-email">邮箱</label>
        <input
          id="login-email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="请输入邮箱地址"
        />
        <label htmlFor="login-code">验证码</label>
        <div className="core-code-row">
          <input
            id="login-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="6 位验证码"
          />
          <button type="button" disabled={busy || !email} onClick={() => void requestCode()}>
            获取验证码
          </button>
        </div>
        <button className="core-primary" type="submit" disabled={busy}>
          {busy ? '请稍候…' : '登录 / 注册'}
        </button>
      </form>
      {message && (
        <p role="status" className="core-notice">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="core-error">
          {error}
        </p>
      )}
      <div className="core-login__other">
        <a className="core-secondary" href={`${coreHref('/v1/auth/github')}?intent=login`}>
          使用 GitHub 登录
        </a>
        <button className="core-secondary" type="button" onClick={() => void startQr('manual')}>
          用八方来财扫一扫登录
        </button>
        <button className="core-secondary" type="button" onClick={() => void startQr('official')}>
          使用微信扫描小程序码登录
        </button>
        {ticket && (
          <div className="core-qr">
            <img
              src={`data:${ticket.image.contentType};base64,${ticket.image.base64}`}
              alt={qrMode === 'manual' ? '八方来财登录二维码' : '微信小程序登录码'}
            />
          </div>
        )}
        {qrMode && (
          <div>
            <button type="button" onClick={cancelQr}>
              取消
            </button>
            <button type="button" onClick={() => void startQr(qrMode)}>
              重新生成
            </button>
          </div>
        )}
        {qrState && <p role="status">{qrState}</p>}
      </div>
    </section>
  );
}
