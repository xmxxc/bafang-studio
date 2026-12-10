import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import Markets from '../Markets';
import { core } from '../client';

vi.mock('../client', () => ({ core: vi.fn() }));
const call = vi.mocked(core);
beforeEach(() => {
  call.mockReset();
  call.mockImplementation(async (path) => {
    if (path === '/v1/funds/search')
      return { items: [{ code: '000001', name: '华夏成长', type: '混合' }] } as never;
    return { items: [] } as never;
  });
});
it('搜索真实基金并通过自选接口添加', async () => {
  const onChange = vi.fn();
  render(<Markets account={{ id: 'a' }} revision={0} onChange={onChange} onFund={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('搜索基金名称或代码'), { target: { value: '华夏' } });
  fireEvent.click(screen.getByText('搜索'));
  fireEvent.click(await screen.findByText('加入自选'));
  await waitFor(() => expect(call).toHaveBeenCalledWith('/v1/watchlist/000001', { method: 'PUT' }));
  expect(onChange).toHaveBeenCalled();
});
it('添加失败时展示错误，不报告成功', async () => {
  call.mockImplementation(async (path, options) => {
    if (path === '/v1/funds/search')
      return { items: [{ code: '000001', name: '华夏成长' }] } as never;
    if (options?.method === 'PUT') throw new Error('network');
    return { items: [] } as never;
  });
  const onChange = vi.fn();
  render(<Markets account={{ id: 'a' }} revision={0} onChange={onChange} onFund={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('搜索基金名称或代码'), { target: { value: '000001' } });
  fireEvent.click(screen.getByText('搜索'));
  fireEvent.click(await screen.findByText('加入自选'));
  expect(await screen.findByRole('alert')).toHaveTextContent('添加失败');
  expect(onChange).not.toHaveBeenCalled();
});
