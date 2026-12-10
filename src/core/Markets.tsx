import { useEffect, useState } from 'react';
import { core, type StudioAccount } from './client';
import type { components } from './schema';
import Anchors from './markets/Anchors';
import Plans from './markets/Plans';

type Fund = components['schemas']['FundSummary'];
type Estimate = components['schemas']['EstimateItem'];
type Nav = components['schemas']['LatestNav'];
type Index = components['schemas']['MarketIndex'];
interface Row {
  code: string;
  fund: Fund | null;
  nav: Nav | null;
  estimate: Estimate | null;
}
const button =
  'rounded-full border border-[var(--app-shell-line)] bg-[var(--app-shell-panel-strong)] px-4 py-2 text-sm font-semibold text-[var(--app-shell-ink)]';
const statusText: Record<string, string> = {
  trading: '交易中',
  closed: '已收盘',
  holiday: '休市',
  pre_market: '盘前',
};

export default function Markets({
  revision,
  onChange,
  onFund,
}: {
  account: StudioAccount;
  revision: number;
  onChange: () => void;
  onFund: (code: string) => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [indices, setIndices] = useState<Index[]>([]);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Fund[] | null>(null);
  const [searchError, setSearchError] = useState('');
  const [busy, setBusy] = useState('');
  const [sort, setSort] = useState('default');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setError('');
    setRows(null);
    void (async () => {
      try {
        const list = await core<{ items: { code: string }[] }>('/v1/watchlist');
        const codes = list.items.map((item) => item.code);
        const estimates = (
          await Promise.all(
            Array.from({ length: Math.ceil(codes.length / 50) }, (_, i) =>
              core<{ items: Estimate[] }>('/v1/funds/estimates', {
                query: { codes: codes.slice(i * 50, i * 50 + 50).join(',') },
              }).catch(() => ({ items: [] as Estimate[] })),
            ),
          )
        ).flatMap((batch) => batch.items);
        const next = await Promise.all(
          codes.map(async (code) => {
            const [fund, nav] = await Promise.all([
              core<Fund>(`/v1/funds/${code}`).catch(() => null),
              core<Nav>(`/v1/funds/${code}/nav`).catch(() => null),
            ]);
            return {
              code,
              fund,
              nav,
              estimate: estimates.find((item) => item.code === code) ?? null,
            };
          }),
        );
        if (active) setRows(next);
      } catch {
        if (active) {
          setError('自选加载失败，请重试');
          setRows([]);
        }
      }
    })();
    void core<{ items: Index[] }>('/v1/market/indices')
      .then((data) => {
        if (active) setIndices(data.items);
      })
      .catch(() => {
        if (active) setIndices([]);
      });
    return () => {
      active = false;
    };
  }, [revision, reload]);

  async function search(event: React.FormEvent) {
    event.preventDefault();
    const q = query.trim();
    if (!q) {
      setResults(null);
      return;
    }
    setSearchError('');
    setBusy('search');
    try {
      setResults((await core<{ items: Fund[] }>('/v1/funds/search', { query: { q } })).items);
    } catch {
      setResults(null);
      setSearchError('搜索失败，请重试');
    } finally {
      setBusy('');
    }
  }
  async function changeWatch(code: string, remove: boolean) {
    if (remove && !window.confirm('确定移除这只自选基金？')) return;
    setBusy(code);
    setError('');
    try {
      await core(`/v1/watchlist/${encodeURIComponent(code)}`, {
        method: remove ? 'DELETE' : 'PUT',
      });
      onChange();
      setReload((n) => n + 1);
    } catch {
      setError(remove ? '移除失败，请重试' : '添加失败，请重试');
    } finally {
      setBusy('');
    }
  }
  const displayed = [...(rows ?? [])];
  if (sort === 'name')
    displayed.sort((a, b) =>
      (a.fund?.name ?? a.code).localeCompare(b.fund?.name ?? b.code, 'zh-CN'),
    );
  if (sort === 'change')
    displayed.sort(
      (a, b) =>
        (b.estimate?.estimate?.changePercent ?? -Infinity) -
        (a.estimate?.estimate?.changePercent ?? -Infinity),
    );
  return (
    <main className="mx-auto w-full max-w-7xl px-0 pt-[max(2rem,calc(5rem-env(safe-area-inset-top,0px)))] pb-8 md:px-4 lg:px-6">
      <section className="glass-card mt-3 rounded-3xl p-4 md:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold tracking-widest text-[var(--app-shell-muted)]">
              自选概览
            </div>
            <h1 className="mt-2 text-3xl font-black text-[var(--app-shell-ink)]">
              {rows?.length ?? '—'}
            </h1>
            <p className="mt-2 text-sm text-[var(--app-shell-muted)]">自选基金与持仓独立管理</p>
          </div>
          <button className={button} onClick={() => setReload((n) => n + 1)}>
            刷新
          </button>
        </div>
        {indices.length > 0 && (
          <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
            {indices.map((item) => (
              <div
                key={item.code}
                className="rounded-xl bg-[var(--app-shell-panel-strong)] p-3 text-sm"
              >
                <div>
                  {item.name}{' '}
                  <span className="text-xs text-[var(--app-shell-muted)]">
                    {statusText[item.marketStatus]}
                  </span>
                </div>
                <div className="mt-1 font-semibold">
                  {item.point ?? '暂无行情'}{' '}
                  {item.changePercent == null
                    ? ''
                    : `${item.changePercent > 0 ? '+' : ''}${item.changePercent.toFixed(2)}%`}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="glass-card mt-3 rounded-3xl p-4 md:p-5">
        <form onSubmit={search} className="flex gap-2">
          <input
            aria-label="搜索基金名称或代码"
            value={query}
            maxLength={50}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索基金名称、代码或拼音"
            className="min-w-0 flex-1 rounded-full border border-[var(--app-shell-line)] bg-[var(--app-shell-panel-strong)] px-4 py-2 text-sm text-[var(--app-shell-ink)]"
          />
          <button className={button} disabled={!!busy}>
            搜索
          </button>
        </form>
        {searchError && (
          <p role="alert" className="mt-2 text-sm text-red-500">
            {searchError}
          </p>
        )}
        {results && (
          <div className="mt-3 divide-y divide-[var(--app-shell-line)]">
            {results.length === 0 && <p className="py-3 text-sm">没有找到基金</p>}
            {results.map((fund) => (
              <div key={fund.code} className="flex items-center justify-between gap-2 py-3">
                <button className="min-w-0 text-left" onClick={() => onFund(fund.code)}>
                  <span className="block font-semibold">{fund.name}</span>
                  <span className="text-xs text-[var(--app-shell-muted)]">
                    {fund.code} {fund.type}
                  </span>
                </button>
                <button
                  className={button}
                  disabled={!!busy || !!rows?.some((r) => r.code === fund.code)}
                  onClick={() => void changeWatch(fund.code, false)}
                >
                  {rows?.some((r) => r.code === fund.code) ? '已自选' : '加入自选'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="glass-card mt-3 overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between border-b border-[var(--app-shell-line)] px-4 py-3">
          <h2 className="font-semibold">自选列表</h2>
          <label className="text-sm">
            排序{' '}
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="rounded-lg bg-[var(--app-shell-panel-strong)] p-2"
            >
              <option value="default">加入顺序</option>
              <option value="name">名称</option>
              <option value="change">估值涨跌幅</option>
            </select>
          </label>
        </div>
        {error && (
          <p role="alert" className="px-4 py-2 text-sm text-red-500">
            {error}
          </p>
        )}
        {rows === null ? (
          <p role="status" className="p-4">
            正在加载自选…
          </p>
        ) : displayed.length === 0 ? (
          <p className="p-4 text-sm text-[var(--app-shell-muted)]">暂无自选，搜索基金后可加入。</p>
        ) : (
          displayed.map((row) => (
            <div
              key={row.code}
              className="flex items-center gap-2 border-b border-[var(--app-shell-line)] px-4 py-4 last:border-0"
            >
              <button onClick={() => onFund(row.code)} className="min-w-0 flex-1 text-left">
                <span className="block font-semibold">{row.fund?.name ?? row.code}</span>
                <span className="text-xs text-[var(--app-shell-muted)]">
                  {row.code} ·{' '}
                  {row.nav ? `净值 ${row.nav.unitNav}（${row.nav.navDate}）` : '净值暂无'}
                </span>
              </button>
              <div className="text-right text-sm">
                <div>
                  {row.estimate?.estimate ? `估值 ${row.estimate.estimate.value}` : '估值暂无'}
                </div>
                <div className="text-xs text-[var(--app-shell-muted)]">
                  {row.estimate?.estimate
                    ? `${row.estimate.estimate.changePercent > 0 ? '+' : ''}${row.estimate.estimate.changePercent.toFixed(2)}% · ${row.estimate.estimate.sourceName} · 仅供参考`
                    : ''}
                </div>
              </div>
              <button
                aria-label={`移除 ${row.fund?.name ?? row.code}`}
                disabled={!!busy}
                onClick={() => void changeWatch(row.code, true)}
                className="ml-2 rounded-lg px-2 py-2 text-sm text-[var(--app-shell-muted)]"
              >
                移除
              </button>
            </div>
          ))
        )}
      </section>
      <Anchors revision={revision} onChange={onChange} onFund={onFund} />
      <Plans revision={revision} onChange={onChange} onFund={onFund} />
    </main>
  );
}
