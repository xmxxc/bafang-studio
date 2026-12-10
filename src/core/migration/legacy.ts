import type { Account, Fund, WatchlistItem } from '../../types';

export interface LegacySnapshot {
  version: 1;
  sourceId?: string;
  database: string;
  schemaVersion: number;
  stores: Record<string, unknown[]>;
}

const DATABASE = 'XiaoHuYangJiDB';

/** 在现有版本打开数据库；创建事件立即中止，绝不升级或初始化。 */
export async function readLegacySnapshot(): Promise<LegacySnapshot | null> {
  if (!globalThis.indexedDB) throw new Error('当前浏览器不支持读取本地数据库');
  if (typeof indexedDB.databases === 'function') {
    const databases = await indexedDB.databases();
    if (!databases.some((entry) => entry.name === DATABASE)) return null;
  }
  const db = await new Promise<IDBDatabase | null>((resolve, reject) => {
    const request = indexedDB.open(DATABASE);
    let missing = false;
    let blocked = false;
    request.onupgradeneeded = () => {
      missing = true;
      request.transaction?.abort();
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => (missing ? resolve(null) : reject(request.error));
    request.onblocked = () => {
      blocked = true;
      reject(new Error('本地数据库被其他页面阻塞，请关闭其他页面后重试'));
    };
  });
  if (!db) return null;
  try {
    const names = Array.from(db.objectStoreNames);
    const stores: Record<string, unknown[]> = {};
    if (names.length) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(names, 'readonly');
        for (const name of names) {
          const request = tx.objectStore(name).getAll();
          request.onsuccess = () => {
            stores[name] = request.result;
          };
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error('读取本地数据时事务中止'));
      });
    }
    return {
      version: 1,
      sourceId: await localSourceId(),
      database: DATABASE,
      schemaVersion: db.version,
      stores,
    };
  } finally {
    db.close();
  }
}

export interface LegacyPreview {
  accounts: Account[];
  funds: Fund[];
  watchlists: WatchlistItem[];
  conflicts: string[];
  invalid: number;
  otherStores: { name: string; count: number }[];
}

export function previewLegacy(snapshot: LegacySnapshot): LegacyPreview {
  let invalid = 0;
  const conflicts: string[] = [];
  const seen = new Set<string>();
  const accounts = (snapshot.stores.accounts ?? []).filter((value): value is Account => {
    if (value && typeof value === 'object' && typeof (value as Account).name === 'string')
      return true;
    invalid++;
    return false;
  });
  const funds = (snapshot.stores.funds ?? []).filter((value): value is Fund => {
    const fund = value as Fund | null;
    if (
      !fund ||
      typeof fund.code !== 'string' ||
      !fund.code.trim() ||
      typeof fund.platform !== 'string' ||
      !fund.platform.trim() ||
      !Number.isFinite(fund.holdingShares) ||
      !Number.isFinite(fund.costPrice)
    ) {
      invalid++;
      return false;
    }
    const key = JSON.stringify([fund.platform, fund.code]);
    if (seen.has(key)) conflicts.push(`重复持仓：${fund.platform} / ${fund.code}`);
    seen.add(key);
    if (!accounts.some((account) => account.name === fund.platform)) {
      conflicts.push(`持仓渠道未列在渠道表中：${fund.platform} / ${fund.code}`);
    }
    return true;
  });
  const watchlists = (snapshot.stores.watchlists ?? []).filter((value): value is WatchlistItem => {
    const item = value as WatchlistItem | null;
    if (
      item &&
      typeof item.code === 'string' &&
      item.code.trim() &&
      (item.type === 'fund' || item.type === 'index')
    )
      return true;
    invalid++;
    return false;
  });
  return {
    accounts,
    funds,
    watchlists,
    conflicts,
    invalid,
    otherStores: Object.entries(snapshot.stores)
      .filter(([name]) => !['accounts', 'funds', 'watchlists'].includes(name))
      .map(([name, rows]) => ({ name, count: rows.length })),
  };
}

