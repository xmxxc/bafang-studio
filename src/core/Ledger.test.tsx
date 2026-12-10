import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Ledger from './Ledger';
import { core, CoreError } from './client';

vi.mock('./client', () => ({
  core: vi.fn(),
  CoreError: class extends Error {
    constructor(
      public status: number,
      public code: string,
      message: string,
    ) {
      super(message);
    }
  },
}));
const mocked = vi.mocked(core);
const channels = {
  items: [
    { id: 'a', name: '支付宝' },
    { id: 'b', name: '银行' },
  ],
};
const summary = {
  totalAssets: '100.00',
  todayGain: null,
  holdingGain: '-2.00',
  totalGain: '3.00',
  todayGainStatus: 'unavailable',
  isComplete: false,
};
const position = (id: string, channelId: string, channelName: string) => ({
  id,
  channelId,
  channelName,
  fundCode: '000001',
  fundName: '基金甲',
  marketValue: '100.00',
  todayGain: null,
  holdingGain: '-2.00',
  totalGain: '3.00',
  todayGainStatus: 'unavailable',
  shares: '10',
  availableShares: '10',
  pendingAmount: '0',
  pendingShares: '0',
  totalCost: '102',
  unitPrice: '10.2',
  nav: '10',
  navDate: '2026-12-09',
  quote: {
    type: 'unavailable',
    value: null,
    changePercent: null,
    sourceName: null,
    time: null,
    date: null,
  },
});
const all = { summary, positions: [position('p1', 'a', '支付宝'), position('p2', 'b', '银行')] };

beforeEach(() => {
  mocked.mockReset();
  mocked.mockImplementation(async (path, opts) => {
    if (path === '/v1/channels') return channels as never;
    if (path === '/v1/positions')
      return {
        items: opts?.query?.channelId === 'a' ? [all.positions[0]] : all.positions,
      } as never;
    if (path === '/v1/overview')
      return (
        opts?.query?.channelId === 'a' ? { summary, positions: [all.positions[0]] } : all
      ) as never;
    if (path.endsWith('/trades')) return { items: [] } as never;
    throw new Error('unexpected');
  });
});
it('按渠道读取独立持仓，并保留全部渠道汇总', async () => {
  render(<Ledger account={{ id: 'user' }} onFund={vi.fn()} revision={0} onChange={vi.fn()} />);
  expect(await screen.findAllByText('基金甲')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: '支付宝' }));
  await waitFor(() => expect(screen.getAllByText('基金甲')).toHaveLength(1));
  expect(screen.getByText(/全部渠道市值/)).toBeInTheDocument();
  expect(mocked).toHaveBeenCalledWith('/v1/overview', { query: { channelId: 'a' } });
  expect(screen.getAllByText('—').length).toBeGreaterThan(0);
});
it('渠道删除被拒绝时保留渠道并显示错误', async () => {
  mocked.mockImplementation(async (path, opts) => {
    if (opts?.method === 'DELETE') throw new CoreError(409, 'channel_has_positions', '失败');
    if (path === '/v1/channels') return channels as never;
    if (path === '/v1/positions')
      return {
        items: opts?.query?.channelId === 'a' ? [all.positions[0]] : all.positions,
      } as never;
    if (path === '/v1/overview') return all as never;
    throw new Error('unexpected');
  });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<Ledger account={{ id: 'user' }} onFund={vi.fn()} revision={0} onChange={vi.fn()} />);
  await screen.findAllByText('基金甲');
  fireEvent.click(screen.getByRole('button', { name: '渠道管理' }));
  fireEvent.click(screen.getAllByRole('button', { name: '删除' })[0]);
  expect(await screen.findByRole('alert')).toHaveTextContent('渠道有持仓或在途交易');
  expect(screen.getAllByText('支付宝').length).toBeGreaterThan(0);
  vi.restoreAllMocks();
});

it('展示交易来源快照、旧来源及调仓撤销', async () => {
  mocked.mockImplementation(async (path, opts) => {
    if (path === '/v1/channels') return channels as never;
    if (path === '/v1/positions') return { items: all.positions } as never;
    if (path === '/v1/overview') return all as never;
    if (opts?.method === 'DELETE') return undefined as never;
    if (path === '/v1/positions/p1/trades')
      return {
        items: [
          {
            id: 't1',
            type: 'buy',
            status: 'confirmed',
            source: 'web',
            provenance: { kind: 'recurring', id: 'plan-1', name: '每月定投' },
            amount: '123.45',
            shares: null,
          },
          {
            id: 't2',
            type: 'switch_out',
            status: 'pending',
            source: 'web',
            provenance: { kind: 'mcp', id: 'token-1', name: '助手' },
            switchId: 's1',
            amount: null,
            shares: '2',
          },
          { id: 't3', type: 'buy', status: 'confirmed', source: 'plan', amount: '8.00' },
        ],
      } as never;
    throw new Error('unexpected');
  });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<Ledger account={{ id: 'user' }} onFund={vi.fn()} revision={0} onChange={vi.fn()} />);
  fireEvent.click((await screen.findAllByRole('button', { name: '管理持仓 / 交易' }))[0]);
  expect(await screen.findByText(/定投计划 · 每月定投 · plan-1/)).toBeInTheDocument();
  expect(screen.getByText(/MCP · 助手 · token-1/)).toBeInTheDocument();
  expect(screen.getByText('录入来源：定投计划')).toBeInTheDocument();
  expect(screen.getByText(/金额 123.45/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '撤销在途交易' }));
  await waitFor(() =>
    expect(mocked).toHaveBeenCalledWith(
      '/v1/switches/s1/trades/t2',
      expect.objectContaining({ method: 'DELETE' }),
    ),
  );
  vi.restoreAllMocks();
});

