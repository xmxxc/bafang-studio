import { useCallback, useEffect, useRef, useState } from 'react';
import { core, CoreError } from './client';
import type { StudioAccount } from './client';
import type { components } from './schema';

type Schema = components['schemas'];
type Channel = Schema['Channel'];
type Position = Schema['OverviewPosition'];
type Overview = Schema['Overview'];
type Trade = Schema['Trade'] & {
  provenance?: { kind: string; id: string | null; name: string | null } | null;
};
type Fund = Schema['FundSummary'];
type Props = {
  account: StudioAccount;
  onFund: (code: string) => void;
  revision: number;
  onChange: () => void;
};
const input =
  'w-full rounded-xl border border-[var(--app-shell-line)] bg-[var(--app-shell-panel-strong)] px-3 py-2 text-sm';
const button =
  'rounded-xl border border-[var(--app-shell-line)] bg-[var(--app-shell-panel-strong)] px-3 py-2 text-sm font-semibold hover:opacity-80 disabled:opacity-50';
const card = 'glass-card rounded-2xl p-4';
const money = (value: string | number | null | undefined, signed = false) =>
  value == null ? '—' : `${signed && Number(value) > 0 ? '+' : ''}${value}`;
const status = (value: string) =>
  ({
    estimated: '估算',
    confirmed: '已确认',
    mixed: '估算及已确认',
    unavailable: '不可用',
    none: '暂无',
    pending: '在途',
  })[value] || value;
const tradeType = (value: string) =>
  ({ buy: '买入', sell: '卖出', switch_in: '调仓转入', switch_out: '调仓转出' })[value] || value;
function tradeSource(value: unknown): string {
  if (typeof value === 'string')
    return ({ web: '网页', plan: '定投计划' } as Record<string, string>)[value] || value;
  if (!value || typeof value !== 'object') return '未知';
  const source = value as { kind?: string; name?: string | null; id?: string | null };
  const label =
    (
      {
        web: '网页',
        miniprogram: '小程序',
        recurring: '定投计划',
        mcp: 'MCP',
        legacy: '历史记录',
      } as Record<string, string>
    )[source.kind || ''] ||
    source.kind ||
    '未知';
  return [label, source.name, source.id].filter(Boolean).join(' · ');
}
const errorText = (error: unknown) =>
  error instanceof CoreError
    ? {
        channel_has_positions: '渠道有持仓或在途交易，无法删除',
        channel_position_conflict: '未指定渠道已有同基金持仓，无法删除',
        channel_protected: '此渠道不能修改或删除',
        insufficient_shares: '可用份额不足',
        trade_not_cancellable: '交易已到确认日或已确认，无法撤销',
      }[error.code] || error.message
    : '请求失败，请检查网络后重试';

export default function Ledger(props: Props) {
  return <LedgerContent key={props.account.id} {...props} />;
}