export interface ImportEnvelope {
  version: 1;
  sourceId: string;
  batchId: string;
  records: Record<
    'channels' | 'positions' | 'trades' | 'watchlist' | 'recurringPlans',
    Record<string, unknown>[]
  >;
}
export interface ImportItem {
  kind: string;
  externalId: string;
  action?: string;
  targetId?: string;
  code?: string;
  reason?: string;
}
export interface ImportReport {
  version: 1;
  batchId: string;
  sourceId: string;
  digest: string;
  status: 'previewed' | 'committed';
  accepted: ImportItem[];
  conflicts: ImportItem[];
  unsupported: ImportItem[];
  committedAt: string | null;
}

const validId = /^[A-Za-z0-9._-]{1,100}$/;
const validExternalId = /^[A-Za-z0-9._:-]{1,100}$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export async function localSourceId(): Promise<string> {
  const metadata = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('StudioMigrationMetadata', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('sources');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('迁移元数据数据库被阻塞'));
  });
  try {
    return await new Promise<string>((resolve, reject) => {
      const tx = metadata.transaction('sources', 'readwrite');
      const store = tx.objectStore('sources');
      const request = store.get(DATABASE);
      let id = '';
      request.onsuccess = () => {
        id =
          typeof request.result === 'string' && validId.test(request.result)
            ? request.result
            : crypto.randomUUID();
        if (id !== request.result) store.put(id, DATABASE);
      };
      tx.oncomplete = () => resolve(id);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('无法保存来源标识'));
    });
  } finally {
    metadata.close();
  }
}
export function parseBackup(text: string): LegacySnapshot {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('备份格式无效');
  const data = value as Record<string, unknown>;
  if (data.version !== 1) throw new Error('不支持此备份版本');
  if (
    data.database === DATABASE &&
    typeof data.schemaVersion === 'number' &&
    data.stores &&
    typeof data.stores === 'object' &&
    !Array.isArray(data.stores)
  ) {
    if (!Object.values(data.stores).every(Array.isArray)) throw new Error('备份数据表格式无效');
    if (typeof data.sourceId !== 'string' || !validId.test(data.sourceId))
      throw new Error('备份缺少有效的来源标识，请在旧站重新导出');
    return data as unknown as LegacySnapshot;
  }
  // 上游导出会删除数据库主键，无法可靠识别同一来源的记录。
  throw new Error('旧版普通导出不含原始记录 ID，无法安全去重；请在原站使用迁移备份导出');
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function externalId(value: unknown): string | null {
  const id = typeof value === 'number' || typeof value === 'string' ? String(value) : '';
  return validExternalId.test(id) ? id : null;
}
function decimal(value: unknown, places: number): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) >= 1e12) return null;
  return value.toFixed(places);
}

