import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import App from '../../App';
import { CoreError } from '../../core/client';

vi.mock('../../core/client', async (load) => {
  const original = await load<typeof import('../../core/client')>();
  return {
    ...original,
    core: vi.fn(async () => {
      throw new CoreError(401, 'unauthorized', '请登录');
    }),
  };
});

it('游客登录页保留背景和前景图层', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  try {
    const { container } = render(<App />);
    await screen.findByRole('heading', { name: '登录八方来财' });
    expect(container.querySelector('.app-shell')).toBeInTheDocument();
    expect(container.querySelector('.bg-blobs')).toBeInTheDocument();
    expect(container.querySelector('.app-shell__content')).toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});
