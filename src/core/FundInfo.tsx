import { useEffect, useState } from 'react';
import { core } from './client';
import type { components } from './schema';
import TrendChart from './markets/TrendChart';

type Fund = components['schemas']['FundDetail'];
type Nav = components['schemas']['LatestNav'];
type History = components['schemas']['NavHistory'];
type Holdings = components['schemas']['FundHoldings'];
type EstimateBatch = components['schemas']['EstimateBatch'];
interface Intraday {
  tradeDate: string;
  status: string;
  points: { time: string; changePercent: number; value: string }[];
}
const control =
  'rounded-full border border-[var(--app-shell-line)] bg-[var(--app-shell-panel-strong)] px-4 py-2 text-sm';

export default function FundInfo({ code, onBack }: { code: string; onBack: () => void }) {
  const [fund, setFund] = useState<Fund | null>(null);
  const [nav, setNav] = useState<Nav | null>(null);
  const [estimate, setEstimate] = useState<EstimateBatch['items'][number] | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [holdings, setHoldings] = useState<Holdings | null>(null);
  const [intraday, setIntraday] = useState<Intraday | null>(null);
  const [range, setRange] = useState('1m');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setFund(null);
    setNav(null);
    setEstimate(null);
    setHoldings(null);
    setIntraday(null);
    setError('');
    void core<Fund>(`/v1/funds/${code}`)
      .then((value) => {
        if (active) setFund(value);
      })
      .catch(() => {
        if (active) setError('基金信息加载失败，请返回重试');
      });
    void core<Nav>(`/v1/funds/${code}/nav`)
      .then((value) => {
        if (active) setNav(value);
      })
      .catch(() => {});
    void core<EstimateBatch>('/v1/funds/estimates', { query: { codes: code } })
      .then((value) => {
        if (active) setEstimate(value.items[0] ?? null);
      })
      .catch(() => {});
    void core<Holdings>(`/v1/funds/${code}/holdings`)
      .then((value) => {
        if (active) setHoldings(value);
      })
      .catch(() => {});
    void core<Intraday>(`/v1/funds/${code}/estimates/intraday`)
      .then((value) => {
        if (active) setIntraday(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [code]);
  useEffect(() => {
    let active = true;
    setHistory(null);
    void core<History>(`/v1/funds/${code}/nav/history`, { query: { range } })
      .then((value) => {
        if (active) setHistory(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [code, range]);
  return (
    <main className="mx-auto w-full max-w-7xl px-4 pt-[max(2rem,calc(5rem-env(safe-area-inset-top,0px)))] pb-8">
      <button className={control} onClick={onBack}>
        返回自选
      </button>
      {error && (
        <p role="alert" className="mt-3 text-red-500">
          {error}
        </p>
      )}
      <section className="glass-card mt-3 rounded-3xl p-5">
        <h1 className="text-xl font-bold">{fund?.name ?? code}</h1>
        <p className="mt-1 text-sm text-[var(--app-shell-muted)]">
          {code} {fund?.type ?? ''}
        </p>
        <div className="mt-5 grid grid-cols-2 gap-4">
          <div>
            <div className="text-sm text-[var(--app-shell-muted)]">最新确认净值 {nav?.navDate}</div>
            <div className="mt-1 text-2xl font-bold">{nav?.unitNav ?? '暂无'}</div>
            <div className="text-sm">
              {nav?.dailyChange == null
                ? '涨跌幅暂无'
                : `${nav.dailyChange > 0 ? '+' : ''}${nav.dailyChange.toFixed(2)}%`}
            </div>
          </div>
          <div>
            <div className="text-sm text-[var(--app-shell-muted)]">盘中估值 · 仅供参考</div>
            <div className="mt-1 text-2xl font-bold">{estimate?.estimate?.value ?? '暂无'}</div>
            <div className="text-sm">
              {estimate?.estimate
                ? `${estimate.estimate.changePercent > 0 ? '+' : ''}${estimate.estimate.changePercent.toFixed(2)}% · ${estimate.estimate.sourceName} · ${estimate.estimate.time}`
                : '当前无可用估值'}
            </div>
          </div>
        </div>
      </section>
      <section className="glass-card mt-3 rounded-3xl p-5">
        <h2 className="font-semibold">当日估值分时 · 仅供参考</h2>
        {intraday?.points.length ? (
          <>
            <TrendChart
              label="当日估值分时走势"
              points={intraday.points.map((point) => ({
                label: point.time,
                value: point.changePercent,
              }))}
            />
            <div className="mt-3 max-h-48 overflow-auto text-sm">
              {intraday.points.map((point) => (
                <div
                  key={point.time}
                  className="flex justify-between border-b border-[var(--app-shell-line)] py-2"
                >
                  <span>{point.time}</span>
                  <span>
                    {point.value} · {point.changePercent.toFixed(2)}%
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="mt-3 text-sm text-[var(--app-shell-muted)]">暂无可用分时数据</p>
        )}
      </section>
      <section className="glass-card mt-3 rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">历史净值</h2>
          <div className="flex gap-2">
            {[
              ['1m', '近一月'],
              ['3m', '近三月'],
              ['1y', '近一年'],
            ].map(([value, label]) => (
              <button
                key={value}
                aria-pressed={range === value}
                className={`${control} ${range === value ? 'font-bold' : ''}`}
                onClick={() => setRange(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {history?.points.length ? (
          <>
            <TrendChart
              label="历史单位净值走势"
              points={[...history.points]
                .reverse()
                .map((point) => ({ label: point.date, value: Number(point.unitNav) }))}
            />
            <div className="mt-3 max-h-64 overflow-auto text-sm">
              {history.points.map((point) => (
                <div
                  key={point.date}
                  className="flex justify-between border-b border-[var(--app-shell-line)] py-2"
                >
                  <span>{point.date}</span>
                  <span>
                    单位 {point.unitNav} · 累计 {point.cumulativeNav ?? '暂无'}
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="mt-3 text-sm text-[var(--app-shell-muted)]">暂无历史净值</p>
        )}
      </section>
      <section className="glass-card mt-3 rounded-3xl p-5">
        <h2 className="font-semibold">基金重仓股</h2>
        {holdings ? (
          <>
            <p className="mt-2 text-xs text-[var(--app-shell-muted)]">
              报告期 {holdings.reportDate} · 来源{' '}
              {holdings.holdingsSource === 'eastmoney' ? '东方财富' : '新浪'}
              {holdings.holdingsFallback ? '（回退数据，可能不完整）' : ''}
            </p>
            {holdings.items.length ? (
              holdings.items.map((item) => (
                <div
                  key={item.code}
                  className="flex justify-between border-b border-[var(--app-shell-line)] py-2 text-sm"
                >
                  <span>
                    {item.name} {item.code}
                  </span>
                  <span>
                    占比 {item.weight}% · 涨跌{' '}
                    {item.quote?.changePercent == null
                      ? '暂无'
                      : `${item.quote.changePercent.toFixed(2)}%`}
                  </span>
                </div>
              ))
            ) : (
              <p className="mt-3 text-sm">暂无重仓股</p>
            )}
          </>
        ) : (
          <p className="mt-3 text-sm text-[var(--app-shell-muted)]">重仓数据暂无</p>
        )}
      </section>
    </main>
  );
}
