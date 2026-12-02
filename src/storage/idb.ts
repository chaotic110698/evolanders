import type { SaveData, SaveStore } from './save';

const DB_NAME = 'evolanders';
const STORE = 'saves';
const KEY = 'current';

function open(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function request<T>(db: IDBDatabase, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = run(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Sauvegarde locale dans IndexedDB. */
export class IdbStore implements SaveStore {
  private db?: Promise<IDBDatabase>;

  constructor(private factory: IDBFactory = indexedDB) {}

  private get conn(): Promise<IDBDatabase> {
    return (this.db ??= open(this.factory));
  }

  async load(): Promise<unknown | undefined> {
    return request(await this.conn, 'readonly', (s) => s.get(KEY));
  }

  async save(data: SaveData): Promise<void> {
    await request(await this.conn, 'readwrite', (s) => s.put(data, KEY));
  }

  async clear(): Promise<void> {
    await request(await this.conn, 'readwrite', (s) => s.delete(KEY));
  }
}
