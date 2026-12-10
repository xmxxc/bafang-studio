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

it('中断后恢复原批次，提交成功后才允许预览下一批', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const mock = vi.mocked(core);
  let commitFails = true;
  mock.mockImplementation(async (path, options) => {
    if (path === '/v1/me') return { user: { id: 'a' } } as never;
    const body = options?.body as { sourceId: string; batchId: string } | undefined;
    if (path.endsWith('/preview'))
      return {
        ...body,
        digest: 'b'.repeat(64),
        status: 'previewed',
        accepted: [],
        conflicts: [],
        unsupported: [],
        committedAt: null,
      } as never;
    if (path.endsWith('/commit')) {
      if (commitFails) throw new Error('网络中断');
      return {
        ...body,
        digest: 'b'.repeat(64),
        status: 'committed',
        accepted: [],
        conflicts: [],
        unsupported: [],
        committedAt: '2024-01-02T00:00:00Z',
      } as never;
    }
    throw new Error('无预期请求');
  });
  const backup = {
    version: 1,
    sourceId: 'large',
    database: 'XiaoHuYangJiDB',
    schemaVersion: 6,
    stores: {
      accounts: [{ id: 1, name: '银行' }],
      funds: Array.from({ length: 101 }, (_, i) => ({
        id: i + 1,
        code: '000001',
        platform: '银行',
        holdingShares: 1,
        costPrice: 2,
      })),
    },
  };
  const view = render(<LegacyMigration account={{ id: 'a' }} onChange={vi.fn()} />);
  const file = new File([JSON.stringify(backup)], 'backup.json');
  Object.defineProperty(file, 'text', { value: async () => JSON.stringify(backup) });
  fireEvent.change(screen.getByLabelText('选择迁移备份'), { target: { files: [file] } });
  await screen.findByText(/已读取数据库版本/);
  fireEvent.change(view.container.querySelector('input[type=date]')!, {
    target: { value: '2024-01-02' },
  });
  fireEvent.click(screen.getByText('发送到 Core 预览'));
  await screen.findByText('Core 预览结果');
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByText('确认导入'));
  await screen.findByText(/提交结果尚未确认/);
  const firstBody = mock.mock.calls.find(([path]) => path.endsWith('/commit'))![1]!.body;
  expect(mock.mock.calls.filter(([path]) => path.endsWith('/preview'))).toHaveLength(1);
  view.unmount();
  render(<LegacyMigration account={{ id: 'a' }} onChange={vi.fn()} />);
  fireEvent.click(screen.getByText('查询或恢复上次导入状态'));
  await screen.findByRole('alert');
  expect(JSON.parse(localStorage.getItem('studio-import-recovery-v1:a')!).uncertain).toBe(true);
  commitFails = false;
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByText('确认导入'));
  await screen.findByText(/本批导入已完成/);
  const commits = mock.mock.calls.filter(([path]) => path.endsWith('/commit'));
  expect(commits).toHaveLength(2);
  expect(commits[1][1]!.body).toEqual(firstBody);
  expect(mock.mock.calls.filter(([path]) => path.endsWith('/preview'))).toHaveLength(1);
  fireEvent.click(screen.getByText('继续下一批'));
  await screen.findByText(/第 2 \/ 3 批等待服务端预览/);
  fireEvent.click(screen.getByText('预览当前批次'));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([path]) => path.endsWith('/preview'))).toHaveLength(2),
  );
});
