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
  revealable?: boolean;
};
const button =
  'rounded-xl px-4 py-2 text-sm font-medium bg-[var(--color-primary)] text-white disabled:opacity-50';
function connectionPrompt(token?: string) {
  const credential = token
    ? `请将以下令牌保存在当前客户端的私有连接配置中，用作 Authorization 请求头的 Bearer 令牌。仅向该 MCP 服务发送令牌，回复中请省略令牌原文。令牌值为：
${token}
`
    : '请指导我在当前客户端的私有连接配置中填入我的令牌，使用 Authorization: Bearer <令牌> 连接。';
  return `请帮我把八方来财接入当前 MCP 客户端，使用 Streamable HTTP 连接 ${mcpHref()}。${credential}连接后调用 watchlist_list 列出我的自选基金，验证只需查询。`;
}

export default function AccessTokens() {
  const [items, setItems] = useState<Token[] | null>(null);
  const [name, setName] = useState('');
  const [scope, setScope] = useState<'read' | 'write'>('read');
  const [confirmed, setConfirmed] = useState(false);
  const [shown, setShown] = useState<{ id: string; token: string } | null>(null);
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
      <p className="text-sm text-gray-500">只读令牌可以查询数据；读写令牌还可以修改自选和账本。</p>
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
                {item.name} · {item.scope === 'write' ? '读写' : '只读'} ·{' '}
                {item.revokedAt ? '已撤销' : '有效'}
                <span className="block text-xs text-gray-500">
                  创建于 {new Date(item.createdAt).toLocaleString()}{' '}
                  {item.lastUsedAt && `· 最近使用 ${new Date(item.lastUsedAt).toLocaleString()}`}
                </span>
              </span>
              {!item.revokedAt && !item.revealable && shown?.id !== item.id && (
                <span className="text-sm text-gray-500">
                  旧版令牌仅保存了摘要。如需再次查看原文，请创建新令牌。
                </span>
              )}
              {!item.revokedAt && item.revealable && shown?.id !== item.id && (
                <button
                  type="button"
                  className="method-action"
                  disabled={busy}
                  aria-label={`查看令牌 ${item.name}`}
                  onClick={() =>
                    void run(async () => {
                      setShown(null);
                      const result = await core<{ token: string }>(
                        `/v1/me/access-tokens/${encodeURIComponent(item.id)}/reveal`,
                        { method: 'POST' },
                      );
                      setShown({ id: item.id, token: result.token });
                    })
                  }
                >
                  查看令牌
                </button>
              )}
              {!item.revokedAt && (
                <button
                  disabled={busy}
                  className="text-red-500 text-sm"
                  onClick={() =>
                    void run(async () => {
                      await core(`/v1/me/access-tokens/${encodeURIComponent(item.id)}`, {
                        method: 'DELETE',
                      });
                      setShown((previous) => (previous?.id === item.id ? null : previous));
                      setItems(
                        (previous) =>
                          previous?.map((row) =>
                            row.id === item.id
                              ? { ...row, revokedAt: new Date().toISOString(), revealable: false }
                              : row,
                          ) ?? null,
                      );
                      await load();
                      setNotice('令牌已撤销。');
                    })
                  }
                >
                  撤销 {item.name}
                </button>
              )}
              {!item.revokedAt && shown?.id === item.id && (
                <div
                  role="group"
                  aria-label={`${item.name} 的令牌`}
                  className="w-full min-w-0 rounded-xl border border-amber-400 p-3 space-y-2"
                >
                  <p>
                    {item.revealable
                      ? '登录同一账户，可在其他设备查看此令牌。'
                      : '请保存此令牌，旧版签发的原文只能查看一次。'}
                  </p>
                  <code className="block break-all">{shown.token}</code>
                  <p className="text-sm">
                    含令牌的提示词仅供你信任的 Agent 使用，粘贴后对话记录可能保留令牌。
                  </p>
                  <button
                    type="button"
                    className={button}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(shown.token);
                        setNotice('已复制令牌。');
                      } catch {
                        setError('复制失败，请手动复制。');
                      }
                    }}
                  >
                    复制令牌
                  </button>{' '}
                  <button
                    type="button"
                    className="method-action"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(connectionPrompt(shown.token));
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
                      setShown(null);
                      setNotice('');
                    }}
                  >
                    关闭
                  </button>
                </div>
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
            setShown({ id: result.item.id, token: result.token });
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
            <option value="write">读写</option>
          </select>
        </label>
        {scope === 'write' && (
          <label className="block text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />{' '}
            我确认允许此令牌修改自选和账本
          </label>
        )}
        <button
          className={button}
          disabled={busy || !name.trim() || (scope === 'write' && !confirmed)}
        >
          创建令牌
        </button>
      </form>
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
