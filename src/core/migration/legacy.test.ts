import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { previewLegacy, readLegacySnapshot } from './legacy';

const name = 'XiaoHuYangJiDB';
function remove() {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

afterEach(remove);

describe('旧数据库迁移预览', () => {
  it('只读旧版本并区分两个渠道、仅自选基金和交易', async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(name, 4);
      request.onupgradeneeded = () => {
        const db = request.result;
        const accounts = db.createObjectStore('accounts', { keyPath: 'id', autoIncrement: true });
        const funds = db.createObjectStore('funds', { keyPath: 'id', autoIncrement: true });
        const watchlists = db.createObjectStore('watchlists', {
          keyPath: 'id',
          autoIncrement: true,
        });
        accounts.add({ name: '银行' });
        accounts.add({ name: '券商' });
        funds.add({
          code: '000001',
          name: '基金',
          platform: '银行',
          holdingShares: 10,
          costPrice: 2,
          pendingTransactions: [
            {
              id: 't1',
              type: 'buy',
              date: '2024-01-02',
              time: 'before15',
              amount: 20,
              settlementDate: '2024-01-03',
              settled: false,
            },
          ],
        });
        funds.add({
          code: '000001',
          name: '基金',
          platform: '券商',
          holdingShares: 5,
          costPrice: 3,
        });
        watchlists.add({
          code: '000002',
          name: '自选',
          type: 'fund',
          anchorPrice: 1,
          anchorDate: '2024-01-02',
        });
      };
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
    const snapshot = await readLegacySnapshot();
    expect(snapshot?.schemaVersion).toBe(4);
    const preview = previewLegacy(snapshot!);
    expect(preview.accounts.map((item) => item.name)).toEqual(['银行', '券商']);
    expect(
      preview.funds.map((item) => [item.platform, item.holdingShares, item.costPrice]),
    ).toEqual([
      ['银行', 10, 2],
      ['券商', 5, 3],
    ]);
    expect(preview.funds[0].pendingTransactions?.[0].settlementDate).toBe('2024-01-03');
    expect(preview.watchlists[0].code).toBe('000002');
    expect(preview.conflicts).toEqual([]);
    expect((await readLegacySnapshot())?.schemaVersion).toBe(4);
  });

  it('不存在数据库时不创建数据库', async () => {
    expect(await readLegacySnapshot()).toBeNull();
    expect((await indexedDB.databases()).some((entry) => entry.name === name)).toBe(false);
  });

  it('提示重复持仓并统计无法识别的数据', () => {
    const preview = previewLegacy({
      version: 1,
      database: name,
      schemaVersion: 1,
      stores: {
        accounts: [{ name: '银行' }],
        funds: [
          { code: '1', platform: '银行', holdingShares: 1, costPrice: 2 },
          { code: '1', platform: '银行', holdingShares: 3, costPrice: 4 },
          null,
        ],
      },
    });
    expect(preview.conflicts).toEqual(['重复持仓：银行 / 1']);
    expect(preview.invalid).toBe(1);
  });
});

it('保留来源标识，使用原始 ID 区分渠道与仅自选基金，并稳定生成批次', async () => {
  const { webcrypto } = await import('node:crypto');
  const { buildImport, parseBackup } = await import('./legacy');
  vi.stubGlobal('crypto', webcrypto);
  const snapshot = parseBackup(
    JSON.stringify({
      version: 1,
      sourceId: 'source-1',
      database: name,
      schemaVersion: 6,
      stores: {
        accounts: [
          { id: 1, name: '银行' },
          { id: 2, name: '券商' },
        ],
        funds: [
          { id: 7, code: '000001', platform: '银行', holdingShares: 10, costPrice: 2 },
          { id: 8, code: '000001', platform: '券商', holdingShares: 5, costPrice: 3 },
        ],
        watchlists: [
          { id: 9, type: 'fund', code: '000002', anchorPrice: 1, anchorDate: '2024-01-02' },
        ],
      },
    }),
  );
  const options = {
    snapshotDate: '2024-02-01',
    planChannel: '',
    fundChannels: {},
    channelLinks: {},
  };
  const [a, b] = await Promise.all([
    buildImport(snapshot, options),
    buildImport(snapshot, options),
  ]);
  expect(a.envelope.batchId).toBe(b.envelope.batchId);
  expect(a.envelope.records.positions).toMatchObject([
    { externalId: '7', channelExternalId: '1', totalCost: '20.00' },
    { externalId: '8', channelExternalId: '2', totalCost: '15.00' },
  ]);
  expect(a.envelope.records.watchlist).toMatchObject([
    { externalId: '9', code: '000002', anchorDate: '2024-01-02' },
  ]);
  expect(
    (await buildImport(snapshot, { ...options, snapshotDate: '2024-02-02' })).envelope.batchId,
  ).not.toBe(a.envelope.batchId);
  vi.unstubAllGlobals();
});

it('大型账本按渠道优先稳定分批，并保留跨批原始关系', async () => {
  const { webcrypto } = await import('node:crypto');
  const { buildImport } = await import('./legacy');
  vi.stubGlobal('crypto', webcrypto);
  const snapshot = {
    version: 1 as const,
    sourceId: 'source-large',
    database: name,
    schemaVersion: 6,
    stores: {
      accounts: [{ id: 1, name: '银行' }],
      funds: Array.from({ length: 101 }, (_, i) => ({
        id: i + 1,
        code: '000001',
        platform: '银行',
        holdingShares: 1,
        costPrice: 2,
        pendingTransactions: i === 100 ? [{ id: 'old', settled: true }] : [],
      })),
    },
  };
  const options = {
    snapshotDate: '2024-02-01',
    planChannel: '',
    fundChannels: {},
    channelLinks: {},
  };
  const first = await buildImport(snapshot, options);
  const replay = await buildImport(snapshot, options);
  expect(first.envelopes.map((batch) => batch.batchId)).toEqual(
    replay.envelopes.map((batch) => batch.batchId),
  );
  expect(first.envelopes).toHaveLength(3);
  expect(first.envelopes[0].records.channels).toMatchObject([{ externalId: '1' }]);
  expect(first.envelopes[0].records.positions).toHaveLength(0);
  expect(first.envelopes.flatMap((batch) => batch.records.positions)).toHaveLength(101);
  expect(first.envelopes.flatMap((batch) => batch.records.positions)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ externalId: '101', channelExternalId: '1' }),
    ]),
  );
  expect(first.envelopes.flatMap((batch) => batch.records.trades)).toMatchObject([
    { externalId: '101:old', unsupportedReason: expect.any(String) },
  ]);
  expect(first.envelopes.every((batch) => Object.values(batch.records).flat().length <= 100)).toBe(
    true,
  );
  vi.unstubAllGlobals();
});
