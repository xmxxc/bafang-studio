import { useEffect, useState } from 'react';
import { core } from '../client';
import { errorText } from './errors';

export default function AccountData({ onLogout }: { onLogout: () => void }) {
  const [status, setStatus] = useState<{ pending: boolean; deleteAt: string | null } | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    core<{ pending: boolean; deleteAt: string | null }>('/v1/me/deletion')
      .then((value) => {
        if (active) setStatus(value);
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
      <h2 className="font-semibold">账户数据</h2>
      {error && (
        <p role="alert" className="text-red-500">
          {error}
        </p>
      )}
      <button
        disabled={busy}
        className="rounded-xl px-4 py-2 text-sm bg-gray-100 dark:bg-gray-700"
        onClick={() =>
          void run(async () => {
            const data = await core<unknown>('/v1/me/export');
            const url = URL.createObjectURL(
              new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
            );
            const link = document.createElement('a');
            link.href = url;
            link.download = '账户数据.json';
            link.click();
            URL.revokeObjectURL(url);
          })
        }
      >
        导出我的数据
      </button>
      <h3 className="font-medium">注销账户</h3>
      {status === null ? (
        <p>正在读取注销状态…</p>
      ) : status.pending ? (
        <p>
          账户将在 {status.deleteAt ? new Date(status.deleteAt).toLocaleString() : '待确认的时间'}{' '}
          注销。冷静期内重新通过原登录方式登录即可恢复账户。
        </p>
      ) : (
        <>
          <p className="text-sm text-gray-500">
            提交后立即退出，账户进入七天冷静期。期间重新通过原登录方式登录可恢复账户。
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await core('/v1/me/deletion', { method: 'POST', body: { confirm: true } });
                onLogout();
              });
            }}
          >
            <label className="block text-sm">
              输入“注销账户”以确认
              <input
                className="block w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-transparent px-3 py-2"
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </label>
            <button
              className="mt-2 text-sm text-red-500 disabled:opacity-50"
              disabled={busy || confirmation !== '注销账户'}
            >
              确认注销账户
            </button>
          </form>
        </>
      )}
    </section>
  );
}