it('显示已清仓记录并在筛选渠道后移除旧持仓', async () => {
  const cleared = { ...position('p3', 'a', '支付宝'), isCleared: true, fundCode: '000003' };
  mocked.mockImplementation(async (path, opts) => {
    if (path === '/v1/channels') return channels as never;
    if (path === '/v1/positions')
      return {
        items:
          opts?.query?.channelId === 'a'
            ? [all.positions[0], cleared]
            : [...all.positions, cleared],
      } as never;
    if (path === '/v1/overview')
      return (
        opts?.query?.channelId === 'a' ? { summary, positions: [all.positions[0]] } : all
      ) as never;
    if (path.endsWith('/trades')) return { items: [] } as never;
    throw new Error('unexpected');
  });
  render(<Ledger account={{ id: 'user' }} onFund={vi.fn()} revision={0} onChange={vi.fn()} />);
  expect((await screen.findAllByText('000003')).length).toBeGreaterThan(0);
  expect(screen.getByText(/已清仓/)).toBeInTheDocument();
  fireEvent.click((await screen.findAllByRole('button', { name: '管理持仓 / 交易' }))[1]);
  fireEvent.click(screen.getByRole('button', { name: '支付宝' }));
  await screen.findAllByText('000003');
  expect(screen.queryByText(/银行：持仓与交易/)).not.toBeInTheDocument();
});

it('交易结果不明时保留草稿并阻止直接重试', async () => {
  mocked.mockImplementation(async (path, opts) => {
    if (opts?.method === 'POST') throw new CoreError(0, 'network_error', '网络异常');
    if (path === '/v1/channels') return channels as never;
    if (path === '/v1/positions') return { items: all.positions } as never;
    if (path === '/v1/overview') return all as never;
    if (path.endsWith('/trades')) return { items: [] } as never;
    throw new Error('unexpected');
  });
  render(<Ledger account={{ id: 'user' }} onFund={vi.fn()} revision={0} onChange={vi.fn()} />);
  fireEvent.click((await screen.findAllByRole('button', { name: '管理持仓 / 交易' }))[0]);
  fireEvent.change(screen.getByLabelText('买入金额'), { target: { value: '123.45' } });
  fireEvent.click(screen.getByRole('button', { name: '提交交易' }));
  expect(await screen.findByText(/提交结果不明/)).toBeInTheDocument();
  expect(screen.getByLabelText('买入金额')).toHaveValue(123.45);
  expect(screen.getByRole('button', { name: '提交交易' })).toBeDisabled();
});

it('校准时切换成本口径须重新填写，失败时保留草稿', async () => {
  mocked.mockImplementation(async (path, opts) => {
    if (opts?.method === 'PATCH') throw new CoreError(409, 'validation_error', '失败');
    if (path === '/v1/channels') return channels as never;
    if (path === '/v1/positions') return { items: all.positions } as never;
    if (path === '/v1/overview') return all as never;
    if (path.endsWith('/trades')) return { items: [] } as never;
    throw new Error('unexpected');
  });
  render(<Ledger account={{ id: 'user' }} onFund={vi.fn()} revision={0} onChange={vi.fn()} />);
  fireEvent.click((await screen.findAllByRole('button', { name: '管理持仓 / 交易' }))[0]);
  const kind = screen.getByLabelText('成本类型');
  fireEvent.change(kind, { target: { value: 'unitPrice' } });
  const cost = screen.getByLabelText('成本类型').parentElement?.querySelector('input');
  expect(cost).toHaveValue(null);
  fireEvent.change(cost!, { target: { value: '9.25' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByRole('alert');
  expect(cost).toHaveValue(9.25);
  expect(mocked).toHaveBeenCalledWith(
    '/v1/positions/p1',
    expect.objectContaining({ method: 'PATCH', body: { shares: '10', unitPrice: '9.25' } }),
  );
});
