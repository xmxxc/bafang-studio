import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import LegacyMigration from './LegacyMigration';
import { core } from './client';

vi.mock('./client', () => ({
  core: vi.fn(),
  CoreError: class CoreError extends Error {
    status = 0;
  },
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
});

it('预览后须明确确认，重复点击只发送一次提交，账号变更时阻止提交', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const mock = vi.mocked(core);
  let account = 'a';
  let resolveCommit: (value: unknown) => void = () => {};
  mock.mockImplementation(async (path, options) => {
    if (path === '/v1/me') return { user: { id: account } } as never;
    const body = options?.body as { batchId: string; sourceId: string };
    if (path.endsWith('/preview'))
      return {
        ...body,
        digest: 'a'.repeat(64),
        status: 'previewed',
        accepted: [],
        conflicts: [],
        unsupported: [],
        committedAt: null,
      } as never;
    return (await new Promise((resolve) => {
      resolveCommit = resolve;
    })) as never;
  });
  const { container } = render(<LegacyMigration account={{ id: 'a' }} onChange={vi.fn()} />);
  const backup = {
    version: 1,
    sourceId: 'source',
    database: 'XiaoHuYangJiDB',
    schemaVersion: 6,
    stores: { accounts: [], funds: [], watchlists: [] },
  };
  const file = new File([JSON.stringify(backup)], 'backup.json', { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: async () => JSON.stringify(backup) });
  fireEvent.change(screen.getByLabelText('选择迁移备份'), { target: { files: [file] } });
  await screen.findByText(/已读取数据库版本/);
  fireEvent.change(container.querySelector('input[type=date]')!, {
    target: { value: '2024-01-02' },
  });
  fireEvent.click(screen.getByText('发送到 Core 预览'));
  await screen.findByText('Core 预览结果');
  expect(screen.getByText('确认导入')).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox'));
  account = 'b';
  fireEvent.click(screen.getByText('确认导入'));
  await screen.findByRole('alert');
  expect(mock.mock.calls.filter(([path]) => path.endsWith('/commit'))).toHaveLength(0);
  account = 'a';
  fireEvent.click(screen.getByText('确认导入'));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([path]) => path.endsWith('/commit'))).toHaveLength(1),
  );
  fireEvent.click(screen.getByText('确认导入'));
  expect(mock.mock.calls.filter(([path]) => path.endsWith('/commit'))).toHaveLength(1);
  resolveCommit({
    status: 'committed',
    sourceId: 'source',
    batchId: (
      mock.mock.calls.find(([path]) => path.endsWith('/commit'))![1]!.body as { batchId: string }
    ).batchId,
    digest: 'a'.repeat(64),
    accepted: [],
    conflicts: [],
    unsupported: [],
    committedAt: '2024-01-02T00:00:00Z',
  });
  await screen.findByText(/导入已完成/);
});
