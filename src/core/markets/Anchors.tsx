import { useEffect, useState } from 'react';
import { core } from '../client';
interface Anchor {
  kind: 'fund' | 'index';
  code: string;
  anchorPrice: string | null;
  anchorAt: string | null;
  currentPrice: string | null;
  quoteAt: string | null;
  changeSinceAnchorPercent: string | null;
}
const button = 'rounded-full border border-[var(--app-shell-line)] px-3 py-2 text-sm';
export default function Anchors({
  revision,
  onChange,
  onFund,
}: {
  revision: number;
  onChange: () => void;
  onFund: (code: string) => void;
}) {
  const [items, setItems] = useState<Anchor[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [kind, setKind] = useState<'fund' | 'index'>('fund');
  const [code, setCode] = useState('');
  useEffect(() => {
    let active = true;
    setItems(null);
    setError('');
    void core<{ items: Anchor[] }>('/v1/watchlist-items')
      .then((data) => {
        if (active) setItems(data.items);
      })
      .catch(() => {
        if (active) setError('锚点加载失败，请重试');
      });
    return () => {
      active = false;
    };
  }, [revision, reload]);
  async function act(
    action: 'add' | 'delete' | 'reanchor',
    targetKind: Anchor['kind'],
    targetCode: string,
  ) {
    if (
      action !== 'add' &&
      !window.confirm(action === 'delete' ? '确定移除此锚点？' : '确定以当前价格重新设置锚点？')
    )
      return;
    setError('');
    setBusy(true);
    try {
      const path = `/v1/watchlist-items/${targetKind}/${encodeURIComponent(targetCode)}`;
      await core(action === 'reanchor' ? `${path}/reanchor` : path, {
        method: action === 'add' ? 'PUT' : action === 'delete' ? 'DELETE' : 'POST',
      });
      setReload((n) => n + 1);
      onChange();
    } catch {
      setError('锚点操作失败，请重试');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="glass-card mt-3 rounded-3xl p-4 md:p-5">
      <h2 className="font-semibold">基金与指数锚点</h2>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-500">
          {error}{' '}
          <button className="underline" onClick={() => setReload((n) => n + 1)}>
            重试
          </button>
        </p>
      )}
      {items === null ? (
        <p className="mt-3 text-sm">正在加载锚点…</p>
      ) : items.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--app-shell-muted)]">暂无锚点</p>
      ) : (
        items.map((item) => (
          <div
            key={`${item.kind}:${item.code}`}
            className="flex flex-wrap items-center gap-2 border-b border-[var(--app-shell-line)] py-3 text-sm"
          >
            <button
              className="font-semibold"
              disabled={item.kind === 'index'}
              onClick={() => onFund(item.code)}
            >
              {item.kind === 'fund' ? '基金' : '指数'} {item.code}
            </button>
            <span>
              锚点 {item.anchorPrice ?? '暂无'}（{item.anchorAt ?? '暂无日期'}） · 现价{' '}
              {item.currentPrice ?? '暂无'}（{item.quoteAt ?? '暂无日期'}） · 锚点收益{' '}
              {item.changeSinceAnchorPercent == null ? '暂无' : `${item.changeSinceAnchorPercent}%`}
            </span>
            <div className="ml-auto flex gap-2">
              <button
                disabled={busy}
                className={button}
                onClick={() => void act('reanchor', item.kind, item.code)}
              >
                重新锚定
              </button>
              <button
                disabled={busy}
                className={button}
                onClick={() => void act('delete', item.kind, item.code)}
              >
                移除
              </button>
            </div>
          </div>
        ))
      )}
      <form
        className="mt-4 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (code) void act('add', kind, code);
        }}
      >
        <select
          aria-label="锚点类型"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as Anchor['kind']);
            setCode('');
          }}
          className={button}
        >
          <option value="fund">基金</option>
          <option value="index">指数</option>
        </select>
        {kind === 'fund' ? (
          <input
            aria-label="基金代码"
            placeholder="六位基金代码"
            pattern="[0-9]{6}"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={button}
          />
        ) : (
          <select
            aria-label="指数"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={button}
          >
            <option value="">选择指数</option>
            <option value="000001.SH">上证指数</option>
            <option value="399001.SZ">深证成指</option>
            <option value="399006.SZ">创业板指</option>
            <option value="HSI.HK">恒生指数</option>
          </select>
        )}
        <button disabled={busy} className={button}>
          添加锚点
        </button>
      </form>
    </section>
  );
}
