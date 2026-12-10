import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AccountSettings from './AccountSettings';
import { core } from './client';
import type * as ClientModule from './client';

vi.mock('./client', async (original) => ({
  ...(await original<typeof ClientModule>()),
  core: vi.fn(),
  coreHref: (path: string) => path,
}));
vi.mock('./LegacyMigration', () => ({ default: () => <div>迁移内容</div> }));
const mockedCore = vi.mocked(core);
const token = {
  id: 't1',
  name: '助手',
  scope: 'read',
  createdAt: '2026-01-01T00:00:00Z',
  lastUsedAt: null,
  revokedAt: null,
};
beforeEach(() => {
  mockedCore.mockReset();
  mockedCore.mockImplementation(async (path) => {
    if (path === '/v1/me/login-methods')
      return { items: [{ type: 'email', display: 'a***@example.com' }] } as never;
    if (path === '/v1/me/access-tokens') return { items: [] } as never;
    if (path === '/v1/me/deletion') return { pending: false, deleteAt: null } as never;
    return undefined as never;
  });
});
it('只给未绑定的邮箱展示表单，绑定成功后重新读取登录方式', async () => {
  let linked = false;
  mockedCore.mockImplementation(async (path, opts) => {
    if (path === '/v1/me/login-methods')
      return {
        items: [
          { type: 'wechat', display: '微信用户 internal-id' },
          ...(linked ? [{ type: 'email', display: 'a@example.com' }] : []),
        ],
      } as never;
    if (path === '/v1/me/access-tokens') return { items: [] } as never;
    if (path === '/v1/me/deletion') return { pending: false, deleteAt: null } as never;
    if (path === '/v1/auth/email/link' && opts?.method === 'POST') linked = true;
    return undefined as never;
  });
  render(<AccountSettings account={{ id: '1' }} onLogout={vi.fn()} onChange={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: '关联邮箱' }));
  expect(screen.queryByText(/internal-id/)).not.toBeInTheDocument();
  expect(screen.queryByText('生成小程序绑定码')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '解绑微信' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('邮箱地址'), { target: { value: 'a@example.com' } });
  fireEvent.click(screen.getByText('发送验证码'));
  await waitFor(() =>
    expect(mockedCore).toHaveBeenCalledWith('/v1/auth/email/link/request', {
      method: 'POST',
      body: { email: 'a@example.com' },
    }),
  );
  fireEvent.change(screen.getByLabelText('邮箱验证码'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: '确认关联邮箱' }));
  await waitFor(() =>
    expect(mockedCore).toHaveBeenCalledWith('/v1/auth/email/link', {
      method: 'POST',
      body: { email: 'a@example.com', code: '123456' },
    }),
  );
  expect(await screen.findByText('解绑邮箱')).toBeInTheDocument();
  expect(screen.queryByLabelText('邮箱地址')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '关联邮箱' })).not.toBeInTheDocument();
});
it('读取失败时支持重试，已关联 GitHub 不重复展示授权入口', async () => {
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ items: [{ type: 'github', display: '示例账户' }] });
  mockedCore.mockImplementation(async (path) =>
    path === '/v1/me/login-methods' ? load() : ({ items: [] } as never),
  );
  render(<AccountSettings account={{ id: '1' }} onLogout={vi.fn()} onChange={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: '重试登录方式' }));
  expect(await screen.findByText('示例账户')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '关联 GitHub' })).not.toBeInTheDocument();
});
it('创建只读令牌，关闭后隐藏原文', async () => {
  mockedCore.mockImplementation(async (path, opts) => {
    if (path === '/v1/me/access-tokens' && opts?.method === 'POST')
      return { item: token, token: 'secret-once' } as never;
    if (path === '/v1/me/access-tokens') return { items: [] } as never;
    if (path === '/v1/me/login-methods') return { items: [] } as never;
    if (path === '/v1/me/deletion') return { pending: false, deleteAt: null } as never;
    return undefined as never;
  });
  render(<AccountSettings account={{ id: '1' }} onLogout={vi.fn()} onChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('令牌名称'), { target: { value: '助手' } });
  fireEvent.click(screen.getByText('创建令牌'));
  expect(await screen.findByText('secret-once')).toBeInTheDocument();
  expect(mockedCore).toHaveBeenCalledWith('/v1/me/access-tokens', {
    method: 'POST',
    body: { name: '助手', scope: 'read' },
  });
  fireEvent.click(screen.getByText('关闭'));
  expect(screen.queryByText('secret-once')).not.toBeInTheDocument();
});
it('按用户选择复制令牌提示词，无需客户端环境变量', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  mockedCore.mockImplementation(async (path, opts) => {
    if (path === '/v1/me/access-tokens' && opts?.method === 'POST')
      return { item: token, token: 'fixture-personal-token' } as never;
    if (path === '/v1/me/deletion') return { pending: false, deleteAt: null } as never;
    return { items: [] } as never;
  });
  try {
    render(<AccountSettings account={{ id: '1' }} onLogout={vi.fn()} onChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('令牌名称'), { target: { value: '助手' } });
    fireEvent.click(screen.getByRole('button', { name: '创建令牌' }));
    const copy = await screen.findByRole('button', { name: '复制含令牌的提示词' });
    expect(writeText).not.toHaveBeenCalled();
    fireEvent.click(copy);
    await screen.findByText('已复制含令牌的提示词。');
    const filled = writeText.mock.calls[0][0];
    expect(filled).toContain(window.location.origin + '/mcp');
    expect(filled).toContain('fixture-personal-token');
    expect(filled).toContain('watchlist_list');
    expect(filled).not.toMatch(/环境变量|BAFANG_MCP_TOKEN/);
    fireEvent.click(screen.getByText('如何让 Agent 连接？'));
    fireEvent.click(screen.getByText('复制提示词'));
    await screen.findByText('已复制，可以粘贴给 Agent。');
    expect(writeText.mock.calls[1][0]).not.toContain('fixture-personal-token');
    expect(writeText.mock.calls[1][0]).not.toMatch(/环境变量|BAFANG_MCP_TOKEN/);
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    expect(screen.queryByRole('button', { name: '复制含令牌的提示词' })).not.toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});
it('新设备从服务端再次查看有效令牌，旧令牌和已撤销令牌没有查看入口', async () => {
  let revoked = false;
  mockedCore.mockImplementation(async (path, opts) => {
    if (path === '/v1/me/access-tokens/t1/reveal') return { token: 'fixture-restored' } as never;
    if (path === '/v1/me/access-tokens/t1' && opts?.method === 'DELETE') {
      revoked = true;
      return undefined as never;
    }
    if (path === '/v1/me/access-tokens')
      return {
        items: [
          {
            ...token,
            scope: 'write',
            revealable: !revoked,
            revokedAt: revoked ? '2026-12-01T00:00:00Z' : null,
          },
          { ...token, id: 'old', name: '历史令牌', revealable: false },
        ],
      } as never;
    if (path === '/v1/me/deletion') return { pending: false, deleteAt: null } as never;
    return { items: [] } as never;
  });
  render(<AccountSettings account={{ id: '1' }} onLogout={vi.fn()} onChange={vi.fn()} />);
  const show = await screen.findByRole('button', { name: '查看令牌 助手' });
  expect(screen.queryByRole('button', { name: '查看令牌 历史令牌' })).not.toBeInTheDocument();
  expect(screen.getByRole('option', { name: '读写' })).toHaveValue('write');
  expect(screen.queryByText('fixture-restored')).not.toBeInTheDocument();
  fireEvent.click(show);
  expect(await screen.findByText('fixture-restored')).toBeInTheDocument();
  expect(mockedCore).toHaveBeenCalledWith('/v1/me/access-tokens/t1/reveal', { method: 'POST' });
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  expect(screen.queryByText('fixture-restored')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '查看令牌 助手' }));
  await screen.findByText('fixture-restored');
  fireEvent.click(screen.getByRole('button', { name: '撤销 助手' }));
  await screen.findByText('令牌已撤销。');
  expect(screen.queryByText('fixture-restored')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '查看令牌 助手' })).not.toBeInTheDocument();
});
it('注销需要输入确认，失败的退出不会伪报成功', async () => {
  const logout = vi.fn();
  mockedCore.mockImplementation(async (path) => {
    if (path === '/v1/auth/logout') throw new Error('offline');
    if (path === '/v1/me/login-methods' || path === '/v1/me/access-tokens')
      return { items: [] } as never;
    if (path === '/v1/me/deletion') return { pending: false, deleteAt: null } as never;
    return undefined as never;
  });
  render(<AccountSettings account={{ id: '1' }} onLogout={logout} onChange={vi.fn()} />);
  fireEvent.click(screen.getByText('退出登录'));
  expect(await screen.findByRole('alert')).toHaveTextContent('网络请求失败');
  expect(logout).not.toHaveBeenCalled();
  const confirm = await screen.findByRole('button', { name: '确认注销账户' });
  expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByLabelText('输入“注销账户”以确认'), {
    target: { value: '注销账户' },
  });
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(mockedCore).toHaveBeenCalledWith('/v1/me/deletion', {
      method: 'POST',
      body: { confirm: true },
    }),
  );
  await waitFor(() => expect(logout).toHaveBeenCalled());
});
it('写入令牌需要明确授权，小程序绑定码过期后不再显示', async () => {
  mockedCore.mockImplementation(async (path) => {
    if (path === '/v1/auth/bind-code')
      return { code: '123456', expiresAt: '2000-01-01T00:00:00Z' } as never;
    if (path === '/v1/me/login-methods' || path === '/v1/me/access-tokens')
      return { items: [] } as never;
    if (path === '/v1/me/deletion') return { pending: false, deleteAt: null } as never;
    return undefined as never;
  });
  render(<AccountSettings account={{ id: '1' }} onLogout={vi.fn()} onChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('令牌名称'), { target: { value: '记账助手' } });
  fireEvent.change(screen.getByLabelText('权限'), { target: { value: 'write' } });
  expect(screen.getByText('创建令牌')).toBeDisabled();
  fireEvent.click(screen.getByLabelText('我确认允许此令牌修改自选和账本'));
  expect(screen.getByText('创建令牌')).toBeEnabled();
  fireEvent.click(await screen.findByRole('button', { name: '关联微信' }));
  fireEvent.click(screen.getByText('生成小程序绑定码'));
  expect(await screen.findByText('绑定码已过期，请重新生成。')).toBeInTheDocument();
  expect(screen.queryByText('123456')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '检查关联状态' })).toBeEnabled();
});
