import { Blob as NodeBlob } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localSourceId, parseBackup } from './legacy';

const html = readFileSync('public/legacy-export.html', 'utf8');
const factory = () => new IDBFactory();
const waitFor = async (condition: () => boolean) => {
  for (let i = 0; i < 100; i++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('等待页面状态超时');
};
async function createLegacy(idb: IDBFactory) {
  await new Promise<void>((resolve, reject) => {
    const request = idb.open('XiaoHuYangJiDB', 60);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('funds', { keyPath: 'id' }).put({ id: 7, code: '123456' });
      request.result.createObjectStore('extra', { keyPath: 'id' }).put({ id: 8, value: '保留' });
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error);
  });
}
function page(idb: IDBFactory) {
  let downloaded: Blob | undefined;
  const dom = new JSDOM(html, {
    url: 'https://old.example/legacy-export.html',
    runScripts: 'dangerously',
    beforeParse(window) {
      Object.defineProperty(window, 'indexedDB', { value: idb });
      Object.defineProperty(window.crypto, 'randomUUID', { value: () => 'generated-source-id' });
      Object.defineProperty(window, 'Blob', { value: NodeBlob });
      window.URL.createObjectURL = (blob) => {
        downloaded = blob as Blob;
        return 'blob:test';
      };
      window.URL.revokeObjectURL = () => {};
      window.HTMLAnchorElement.prototype.click = () => {};
    },
  });
  return { dom, download: () => downloaded };
}
afterEach(() => vi.unstubAllGlobals());

describe('旧站迁移备份页面', () => {
  it('缺失旧库时不创建数据库，也不允许导出', async () => {
    const idb = factory();
    const { dom } = page(idb);
    await waitFor(() =>
      dom.window.document.querySelector('#status')!.textContent!.includes('没有可导出'),
    );
    expect(await idb.databases()).toEqual([]);
    expect((dom.window.document.querySelector('#export') as HTMLButtonElement).disabled).toBe(true);
    dom.window.close();
  });

  it('使用 Studio 已有来源标识，保留全部表及记录并通过解析', async () => {
    const idb = factory();
    await createLegacy(idb);
    vi.stubGlobal('indexedDB', idb);
    const existingId = await localSourceId();
    const { dom, download } = page(idb);
    await waitFor(
      () => !(dom.window.document.querySelector('#export') as HTMLButtonElement).disabled,
    );
    expect(dom.window.document.querySelector('#stores')!.textContent).toContain('extra：1 条');
    expect(download()).toBeUndefined();
    (dom.window.document.querySelector('#export') as HTMLButtonElement).click();
    await waitFor(() => Boolean(download()));
    const backup = parseBackup(await download()!.text());
    expect(backup.sourceId).toBe(existingId);
    expect(backup.schemaVersion).toBe(60);
    expect(backup.stores.funds).toEqual([{ id: 7, code: '123456' }]);
    expect(backup.stores.extra).toEqual([{ id: 8, value: '保留' }]);
    dom.window.close();
  });

  it('页面先导出时 Studio 复用同一个来源标识', async () => {
    const idb = factory();
    await createLegacy(idb);
    const { dom, download } = page(idb);
    await waitFor(
      () => !(dom.window.document.querySelector('#export') as HTMLButtonElement).disabled,
    );
    (dom.window.document.querySelector('#export') as HTMLButtonElement).click();
    await waitFor(() => Boolean(download()));
    vi.stubGlobal('indexedDB', idb);
    expect(await localSourceId()).toBe(parseBackup(await download()!.text()).sourceId);
    dom.window.close();
  });
});
