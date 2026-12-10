import { useEffect, useState } from 'react';
import { core, mcpHref } from '../client';
import { errorText } from './errors';

type Token = {
  id: string;
  name: string;
  scope: 'read' | 'write';
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};
const button =
  'rounded-xl px-4 py-2 text-sm font-medium bg-[var(--color-primary)] text-white disabled:opacity-50';
function connectionPrompt(token?: string) {
  const credential = token
    ? `请将以下令牌保存到本机凭据配置，并通过 BAFANG_MCP_TOKEN 作为 Bearer 令牌使用。仅向该 MCP 服务发送令牌，回复中请省略令牌原文。令牌值为：
${token}
`
    : '请用本机环境变量 BAFANG_MCP_TOKEN 提供 Bearer 令牌。如果还没设置，请指导我在本机私下填入令牌；聊天中只使用变量名。';
  return `请帮我把八方来财接入当前 MCP 客户端，使用 Streamable HTTP 连接 ${mcpHref()}。${credential}连接后调用 watchlist_list 列出我的自选基金，验证只需查询。`;
}

export default function AccessTokens() {
  const [items, setItems] = useState<Token[] | null>(null);
  const [name, setName] = useState('');
  const [scope, setScope] = useState<'read' | 'write'>('read');
  const [confirmed, setConfirmed] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const agentPrompt = connectionPrompt();
  const load = async () => {
    const result = await core<{ items: Token[] }>('/v1/me/access-tokens');
    setItems(result.items);
  };
  useEffect(() => {
    let active = true;
    core<{ items: Token[] }>('/v1/me/access-tokens')
      .then((result) => {
        if (active) setItems(result.items);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, []);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="rounded-2xl bg-white dark:bg-gray-800 p-4 space-y-3 shadow-sm">
      <h2 className="font-semibold">MCP 访问令牌</h2>
      <p className="text-sm text-gray-500">令牌用于连接自己的 MCP 客户端。只读令牌不能记账。</p>
      {error && (
        <p role="alert" className="text-red-500">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {items === null ? (
        <p>正在加载令牌…</p>
      ) : items.length === 0 ? (
        <p>暂无令牌</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {item.name} · {item.scope === 'write' ? '可记账' : '只读'} ·{' '}
                {item.revokedAt ? '已撤销' : '有效'}
                <span className="block text-xs text-gray-500">
                  创建于 {new Date(item.createdAt).toLocaleString()}{' '}
                  {item.lastUsedAt && `· 最近使用 ${new Date(item.lastUsedAt).toLocaleString()}`}
                </span>
              </span>
              {!item.revokedAt && (
                <button
                  disabled={busy}
                  className="text-red-500 text-sm"
                  onClick={() =>
                    void run(async () => {
                      await core(`/v1/me/access-tokens/${encodeURIComponent(item.id)}`, {
                        method: 'DELETE',
                      });
                      await load();
                      setNotice('令牌已撤销。');
                    })
                  }
                >
                  撤销 {item.name}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const result = await core<{ token: string; item: Token }>('/v1/me/access-tokens', {
              method: 'POST',
              body: { name: name.trim(), scope },
            });
            setSecret(result.token);
            setItems((previous) => [result.item, ...(previous ?? [])]);
            setName('');
            setScope('read');
            setConfirmed(false);
          });
        }}
      >
        <label className="block text-sm">
          令牌名称
          <input
            required
            maxLength={100}
            className="block w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-transparent px-3 py-2"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          权限{' '}
          <select
            value={scope}
            onChange={(e) => {
              setScope(e.target.value as 'read' | 'write');
              setConfirmed(false);
            }}
          >
            <option value="read">只读</option>
            <option value="write">可记账</option>
          </select>
        </label>
        {scope === 'write' && (
          <label className="block text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />{' '}
            我确认允许此令牌记账
          </label>
        )}
        <button
          className={button}
          disabled={busy || !!secret || !name.trim() || (scope === 'write' && !confirmed)}
        >
          创建令牌
        </button>
      </form>
      {secret && (
        <div
          role="dialog"
          aria-label="新令牌"
          className="rounded-xl border border-amber-400 p-3 space-y-2"
        >
          <p>请立即复制令牌，关闭后无法再次查看。</p>
          <code className="block break-all">{secret}</code>
          <p className="text-sm">
            含令牌的提示词仅供你信任的 Agent 使用，粘贴后对话记录可能保留令牌。
          </p>
          <button
            type="button"
            className={button}
            onClick={() =>
              void navigator.clipboard
                .writeText(secret)
                .then(() => setNotice('已复制令牌。'))
                .catch(() => setError('复制失败，请手动复制。'))
            }
          >
            复制令牌
          </button>{' '}
          <button
            type="button"
            className="method-action"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(connectionPrompt(secret));
                setNotice('已复制含令牌的提示词。');
              } catch {
                setError('复制失败。可手动复制上方令牌，配合下方的通用提示词使用。');
              }
            }}
          >
            复制含令牌的提示词
          </button>{' '}
          <button
            type="button"
            onClick={() => {
              setSecret(null);
              setNotice('');
            }}
          >
            关闭
          </button>
        </div>
      )}
      <details className="border-t border-[var(--app-shell-line)] pt-3 text-sm">
        <summary className="cursor-pointer font-medium">如何让 Agent 连接？</summary>
        <p className="my-3 select-text break-words leading-relaxed">{agentPrompt}</p>
        <button
          type="button"
          className="method-action"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(agentPrompt);
              setCopyStatus('已复制，可以粘贴给 Agent。');
            } catch {
              setCopyStatus('请选中上方提示词，手动复制。');
            }
          }}
        >
          复制提示词
        </button>
        <span role="status" className="text-[var(--app-shell-muted)]">
          {copyStatus}
        </span>
      </details>
    </section>
  );
}
