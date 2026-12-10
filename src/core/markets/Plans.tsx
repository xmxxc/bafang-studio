import { useEffect, useState } from 'react';
import { core } from '../client';
import type { components } from '../schema';

type Channel = components['schemas']['Channel'];
interface Plan {
  id: string;
  channelId: string;
  fundCode: string;
  amount: string;
  frequency: 'daily' | 'weekly' | 'monthly';
  frequencyDay?: number | null;
  startDate?: string | null;
  feeRate?: string | null;
  active: boolean;
}
const input =
  'w-full rounded-xl border border-[var(--app-shell-line)] bg-[var(--app-shell-panel-strong)] px-3 py-2 text-sm';
const button = 'rounded-full border border-[var(--app-shell-line)] px-3 py-2 text-sm';
const initial = {
  channelId: '',
  fundCode: '',
  amount: '',
  frequency: 'monthly' as Plan['frequency'],
  frequencyDay: '',
  startDate: '',
  feeRate: '',
  active: true,
};
export default function Plans({
  revision,
  onChange,
  onFund,
}: {
  revision: number;
  onChange: () => void;
  onFund: (code: string) => void;
}) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [form, setForm] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setPlans(null);
    setError('');
    void Promise.all([
      core<{ items: Plan[] }>('/v1/recurring-plans'),
      core<{ items: Channel[] }>('/v1/channels'),
    ])
      .then(([p, c]) => {
        if (active) {
          setPlans(p.items);
          setChannels(c.items);
        }
      })
      .catch(() => {
        if (active) setError('定投计划加载失败，请重试');
      });
    return () => {
      active = false;
    };
  }, [revision, reload]);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    const day = Number(form.frequencyDay);
    if (
      !/^\d{6}$/.test(form.fundCode) ||
      !form.channelId ||
      !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(form.amount) ||
      !/[1-9]/.test(form.amount) ||
      (form.feeRate !== '' && !/^(?:0(?:\.\d{1,6})?|1(?:\.0{1,6})?)$/.test(form.feeRate)) ||
      (form.frequency !== 'daily' &&
        (!Number.isInteger(day) || day < 1 || day > (form.frequency === 'weekly' ? 7 : 31)))
    ) {
      setError('请检查基金代码、渠道、金额、费率和定投日期');
      return;
    }
    setBusy(true);
    setError('');
    const body = {
      channelId: form.channelId,
      fundCode: form.fundCode,
      amount: form.amount,
      frequency: form.frequency,
      ...(form.frequency === 'daily' ? {} : { frequencyDay: day }),
      ...(form.startDate ? { startDate: form.startDate } : {}),
      ...(form.feeRate ? { feeRate: form.feeRate } : {}),
      active: form.active,
    };
    try {
      await core(
        editing ? `/v1/recurring-plans/${encodeURIComponent(editing)}` : '/v1/recurring-plans',
        { method: editing ? 'PUT' : 'POST', body },
      );
      setForm(initial);
      setEditing(null);
      setReload((n) => n + 1);
      onChange();
    } catch {
      setError('保存计划失败，请检查输入后重试');
    } finally {
      setBusy(false);
    }
  }
  async function change(plan: Plan, remove: boolean) {
    if (remove && !window.confirm('确定删除此定投计划？')) return;
    setBusy(true);
    setError('');
    try {
      await core(
        `/v1/recurring-plans/${encodeURIComponent(plan.id)}`,
        remove ? { method: 'DELETE' } : { method: 'PUT', body: { active: !plan.active } },
      );
      setReload((n) => n + 1);
      onChange();
    } catch {
      setError('操作失败，请重试');
    } finally {
      setBusy(false);
    }
  }
  function edit(plan: Plan) {
    setEditing(plan.id);
    setForm({
      channelId: plan.channelId,
      fundCode: plan.fundCode,
      amount: plan.amount,
      frequency: plan.frequency,
      frequencyDay: plan.frequencyDay?.toString() ?? '',
      startDate: plan.startDate ?? '',
      feeRate: plan.feeRate ?? '',
      active: plan.active,
    });
  }
  return (
    <section className="glass-card mt-3 rounded-3xl p-4 md:p-5">
      <h2 className="font-semibold">定投计划</h2>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-500">
          {error}{' '}
          <button className="underline" onClick={() => setReload((n) => n + 1)}>
            重试
          </button>
        </p>
      )}
      {plans === null ? (
        <p className="mt-3 text-sm">正在加载计划…</p>
      ) : plans.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--app-shell-muted)]">暂无定投计划</p>
      ) : (
        plans.map((plan) => (
          <div
            key={plan.id}
            className="flex flex-wrap items-center gap-2 border-b border-[var(--app-shell-line)] py-3 text-sm"
          >
            <button className="font-semibold" onClick={() => onFund(plan.fundCode)}>
              {plan.fundCode}
            </button>
            <span>
              {channels.find((c) => c.id === plan.channelId)?.name ?? plan.channelId} ·{' '}
              {plan.amount} 元 ·{' '}
              {plan.frequency === 'daily'
                ? '每日'
                : plan.frequency === 'weekly'
                  ? `每周 ${plan.frequencyDay}`
                  : `每月 ${plan.frequencyDay} 日`}{' '}
              · {plan.active ? '启用' : '停用'}
            </span>
            <div className="ml-auto flex gap-2">
              <button disabled={busy} className={button} onClick={() => edit(plan)}>
                编辑
              </button>
              <button disabled={busy} className={button} onClick={() => void change(plan, false)}>
                {plan.active ? '停用' : '启用'}
              </button>
              <button disabled={busy} className={button} onClick={() => void change(plan, true)}>
                删除
              </button>
            </div>
          </div>
        ))
      )}
      <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-2">
        <h3 className="font-semibold sm:col-span-2">{editing ? '编辑计划' : '新建计划'}</h3>
        <label className="text-sm">
          基金代码
          <input
            className={input}
            value={form.fundCode}
            onChange={(e) => setForm({ ...form, fundCode: e.target.value })}
            required
            maxLength={6}
          />
        </label>
        <label className="text-sm">
          渠道
          <select
            className={input}
            value={form.channelId}
            onChange={(e) => setForm({ ...form, channelId: e.target.value })}
            required
          >
            <option value="">选择渠道</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          每次金额（元）
          <input
            className={input}
            inputMode="decimal"
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
            required
          />
        </label>
        <label className="text-sm">
          频率
          <select
            className={input}
            value={form.frequency}
            onChange={(e) =>
              setForm({ ...form, frequency: e.target.value as Plan['frequency'], frequencyDay: '' })
            }
          >
            <option value="daily">每日</option>
            <option value="weekly">每周</option>
            <option value="monthly">每月</option>
          </select>
        </label>
        {form.frequency !== 'daily' && (
          <label className="text-sm">
            {form.frequency === 'weekly' ? '星期（1–7）' : '日期（1–31）'}
            <input
              className={input}
              type="number"
              min="1"
              max={form.frequency === 'weekly' ? 7 : 31}
              value={form.frequencyDay}
              onChange={(e) => setForm({ ...form, frequencyDay: e.target.value })}
              required
            />
          </label>
        )}
        <label className="text-sm">
          开始日期
          <input
            className={input}
            type="date"
            value={form.startDate}
            onChange={(e) => setForm({ ...form, startDate: e.target.value })}
          />
        </label>
        <label className="text-sm">
          费率（小数，可留空）
          <input
            className={input}
            inputMode="decimal"
            value={form.feeRate}
            onChange={(e) => setForm({ ...form, feeRate: e.target.value })}
          />
        </label>
        <div className="flex gap-2 sm:col-span-2">
          <button className={button} disabled={busy}>
            保存计划
          </button>
          {editing && (
            <button
              type="button"
              className={button}
              onClick={() => {
                setEditing(null);
                setForm(initial);
              }}
            >
              取消编辑
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
