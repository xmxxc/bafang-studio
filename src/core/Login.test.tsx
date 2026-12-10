import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import Login from './Login';
import { core } from './client';

vi.mock('./client', () => ({ core: vi.fn(), coreHref: (path: string) => path }));

describe('登录', () => {
  beforeEach(() => vi.clearAllMocks());

  it('使用邮箱请求验证码并建立网页会话', async () => {
    vi.mocked(core).mockResolvedValueOnce({ retryAfterSeconds: 60 }).mockResolvedValueOnce({});
    const authenticated = vi.fn().mockResolvedValue(undefined);
    render(<Login onAuthenticated={authenticated} />);
    fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: 'user@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: '获取验证码' }));
    expect(await screen.findByText(/验证码已发送/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('验证码'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '登录 / 注册' }));
    await waitFor(() => expect(authenticated).toHaveBeenCalled());
    expect(core).toHaveBeenCalledWith('/v1/auth/email/login', {
      method: 'POST',
      body: { email: 'user@example.com', code: '123456', device: 'web' },
    });
    expect(screen.getByRole('link', { name: '使用 GitHub 登录' })).toHaveAttribute(
      'href',
      '/v1/auth/github?intent=login',
    );
  });

  it('扫码确认后刷新会话，取消时中止轮询', async () => {
    vi.mocked(core)
      .mockResolvedValueOnce({
        ticketId: 'ticket',
        expiresAt: '2999-01-01T00:00:00Z',
        image: { contentType: 'image/png', base64: 'abc' },
      })
      .mockResolvedValueOnce({ status: 'confirmed' });
    const authenticated = vi.fn().mockResolvedValue(undefined);
    const { unmount } = render(<Login onAuthenticated={authenticated} />);
    fireEvent.click(screen.getByRole('button', { name: '用八方来财扫一扫登录' }));
    expect(await screen.findByAltText('八方来财登录二维码')).toBeInTheDocument();
    await waitFor(() => expect(authenticated).toHaveBeenCalled());
    const options = vi.mocked(core).mock.calls[1][1];
    unmount();
    expect(options?.signal?.aborted).toBe(true);
  });

  it('手动扫码发送指定模式，取消后清除画面并中止轮询', async () => {
    vi.mocked(core)
      .mockResolvedValueOnce({
        ticketId: 'secret',
        expiresAt: '2999-01-01T00:00:00Z',
        image: { contentType: 'image/png', base64: 'abc' },
      })
      .mockImplementationOnce(() => new Promise(() => {}));
    render(<Login onAuthenticated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '用八方来财扫一扫登录' }));
    expect(
      await screen.findByText('打开八方来财小程序，点击我的 → 扫一扫登录网页'),
    ).toBeInTheDocument();
    expect(core).toHaveBeenNthCalledWith(1, '/v1/auth/wechat/qr', {
      method: 'POST',
      body: { mode: 'manual' },
      signal: expect.any(AbortSignal),
    });
    await waitFor(() => expect(core).toHaveBeenCalledTimes(2));
    const signal = vi.mocked(core).mock.calls[1][1]?.signal;
    expect(screen.queryByText('secret')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(signal?.aborted).toBe(true);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('已取消扫码')).toBeInTheDocument();
  });

  it('切换模式时忽略乱序返回，并可重新生成', async () => {
    let resolveOld!: (value: unknown) => void;
    vi.mocked(core)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockResolvedValueOnce({
        ticketId: 'new',
        expiresAt: '2999-01-01T00:00:00Z',
        image: { contentType: 'image/png', base64: 'new' },
      })
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce({
        ticketId: 'again',
        expiresAt: '2999-01-01T00:00:00Z',
        image: { contentType: 'image/png', base64: 'again' },
      })
      .mockImplementationOnce(() => new Promise(() => {}));
    render(<Login onAuthenticated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '用八方来财扫一扫登录' }));
    const oldSignal = vi.mocked(core).mock.calls[0][1]?.signal;
    fireEvent.click(screen.getByRole('button', { name: '使用微信扫描小程序码登录' }));
    expect(oldSignal?.aborted).toBe(true);
    expect(await screen.findByAltText('微信小程序登录码')).toHaveAttribute(
      'src',
      'data:image/png;base64,new',
    );
    expect(vi.mocked(core).mock.calls[1][1]?.body).toBeUndefined();
    await act(async () =>
      resolveOld({
        ticketId: 'old',
        expiresAt: '2999-01-01T00:00:00Z',
        image: { contentType: 'image/png', base64: 'old' },
      }),
    );
    expect(screen.getByAltText('微信小程序登录码')).toHaveAttribute(
      'src',
      'data:image/png;base64,new',
    );
    const pollSignal = vi.mocked(core).mock.calls[2][1]?.signal;
    fireEvent.click(screen.getByRole('button', { name: '重新生成' }));
    expect(pollSignal?.aborted).toBe(true);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(await screen.findByAltText('微信小程序登录码')).toHaveAttribute(
      'src',
      'data:image/png;base64,again',
    );
  });

  it('过期时清除二维码并允许重新生成；生成失败时显示提示', async () => {
    vi.mocked(core)
      .mockResolvedValueOnce({
        ticketId: 'expired',
        expiresAt: '2000-01-01T00:00:00Z',
        image: { contentType: 'image/png', base64: 'abc' },
      })
      .mockRejectedValueOnce(new Error('failed'));
    render(<Login onAuthenticated={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '用八方来财扫一扫登录' }));
    expect(await screen.findByText('二维码已过期，请重新生成')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新生成' }));
    expect(await screen.findByText('二维码生成失败，请重试')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
