import { useEffect, useRef, useState } from 'react';
import { core, CoreError } from './client';
import type { StudioAccount } from './client';
import { buildImport, parseBackup, previewLegacy, readLegacySnapshot } from './migration/legacy';
import type { ImportEnvelope, ImportReport, LegacySnapshot } from './migration/legacy';

interface Prepared {
  accountId: string;
  envelope: ImportEnvelope;
  report: ImportReport | null;
  remaining?: ImportEnvelope[];
  batchNumber?: number;
  total?: number;
  expiresAt?: number;
  needsReview?: boolean;
  uncertain?: boolean;
}
const button = 'rounded-xl border border-[var(--app-shell-line)] px-4 py-2 disabled:opacity-50';
const recoveryKey = (id: string) => `studio-import-recovery-v1:${id}`;
const retentionMs = 7 * 24 * 60 * 60 * 1000;

export default function LegacyMigration({
  account,
  onChange,
}: {
  account: StudioAccount;
  onChange: () => void;
}) {
  const [snapshot, setSnapshot] = useState<LegacySnapshot | null>(null);
  const [snapshotDate, setSnapshotDate] = useState('');
  const [planChannel, setPlanChannel] = useState('');
  const [fundChannels, setFundChannels] = useState<Record<string, string>>({});
  const [channelLinks, setChannelLinks] = useState<Record<string, string>>({});
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const currentAccount = useRef(account.id);
  currentAccount.current = account.id;
  const preview = snapshot ? previewLegacy(snapshot) : null;
  useEffect(() => {
    setSnapshot(null);
    setPrepared(null);
    setConfirmed(false);
    setError('');
    setChannelLinks({});
    setFundChannels({});
    setPlanChannel('');
    const raw = localStorage.getItem(recoveryKey(account.id));
    if (raw) {
      try {
        const saved = JSON.parse(raw) as Prepared;
        if (saved.expiresAt && saved.expiresAt <= Date.now()) {
          localStorage.removeItem(recoveryKey(account.id));
          setError('本地恢复记录已过期并清除，请重新读取原始备份预览');
        }
      } catch {
        setError('本地恢复记录无效，请检查浏览器数据');
      }
    }
  }, [account.id]);
  function invalidate() {
    setPrepared(null);
    setConfirmed(false);
    setWarnings([]);
    setError('');
  }
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请重试');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function verifyAccount(id: string) {
    const me = await core<{ user: { id: string } }>('/v1/me');
    if (me.user.id !== id || currentAccount.current !== id)
      throw new Error('当前登录账号已变化，请重新预览');
  }
  function validateReport(report: ImportReport, envelope: ImportEnvelope) {
    if (
      report.sourceId !== envelope.sourceId ||
      report.batchId !== envelope.batchId ||
      !/^[a-f0-9]{64}$/.test(report.digest) ||
      !['previewed', 'committed'].includes(report.status) ||
      !Array.isArray(report.accepted) ||
      !Array.isArray(report.conflicts) ||
      !Array.isArray(report.unsupported)
    )
      throw new Error('服务端返回的导入报告无效');
  }
  function save(result: Prepared) {
    localStorage.setItem(recoveryKey(result.accountId), JSON.stringify(result));
    if (currentAccount.current === result.accountId) {
      setPrepared(result);
      setConfirmed(false);
    }
  }
  function loadSnapshot(value: LegacySnapshot) {
    invalidate();
    setSnapshot(value);
    setPlanChannel('');
    setFundChannels({});
    setChannelLinks({});
  }
  function download() {
    if (!snapshot) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'studio-legacy-backup-v1.json';
    link.click();
    URL.revokeObjectURL(url);
  }
  async function doPreview() {
    if (!snapshot) return;
    const id = account.id;
    const existing = localStorage.getItem(recoveryKey(id));
    if (existing) {
      const saved = JSON.parse(existing) as Prepared;
      if (saved.expiresAt && saved.expiresAt <= Date.now()) {
        localStorage.removeItem(recoveryKey(id));
        throw new Error('本地恢复记录已过期并清除，请再次预览');
      }
      throw new Error('存在未完成的导入，请先查询或恢复上次导入状态');
    }
    await verifyAccount(id);
    const result = await buildImport(snapshot, {
      snapshotDate,
      planChannel,
      channelLinks,
      fundChannels,
    });
    setWarnings(result.warnings);
    const next: Prepared = {
      accountId: id,
      envelope: result.envelopes[0],
      report: null,
      remaining: result.envelopes.slice(1),
      batchNumber: 1,
      total: result.envelopes.length,
      expiresAt: Date.now() + retentionMs,
    };
    save(next);
    await previewBatch(next);
  }
  async function previewBatch(target: Prepared) {
    await verifyAccount(target.accountId);
    const report = await core<ImportReport>('/v1/me/imports/preview', {
      method: 'POST',
      body: target.envelope,
    });
    validateReport(report, target.envelope);
    if (currentAccount.current !== target.accountId) throw new Error('账号已变化，请重新预览');
    if (report.status === 'committed') finishBatch(target, report);
    else save({ ...target, report, needsReview: false });
  }
  function finishBatch(target: Prepared, report: ImportReport) {
    const remaining = target.remaining ?? [];
    if (remaining.length) {
      const next: Prepared = {
        ...target,
        envelope: remaining[0],
        report: null,
        remaining: remaining.slice(1),
        batchNumber: (target.batchNumber ?? 1) + 1,
        needsReview: false,
      };
      localStorage.setItem(recoveryKey(target.accountId), JSON.stringify(next));
      if (currentAccount.current === target.accountId) {
        setPrepared({ ...target, report });
        setConfirmed(false);
      }
    } else {
      localStorage.removeItem(recoveryKey(target.accountId));
      if (currentAccount.current === target.accountId) {
        setPrepared({ ...target, report });
        setConfirmed(false);
      }
    }
    if (currentAccount.current === target.accountId) onChange();
  }

  async function recover() {
    const id = account.id;
    const raw = localStorage.getItem(recoveryKey(id));
    if (!raw) throw new Error('当前账号没有可恢复的导入记录');
    const saved = JSON.parse(raw) as Prepared;
    if (saved.accountId !== id || !saved.envelope) throw new Error('本地恢复记录无效');
    if (saved.expiresAt && saved.expiresAt <= Date.now()) {
      localStorage.removeItem(recoveryKey(id));
      throw new Error('本地恢复记录已过期并清除，请重新读取原始备份预览');
    }
    if (saved.report) validateReport(saved.report, saved.envelope);
    await verifyAccount(id);
    if (!saved.report || saved.needsReview) {
      save(saved);
      return;
    }
    save(saved);
    try {
      const report = await core<ImportReport>(
        `/v1/me/imports/${encodeURIComponent(saved.envelope.batchId)}`,
      );
      validateReport(report, saved.envelope);
      if (report.status === 'committed') finishBatch(saved, report);
      else save({ ...saved, report });
    } catch (e) {
      if (e instanceof CoreError && e.status === 404) {
        save(saved);
        throw new Error('服务端尚无该批次，可在核对后使用原预览重试');
      }
      throw e;
    }
  }
  async function commit() {
    if (
      !prepared ||
      !confirmed ||
      prepared.accountId !== account.id ||
      !prepared.report ||
      prepared.needsReview ||
      prepared.report.status !== 'previewed'
    )
      return;
    const target = prepared;
    await verifyAccount(target.accountId);
    save({ ...target, uncertain: true });
    try {
      const report = await core<ImportReport>('/v1/me/imports/commit', {
        method: 'POST',
        body: { ...target.envelope, digest: target.report!.digest },
      });
      validateReport(report, target.envelope);
      if (report.status !== 'committed' || report.digest !== target.report!.digest)
        throw new Error('服务端未确认导入完成，请查询状态');
      finishBatch(target, report);
    } catch (e) {
      if (e instanceof CoreError && e.status === 409) {
        save({ ...target, needsReview: true, uncertain: false });
        throw new Error('导入条件已变化，请重新预览');
      }
      throw new Error('提交结果尚未确认，请查询导入状态；重试将使用同一批次。');
    }
  }
  return (
    <section className="space-y-4 p-4 text-sm text-[var(--app-shell-ink)]">
      <h2 className="text-lg font-bold">迁移本地数据</h2>
      <p>
        目标账号：{account.nickname || account.id}（{account.id}）
      </p>
      <p>
        旧站和本站地址不同时，浏览器无法直接读取旧站数据库。请在原站导出迁移备份，再选择文件。旧数据库只读，原始资料会保留。
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          className={button}
          disabled={
            busy || !!(prepared && (!prepared.report || prepared.report.status === 'previewed'))
          }
          onClick={() =>
            void run(async () => {
              const data = await readLegacySnapshot();
              if (data) loadSnapshot(data);
              else throw new Error('此浏览器没有找到旧数据库');
            })
          }
        >
          读取本地数据
        </button>
        <label className={button}>
          选择迁移备份
          <input
            aria-label="选择迁移备份"
            type="file"
            accept="application/json,.json"
            disabled={
              busy || !!(prepared && (!prepared.report || prepared.report.status === 'previewed'))
            }
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file)
                void run(async () => {
                  if (file.size > 20 * 1024 * 1024) throw new Error('备份文件超过 20 MB');
                  loadSnapshot(parseBackup(await file.text()));
                });
            }}
          />
        </label>
        <button className={button} disabled={busy} onClick={() => void run(recover)}>
          查询或恢复上次导入状态
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">正在处理…</p>}
      {snapshot && preview && (
        <div className="space-y-3">
          <p>
            已读取数据库版本 {snapshot.schemaVersion}。渠道 {preview.accounts.length} 条，持仓{' '}
            {preview.funds.length} 条，自选 {preview.watchlists.length} 条。来源：
            {snapshot.sourceId}
          </p>
          <button
            className={button}
            disabled={
              busy || !!(prepared && (!prepared.report || prepared.report.status === 'previewed'))
            }
            onClick={download}
          >
            下载原始数据备份（JSON v1）
          </button>
          <label className="block">
            核实持仓快照日期{' '}
            <input
              type="date"
              value={snapshotDate}
              disabled={
                busy || !!(prepared && (!prepared.report || prepared.report.status === 'previewed'))
              }
              onChange={(e) => {
                invalidate();
                setSnapshotDate(e.target.value);
              }}
            />
          </label>
          <h3 className="font-bold">渠道及持仓</h3>
          <ul>
            {preview.accounts.map((a) => (
              <li key={a.id}>
                {a.name}（原 ID：{a.id}）
              </li>
            ))}
            {preview.funds.map((f) => (
              <li key={f.id}>
                {f.name}（{f.code}） · {f.platform} · 份额 {f.holdingShares} · 成本单价{' '}
                {f.costPrice}
                {preview.accounts.filter((a) => a.name === f.platform).length > 1 && (
                  <label>
                    选择渠道{' '}
                    <select
                      value={fundChannels[String(f.id)] ?? ''}
                      disabled={
                        busy ||
                        !!(prepared && (!prepared.report || prepared.report.status === 'previewed'))
                      }
                      onChange={(e) => {
                        invalidate();
                        setFundChannels({ ...fundChannels, [String(f.id)]: e.target.value });
                      }}
                    >
                      <option value="">请选择</option>
                      {preview.accounts
                        .filter((a) => a.name === f.platform)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}（{a.id}）
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </li>
            ))}
          </ul>
          {Boolean(snapshot.stores.investmentPlans?.length) && (
            <label className="block">
              定投计划所属渠道{' '}
              <select
                value={planChannel}
                disabled={
                  busy ||
                  !!(prepared && (!prepared.report || prepared.report.status === 'previewed'))
                }
                onChange={(e) => {
                  invalidate();
                  setPlanChannel(e.target.value);
                }}
              >
                <option value="">请选择</option>
                {preview.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}（{a.id}）
                  </option>
                ))}
              </select>
              ；导入后保持停用。
            </label>
          )}
          <h3 className="font-bold">自选</h3>
          <ul>
            {preview.watchlists.map((w) => (
              <li key={w.id}>
                {w.name}（{w.code}） · 锚点 {w.anchorPrice} · {w.anchorDate}
              </li>
            ))}
          </ul>
          {preview.conflicts.map((c) => (
            <p key={c}>{c}</p>
          ))}
          <p>
            无法识别 {preview.invalid} 条；其他数据表：
            {preview.otherStores.map((s) => `${s.name} ${s.count} 条`).join('、') || '无'}
            。原始数据保留在备份中。
          </p>
          <button
            className={`${button} bg-[var(--app-accent)] text-white`}
            disabled={
              busy || !!(prepared && (!prepared.report || prepared.report.status === 'previewed'))
            }
            onClick={() => void run(doPreview)}
          >
            发送到 Core 预览
          </button>
        </div>
      )}
      {warnings.map((w, i) => (
        <p key={i}>{w}</p>
      ))}
      {prepared &&
        prepared.accountId === account.id &&
        (!prepared.report || prepared.needsReview ? (
          <div className="space-y-3">
            <p>
              第 {prepared.batchNumber ?? 1} / {prepared.total ?? 1} 批等待服务端预览。
            </p>
            <button
              className={button}
              disabled={busy}
              onClick={() => void run(() => previewBatch(prepared))}
            >
              预览当前批次
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <h3 className="font-bold">
              {prepared.report.status === 'committed' ? '导入回执' : 'Core 预览结果'}
            </h3>
            <p>
              第 {prepared.batchNumber ?? 1} / {prepared.total ?? 1} 批；批次：
              {prepared.envelope.batchId}
            </p>
            {(['accepted', 'conflicts', 'unsupported'] as const).map((group) => (
              <div key={group}>
                <h4 className="font-bold">
                  {group === 'accepted' ? '可处理' : group === 'conflicts' ? '冲突' : '不支持'}（
                  {prepared.report[group].length}）
                </h4>
                <ul>
                  {prepared.report[group].map((item, i) => (
                    <li key={i}>
                      {item.kind} / {item.externalId}：{item.action || item.code} {item.reason}{' '}
                      {item.targetId && `目标 ${item.targetId}`}
                      {group === 'conflicts' &&
                        item.kind === 'channels' &&
                        item.targetId &&
                        !prepared.uncertain &&
                        snapshot && (
                          <button
                            className={button}
                            disabled={busy}
                            onClick={() => {
                              localStorage.removeItem(recoveryKey(account.id));
                              setChannelLinks({
                                ...channelLinks,
                                [item.externalId]: item.targetId!,
                              });
                              invalidate();
                            }}
                          >
                            关联此已有渠道并重新预览
                          </button>
                        )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {prepared.report.status === 'previewed' && (
              <>
                <label className="block">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    disabled={busy}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />{' '}
                  我已核对以上结果，确认将可处理的记录导入账号 {account.id}
                </label>
                <button
                  className={`${button} bg-[var(--app-accent)] text-white`}
                  disabled={busy || !confirmed}
                  onClick={() => void run(commit)}
                >
                  确认导入
                </button>
              </>
            )}
            {prepared.report.status === 'committed' && (
              <>
                <p role="status">本批导入已完成：{prepared.report.committedAt}</p>
                {!!prepared.remaining?.length && (
                  <button className={button} disabled={busy} onClick={() => void run(recover)}>
                    继续下一批
                  </button>
                )}
              </>
            )}
          </div>
        ))}
    </section>
  );
}
