import { fireEvent, render, screen } from '@testing-library/react';
import App from '../App';
import { core } from './client';
import type * as ClientModule from './client';

vi.mock('./client', async (load) => ({
  ...(await load<typeof ClientModule>()),
  core: vi.fn(),
}));

it('关联 GitHub 后只在原账户返回一次个人设置，并重新读取绑定状态', async () => {
  let linked = false;
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.mocked(core).mockImplementation(async (path) => {
    if (path === '/v1/me') return { user: { id: 'test-user' } } as never;
    if (path === '/v1/me/login-methods')
      return { items: linked ? [{ type: 'github', display: '已关联的 GitHub' }] : [] } as never;
    return { items: [] } as never;
  });
  try {
    const first = render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '个人设置' }));
    const link = await screen.findByRole('link', { name: '关联 GitHub' });
    expect(link).toHaveAttribute('href', '/v1/auth/github?intent=link');
    link.addEventListener('click', (event) => event.preventDefault(), { once: true });
    fireEvent.click(link);
    first.unmount();
    linked = true;
    const callback = render(<App />);
    expect(await screen.findByText('已关联的 GitHub')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '个人设置' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    callback.unmount();
    render(<App />);
    expect(await screen.findByRole('button', { name: '持仓' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  } finally {
    vi.unstubAllGlobals();
    sessionStorage.clear();
  }
});