export async function buildImport(
  snapshot: LegacySnapshot,
  options: {
    snapshotDate: string;
    planChannel: string;
    channelLinks: Record<string, string>;
    fundChannels: Record<string, string>;
  },
): Promise<{ envelope: ImportEnvelope; envelopes: ImportEnvelope[]; warnings: string[] }> {
  if (!snapshot.sourceId || !validId.test(snapshot.sourceId)) throw new Error('缺少有效的来源标识');
  if (
    !datePattern.test(options.snapshotDate) ||
    Number.isNaN(Date.parse(`${options.snapshotDate}T00:00:00Z`)) ||
    new Date(`${options.snapshotDate}T00:00:00Z`).toISOString().slice(0, 10) !==
      options.snapshotDate
  )
    throw new Error('请输入有效的持仓快照日期');
  const records: ImportEnvelope['records'] = {
    channels: [],
    positions: [],
    trades: [],
    watchlist: [],
    recurringPlans: [],
  };
  const warnings: string[] = [];
  const accounts = (snapshot.stores.accounts ?? []).map(record);
  const add = (kind: keyof typeof records, row: Record<string, unknown>, reason?: string) => {
    const id = externalId(row.id);
    if (!id) {
      warnings.push(`${kind} 存在缺少原始 ID 的记录，已保留在备份中`);
      return null;
    }
    if (records[kind].some((item) => item.externalId === id))
      throw new Error(`${kind} 中存在重复 ID：${id}`);
    const item: Record<string, unknown> = { externalId: id };
    if (reason) item.unsupportedReason = reason;
    records[kind].push(item);
    return item;
  };
  for (const account of accounts) {
    const id = externalId(account.id);
    const item = add(
      'channels',
      account,
      typeof account.name === 'string' && account.name.trim() ? undefined : '旧渠道缺少名称',
    );
    if (item && !item.unsupportedReason) {
      item.name = account.name;
      if (id && options.channelLinks[id]) item.existingChannelId = options.channelLinks[id];
    }
  }
  for (const fund of (snapshot.stores.funds ?? []).map(record)) {
    const id = externalId(fund.id);
    const matches = accounts.filter((a) => a.name === fund.platform && externalId(a.id));
    const selected = id && options.fundChannels[id];
    const channel =
      selected && matches.some((a) => externalId(a.id) === selected)
        ? selected
        : matches.length === 1
          ? externalId(matches[0].id)
          : null;
    const shares = decimal(fund.holdingShares, 4);
    const cost =
      typeof fund.holdingShares === 'number' && typeof fund.costPrice === 'number'
        ? decimal(fund.holdingShares * fund.costPrice, 2)
        : null;
    const valid =
      channel &&
      typeof fund.code === 'string' &&
      /^\d{6}$/.test(fund.code) &&
      shares &&
      cost &&
      Number(shares) >= 0 &&
      Number(cost) >= 0 &&
      (Number(shares) !== 0 || Number(cost) === 0);
    const item = add('positions', fund, valid ? undefined : '渠道不唯一或持仓代码、份额、成本无效');
    if (item && valid) {
      Object.assign(item, {
        channelExternalId: channel,
        fundCode: fund.code,
        shares,
        totalCost: cost,
        snapshotDate: options.snapshotDate,
      });
      if (fund.realizedGain !== undefined || fund.realizedGainCost !== undefined) {
        const gain = decimal(fund.realizedGain, 2);
        const gainCost = decimal(fund.realizedGainCost, 2);
        if (gain !== null && gainCost !== null)
          Object.assign(item, { realizedGain: gain, realizedGainCost: gainCost });
        else warnings.push(`持仓 ${id} 的已实现收益数据不完整，未导入该汇总`);
      }
    }
    if (Array.isArray(fund.pendingTransactions))
      for (const raw of fund.pendingTransactions) {
        const tx = record(raw);
        const txId = externalId(tx.id);
        if (!id || !txId || !validExternalId.test(`${id}:${txId}`)) {
          warnings.push('交易缺少有效的原始 ID，已保留在备份中');
          continue;
        }
        const row = add(
          'trades',
          { id: `${id}:${txId}` },
          tx.transferId || tx.type === 'transferOut' || tx.type === 'transferIn'
            ? '本版本不支持调仓交易'
            : tx.settled
              ? '旧交易缺少实际确认净值、份额或申请日期'
              : '旧交易缺少可核实的申请日期及完整手续费信息',
        );
        void row;
      }
  }
  const indices: Record<string, string> = {
    sh000001: '000001.SH',
    sz399001: '399001.SZ',
    sz399006: '399006.SZ',
    hkHSI: 'HSI.HK',
    '000001.SH': '000001.SH',
    '399001.SZ': '399001.SZ',
    '399006.SZ': '399006.SZ',
    'HSI.HK': 'HSI.HK',
  };
  for (const watch of (snapshot.stores.watchlists ?? []).map(record)) {
    const code =
      watch.type === 'fund' && typeof watch.code === 'string' && /^\d{6}$/.test(watch.code)
        ? watch.code
        : watch.type === 'index' && typeof watch.code === 'string'
          ? indices[watch.code]
          : undefined;
    const item = add('watchlist', watch, code ? undefined : '无法确定基金或指数代码');
    if (item && code) {
      Object.assign(item, { kind: watch.type, code });
      if (
        typeof watch.anchorPrice === 'number' &&
        watch.anchorPrice > 0 &&
        typeof watch.anchorDate === 'string' &&
        datePattern.test(watch.anchorDate)
      )
        Object.assign(item, {
          anchorPrice: decimal(watch.anchorPrice, 4),
          anchorDate: watch.anchorDate,
        });
      else if (watch.anchorPrice || watch.anchorDate)
        warnings.push(`自选 ${item.externalId} 的锚点不完整，未导入锚点`);
    }
  }
  for (const plan of (snapshot.stores.investmentPlans ?? []).map(record)) {
    const amount = decimal(plan.amount, 2);
    const freq = plan.frequency;
    const day = typeof plan.frequencyDay === 'number' ? plan.frequencyDay : undefined;
    const valid =
      typeof plan.feeRate === 'number' &&
      plan.feeRate >= 0 &&
      plan.feeRate <= 1 &&
      options.planChannel &&
      accounts.some((a) => externalId(a.id) === options.planChannel) &&
      typeof plan.fundCode === 'string' &&
      /^\d{6}$/.test(plan.fundCode) &&
      amount &&
      Number(amount) > 0 &&
      typeof plan.createdAt === 'string' &&
      datePattern.test(plan.createdAt) &&
      (freq === 'daily' ||
        (freq === 'weekly' && day !== undefined && day >= 0 && day <= 6) ||
        (freq === 'monthly' && day !== undefined && day >= 1 && day <= 28));
    const item = add(
      'recurringPlans',
      plan,
      valid ? undefined : '请选择渠道并核实定投金额、频率、创建日期及手续费率',
    );
    if (item && valid)
      Object.assign(item, {
        channelExternalId: options.planChannel,
        fundCode: plan.fundCode,
        amount,
        frequency: freq,
        ...(freq === 'weekly'
          ? { frequencyDay: day === 0 ? 7 : day }
          : freq === 'monthly'
            ? { frequencyDay: day }
            : {}),
        active: false,
        startDate: plan.createdAt,
        feeRate: decimal(plan.feeRate, 6),
      });
  }

  for (const [name, rows] of Object.entries(snapshot.stores))
    if (!['accounts', 'funds', 'watchlists', 'investmentPlans'].includes(name) && rows.length)
      warnings.push(`${name}：${rows.length} 条不在导入范围，已保留在备份中`);
  const count = Object.values(records).reduce((n, rows) => n + rows.length, 0);
  const groups: ImportEnvelope['records'][] = [];
  const empty = (): ImportEnvelope['records'] => ({
    channels: [],
    positions: [],
    trades: [],
    watchlist: [],
    recurringPlans: [],
  });
  if (count <= 100) {
    groups.push(records);
  } else {
    // 渠道先提交，再处理引用渠道的记录；各类型按原始 ID 排序以稳定分批。
    let group = empty();
    let size = 0;
    for (const kind of Object.keys(records) as (keyof typeof records)[]) {
      if (kind === 'positions' && size) {
        groups.push(group);
        group = empty();
        size = 0;
      }
      const rows = [...records[kind]].sort((a, b) =>
        String(a.externalId).localeCompare(String(b.externalId), 'en'),
      );
      for (const row of rows) {
        if (size === 100) {
          groups.push(group);
          group = empty();
          size = 0;
        }
        group[kind].push(row);
        size++;
      }
    }
    if (size) groups.push(group);
  }
  const envelopes = await Promise.all(
    groups.map(async (batch) => {
      const bytes = new TextEncoder().encode(
        JSON.stringify({ sourceId: snapshot.sourceId, records: batch }),
      );
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('');
      return { version: 1 as const, sourceId: snapshot.sourceId!, batchId: hash, records: batch };
    }),
  );
  return { envelope: envelopes[0], envelopes, warnings };
}