function LedgerContent({ account, onFund, revision, onChange }: Props) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelId, setChannelId] = useState('');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overall, setOverall] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [manage, setManage] = useState(false);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<Position | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [tradeError, setTradeError] = useState('');
  const [tradeLoading, setTradeLoading] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [overviewStale, setOverviewStale] = useState(false);
  const tradeRequest = useRef(0);
  const busyRef = useRef(false);
  const reload = () => {
    setRefresh((n) => n + 1);
    onChange();
  };
  useEffect(() => {
    let active = true;
    setError('');
    setOverviewStale(true);
    Promise.all([
      core<Schema['ChannelList']>('/v1/channels'),
      core<Overview>('/v1/overview', { query: { channelId: channelId || undefined } }),
      core<Schema['PositionList']>('/v1/positions', {
        query: { includeCleared: true, channelId: channelId || undefined },
      }),
      channelId ? core<Overview>('/v1/overview') : Promise.resolve(null),
    ])
      .then(([c, o, positions, all]) => {
        if (active) {
          const visible = new Set(o.positions.map((p) => p.id));
          const missing: Position[] = positions.items
            .filter((p) => !visible.has(p.id))
            .map((p) => ({
              ...p,
              fundName: null,
              channelName: c.items.find((channel) => channel.id === p.channelId)?.name || null,
              quote: {
                type: 'unavailable',
                direction: null,
                value: null,
                changePercent: null,
                date: null,
                time: null,
                source: null,
                sourceName: null,
                fallback: false,
              },
            }));
          o = { ...o, positions: [...o.positions, ...missing] };
          setOverviewStale(false);
          setChannels(c.items);
          setOverview(o);
          setSelected((current) =>
            current ? o.positions.find((p) => p.id === current.id) || null : null,
          );
          setOverall(all || o);
        }
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [account.id, channelId, revision, refresh]);
  const loadTrades = useCallback(async (id: string) => {
    const request = ++tradeRequest.current;
    setTrades([]);
    setTradeError('');
    setTradeLoading(true);
    try {
      const result = await core<{ items: Trade[] }>(`/v1/positions/${id}/trades`);
      if (request === tradeRequest.current) setTrades(result.items);
    } catch (e) {
      if (request === tradeRequest.current) setTradeError(errorText(e));
    } finally {
      if (request === tradeRequest.current) setTradeLoading(false);
    }
  }, []);
  const selectedId = selected?.id;
  useEffect(() => {
    const requests = tradeRequest;
    if (selectedId) void loadTrades(selectedId);
    return () => {
      requests.current++;
    };
  }, [selectedId, loadTrades, refresh]);
  const mutate = async (
    path: string,
    method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    body?: unknown,
    done?: () => void,
  ) => {
    if (busyRef.current) return 'error' as const;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await core(path, { method, body });
      done?.();
      reload();
      return 'success' as const;
    } catch (e) {
      setError(errorText(e));
      return e instanceof CoreError &&
        (e.status === 0 || e.code === 'invalid_response' || e.status >= 500)
        ? ('uncertain' as const)
        : ('error' as const);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const move = (index: number, delta: number) => {
    const ids = channels.map((c) => c.id);
    const next = index + delta;
    if (next < 0 || next >= ids.length) return;
    [ids[index], ids[next]] = [ids[next], ids[index]];
    void mutate('/v1/channels/order', 'PUT', { channelIds: ids });
  };
  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-5 text-slate-800 dark:text-gray-100">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">我的持仓</h1>
          <p className="text-sm text-slate-500">行情仅供参考，账本以服务端数据为准</p>
        </div>
        <div className="flex gap-2">
          <button className={button} disabled={uncertain} onClick={() => setManage(!manage)}>
            渠道管理
          </button>
          <button className={button} onClick={() => setAdding(true)}>
            添加持仓
          </button>
        </div>
      </div>
      {error && (
        <div role="alert" className="rounded-xl bg-red-50 p-3 text-red-700 dark:bg-red-950">
          {error}{' '}
          <button
            className="underline"
            onClick={() => {
              setError('');
              setRefresh((n) => n + 1);
            }}
          >
            刷新重试
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          className={button}
          aria-pressed={!channelId}
          disabled={uncertain}
          onClick={() => {
            if (channelId) {
              setOverview(null);
              setSelected(null);
              setChannelId('');
            }
          }}
        >
          全部渠道
        </button>
        {channels.map((c) => (
          <button
            key={c.id}
            className={button}
            aria-pressed={channelId === c.id}
            disabled={uncertain}
            onClick={() => {
              if (channelId !== c.id) {
                setOverview(null);
                setSelected(null);
                setChannelId(c.id);
              }
            }}
          >
            {c.name}
          </button>
        ))}
      </div>
      {manage && !uncertain && (
        <section className={`${card} space-y-3`}>
          <h2 className="font-bold">渠道管理</h2>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const name = String(new FormData(form).get('name') || '').trim();
              if (name) void mutate('/v1/channels', 'POST', { name }, () => form.reset());
            }}
          >
            <input className={input} name="name" aria-label="新渠道名称" required maxLength={100} />
            <button disabled={busy} className={button}>
              新增
            </button>
          </form>
          {channels.map((c, i) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2">
              <span className="min-w-24 flex-1">{c.name}</span>
              <button className={button} disabled={busy || i === 0} onClick={() => move(i, -1)}>
                上移
              </button>
              <button
                className={button}
                disabled={busy || i === channels.length - 1}
                onClick={() => move(i, 1)}
              >
                下移
              </button>
              <button
                className={button}
                disabled={busy}
                onClick={() => {
                  const name = window.prompt('修改渠道名称', c.name)?.trim();
                  if (name && name !== c.name)
                    void mutate(`/v1/channels/${c.id}`, 'PATCH', { name });
                }}
              >
                改名
              </button>
              <button
                className={button}
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`确定删除渠道“${c.name}”吗？`))
                    void mutate(`/v1/channels/${c.id}`, 'DELETE', undefined, () => {
                      if (channelId === c.id) setChannelId('');
                    });
                }}
              >
                删除
              </button>
            </div>
          ))}
        </section>
      )}
      {adding && (
        <PositionForm
          channels={channels}
          initialChannel={channelId}
          busy={busy}
          onCancel={() => setAdding(false)}
          onSubmit={(body) => void mutate('/v1/positions', 'POST', body, () => setAdding(false))}
        />
      )}
      {!overview && !error && <p role="status">正在加载持仓…</p>}
      {overview && overviewStale && (
        <p role="status">持仓数据正在刷新或刷新失败，以下内容可能已过期。</p>
      )}
      {overview && (
        <>
          <section
            className={`${card} grid grid-cols-2 gap-4 md:grid-cols-4`}
            aria-label="持仓汇总"
          >
            <Metric
              label={channelId ? '当前渠道市值' : '持有市值'}
              value={overview.summary.totalAssets}
            />
            <Metric
              label={`今日收益（${status(overview.summary.todayGainStatus)}）`}
              value={overview.summary.todayGain}
              signed
            />
            <Metric label="持有收益" value={overview.summary.holdingGain} signed />
            <Metric label="累计收益" value={overview.summary.totalGain} signed />
            {!overview.summary.isComplete && (
              <p className="col-span-full text-sm text-amber-700">
                部分行情不可用，汇总可能不完整。
              </p>
            )}
            {channelId && overall && (
              <p className="col-span-full text-sm text-slate-500">
                全部渠道市值 {money(overall.summary.totalAssets)} · 今日收益{' '}
                {money(overall.summary.todayGain, true)} · 累计收益{' '}
                {money(overall.summary.totalGain, true)}
              </p>
            )}
          </section>
          <section className={`${card} space-y-3`}>
            <h2 className="font-bold">持仓明细</h2>
            {overview.positions.length === 0 && (
              <p className="text-sm text-slate-500">暂无持仓，可添加持仓开始记账。</p>
            )}
            <div className="space-y-2">
              {overview.positions.map((p) => (
                <article
                  key={p.id}
                  className="rounded-xl border border-[var(--app-shell-line)] p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button className="text-left font-bold" onClick={() => onFund(p.fundCode)}>
                      {p.fundName || p.fundCode}{' '}
                      <span className="text-xs font-normal text-slate-500">{p.fundCode}</span>
                    </button>
                    <span className="text-xs text-slate-500">
                      {p.channelName || '渠道不可用'}
                      {p.isCleared ? ' · 已清仓' : ''}
                    </span>
                    <button
                      className={button}
                      disabled={uncertain}
                      onClick={() => {
                        if (selected?.id !== p.id) {
                          setTrades([]);
                          setSelected(p);
                        }
                      }}
                    >
                      管理持仓 / 交易
                    </button>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
                    <Metric label="市值" value={p.marketValue} />
                    <Metric
                      label={`今日收益（${status(p.todayGainStatus)}）`}
                      value={p.todayGain}
                      signed
                    />
                    <Metric label="持有收益" value={p.holdingGain} signed />
                    <Metric label="累计收益" value={p.totalGain} signed />
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    份额 {p.shares} · 可用 {p.availableShares} · 在途买入 {p.pendingAmount} ·
                    预留份额 {p.pendingShares}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {p.quote.type === 'estimate'
                      ? '估值'
                      : p.quote.type === 'nav'
                        ? '净值'
                        : '行情不可用'}{' '}
                    {money(p.quote.value)} · 涨跌{' '}
                    {p.quote.changePercent == null
                      ? '—'
                      : `${p.quote.changePercent > 0 ? '+' : ''}${p.quote.changePercent}%`}{' '}
                    · 报价源：{p.quote.sourceName || '不可用'} ·{' '}
                    {p.quote.time || p.quote.date || '日期不可用'}
                  </p>
                </article>
              ))}
            </div>
          </section>
        </>
      )}
      {selected && (
        <section className={`${card} space-y-3`}>
          <div className="flex justify-between">
            <h2 className="font-bold">
              {selected.fundName || selected.fundCode} · {selected.channelName}：持仓与交易
            </h2>
            <button className={button} disabled={uncertain} onClick={() => setSelected(null)}>
              关闭
            </button>
          </div>
          <p className="text-sm">
            份额 {selected.shares} · 总成本 {selected.totalCost} · 成本单价{' '}
            {money(selected.unitPrice)} · 净值 {money(selected.nav)}（
            {selected.navDate || '日期不可用'}）
          </p>
          <PositionForm
            key={selected.id}
            channels={channels}
            position={selected}
            busy={busy || uncertain}
            onCancel={() => setSelected(null)}
            onSubmit={(body) =>
              void mutate(`/v1/positions/${selected.id}`, 'PATCH', body, () => setSelected(null))
            }
          />
          <button
            className={button}
            disabled={busy || uncertain}
            onClick={() => {
              if (window.confirm('删除持仓会同时删除其全部交易记录，确定继续吗？'))
                void mutate(`/v1/positions/${selected.id}`, 'DELETE', undefined, () =>
                  setSelected(null),
                );
            }}
          >
            删除持仓及交易
          </button>
          <TradeForm
            key={selected.id}
            position={selected}
            busy={busy}
            uncertain={uncertain}
            setUncertain={setUncertain}
            onSubmit={(path, body) => mutate(path, 'POST', body)}
          />
          <h3 className="font-bold">交易记录</h3>
          {tradeError && (
            <p role="alert">
              {tradeError}{' '}
              <button className="underline" onClick={() => void loadTrades(selected.id)}>
                重试
              </button>
            </p>
          )}
          <button type="button" className={button} onClick={() => void loadTrades(selected.id)}>
            刷新交易记录
          </button>
          {tradeLoading && <p role="status">正在加载交易记录…</p>}
          {!tradeLoading && !tradeError && trades.length === 0 && (
            <p className="text-sm text-slate-500">暂无交易记录</p>
          )}
          {trades.map((t) => (
            <div
              className="rounded-xl border border-[var(--app-shell-line)] p-3 text-sm"
              key={t.id}
            >
              <div className="flex flex-wrap justify-between gap-2">
                <strong>
                  {tradeType(t.type)} · {status(t.status)}
                </strong>
                <span>
                  录入来源：
                  {tradeSource(t.provenance ?? t.source)}
                  {t.provenance?.kind === 'legacy' && t.source && t.source !== 'legacy'
                    ? ` · ${tradeSource(t.source)}`
                    : ''}
                </span>
              </div>
              <p>
                提交 {t.submittedDate} · 申请日 {t.applicationDate} · 预计确认 {t.settlementDate}
              </p>
              <p>
                金额 {money(t.amount)} · 份额 {money(t.shares)} · 确认净值 {money(t.confirmedNav)} ·
                确认份额 {money(t.confirmedShares)}
              </p>
              {t.status === 'pending' && (
                <button
                  className={`${button} mt-2`}
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        t.switchId ? '确定同时撤销调仓两侧交易吗？' : '确定撤销这笔在途交易吗？',
                      )
                    )
                      void mutate(
                        t.switchId
                          ? `/v1/switches/${t.switchId}/trades/${t.id}`
                          : `/v1/positions/${selected.id}/trades/${t.id}`,
                        'DELETE',
                      );
                  }}
                >
                  撤销在途交易
                </button>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
function Metric({
  label,
  value,
  signed = false,
}: {
  label: string;
  value: string | null;
  signed?: boolean;
}) {
  return (
    <div>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 font-bold tabular-nums">{money(value, signed)}</div>
    </div>
  );
}

function PositionForm({
  channels,
  initialChannel,
  position,
  busy,
  onCancel,
  onSubmit,
}: {
  channels: Channel[];
  initialChannel?: string;
  position?: Position;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (body: unknown) => void;
}) {
  const [query, setQuery] = useState('');
  const [funds, setFunds] = useState<Fund[]>([]);
  const [fund, setFund] = useState<Fund | null>(null);
  const [searchError, setSearchError] = useState('');
  const [costKind, setCostKind] = useState('totalCost');
  const [cost, setCost] = useState(position?.totalCost || '');
  const search = async () => {
    setSearchError('');
    try {
      setFunds(
        (await core<Schema['FundSearchResult']>('/v1/funds/search', { query: { q: query } })).items,
      );
    } catch (e) {
      setSearchError(errorText(e));
    }
  };
  return (
    <form
      className={`${card} space-y-3`}
      onSubmit={(e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        const body = {
          shares: String(d.get('shares')),
          [costKind]: String(d.get('cost')),
          ...(position ? {} : { fundCode: fund?.code, channelId: String(d.get('channelId')) }),
        };
        if (position || fund) onSubmit(body);
      }}
    >
      <h3 className="font-bold">{position ? '校准持仓' : '添加持仓'}</h3>
      {!position && (
        <>
          <div className="flex gap-2">
            <input
              className={input}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (query.trim()) void search();
                }
              }}
              placeholder="基金代码或名称"
              aria-label="搜索基金"
            />
            <button
              className={button}
              type="button"
              disabled={!query.trim()}
              onClick={() => void search()}
            >
              搜索
            </button>
          </div>
          {searchError && (
            <p role="alert">
              {searchError}{' '}
              <button type="button" className="underline" onClick={() => void search()}>
                重试
              </button>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {funds.map((f) => (
              <button
                className={button}
                type="button"
                key={f.code}
                aria-pressed={fund?.code === f.code}
                onClick={() => setFund(f)}
              >
                {f.name} {f.code}
              </button>
            ))}
          </div>
          <p className="text-sm">
            已选基金：{fund ? `${fund.name} ${fund.code}` : '请搜索并选择基金'}
          </p>
          <label className="block text-sm">
            渠道
            <select
              className={input}
              name="channelId"
              defaultValue={initialChannel || channels[0]?.id}
              required
            >
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          份额
          <input
            className={input}
            name="shares"
            type="number"
            min={position ? '0' : '0.0001'}
            step="0.0001"
            defaultValue={position?.shares}
            required
          />
        </label>
        <label className="text-sm">
          <select
            aria-label="成本类型"
            value={costKind}
            onChange={(e) => {
              setCostKind(e.target.value);
              setCost('');
            }}
          >
            <option value="totalCost">实际总成本</option>
            <option value="unitPrice">成本单价</option>
          </select>
          <input
            className={input}
            name="cost"
            type="number"
            min="0"
            step={costKind === 'totalCost' ? '0.01' : '0.0001'}
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            required
          />
        </label>
      </div>
      <div className="flex gap-2">
        <button className={button} disabled={busy || (!position && !fund)}>
          保存
        </button>
        <button className={button} type="button" disabled={busy} onClick={onCancel}>
          取消
        </button>
      </div>
    </form>
  );
}
function TradeForm({
  position,
  busy,
  onSubmit,
  uncertain,
  setUncertain,
}: {
  position: Position;
  busy: boolean;
  uncertain: boolean;
  setUncertain: (value: boolean) => void;
  onSubmit: (path: string, body: unknown) => Promise<'success' | 'error' | 'uncertain'>;
}) {
  const [kind, setKind] = useState('buy');
  return (
    <form
      className="space-y-3 rounded-xl border border-[var(--app-shell-line)] p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (uncertain) return;
        const form = e.currentTarget;
        const d = new FormData(form);
        const date = String(d.get('date'));
        const timing = date
          ? { submittedDate: date, beforeCutoff: d.get('beforeCutoff') === 'true' }
          : {};
        const value = String(d.get('value'));
        const feeRate = String(d.get('feeRate'));
        const result =
          kind === 'switch'
            ? await onSubmit(`/v1/positions/${position.id}/switches`, {
                targetFundCode: String(d.get('targetFundCode')),
                targetChannelId: position.channelId,
                shares: value,
                outFeeRate: feeRate,
                inFeeRate: String(d.get('inFeeRate')),
                ...timing,
              })
            : await onSubmit(`/v1/positions/${position.id}/trades`, {
                type: kind,
                [kind === 'buy' ? 'amount' : 'shares']: value,
                feeRate,
                ...timing,
              });
        if (result === 'success') form.reset();
        if (result === 'uncertain') setUncertain(true);
      }}
    >
      <h3 className="font-bold">记录交易</h3>
      <label className="block text-sm">
        交易类型
        <select className={input} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="buy">买入</option>
          <option value="sell">卖出</option>
          <option value="switch">同渠道调仓</option>
        </select>
      </label>
      {kind === 'switch' && (
        <label className="block text-sm">
          目标基金代码
          <input className={input} name="targetFundCode" pattern="[0-9]{6}" required />
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          {kind === 'buy' ? '买入金额' : kind === 'sell' ? '卖出份额' : '转出份额'}
          <input
            className={input}
            name="value"
            type="number"
            min={kind === 'buy' ? '0.01' : '0.0001'}
            step={kind === 'buy' ? '0.01' : '0.0001'}
            required
          />
        </label>
        <label className="text-sm">
          {kind === 'switch' ? '转出费率（比值）' : '费率（比值）'}
          <input
            className={input}
            name="feeRate"
            type="number"
            min="0"
            max="1"
            step="0.000001"
            defaultValue="0"
            required
          />
        </label>
        {kind === 'switch' && (
          <label className="text-sm">
            转入费率（比值）
            <input
              className={input}
              name="inFeeRate"
              type="number"
              min="0"
              max="1"
              step="0.000001"
              defaultValue="0"
              required
            />
          </label>
        )}
        <label className="text-sm">
          提交日期（留空为现在）
          <input className={input} name="date" type="date" />
        </label>
        <label className="text-sm">
          提交时间
          <select className={input} name="beforeCutoff">
            <option value="true">15:00 前</option>
            <option value="false">15:00 及以后</option>
          </select>
        </label>
      </div>
      <p className="text-xs text-slate-500">
        交易提交后处于在途，确认前不会改变份额或成本。网络中断时请先查看交易记录，避免重复提交。
      </p>
      {uncertain && (
        <div role="alert" className="text-sm text-amber-700">
          提交结果不明，草稿已保留。请先刷新交易记录确认是否已创建，再决定是否重新提交。
          <button type="button" className={`${button} ml-2`} onClick={() => setUncertain(false)}>
            已核实，允许重新提交
          </button>
        </div>
      )}
      <button className={button} disabled={busy || uncertain}>
        提交交易
      </button>
    </form>
  );
}
