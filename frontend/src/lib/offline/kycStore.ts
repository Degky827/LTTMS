/**
 * Offline IndexedDB store for Vendor KYC drafts and document upload queue.
 * - Drafts are strictly keyed by `userId` and cleared on user switch, logout, submit, or inactivity.
 * - Document blobs live in IndexedDB ONLY while queued; confirmed uploads delete the blob immediately.
 * - Upload queue preserves `idempotencyKey` across dropped-connection retries.
 * - Draft sync handles HTTP 409 Conflict without overwriting server state.
 */

export const KYC_IDB_NAME = 'lttms_kyc_offline_v1';
export const DEFAULT_INACTIVITY_MS = 30 * 60 * 1000; // 30 minutes
const ACTIVE_USER_KEY = 'lttms_kyc_active_user';
const LAST_ACTIVITY_KEY = 'lttms_kyc_last_activity';

export interface KycDraftRecord {
  userId: string;
  data: Record<string, unknown>;
  updatedAt: number;
  lastSyncedAt: number | null;
}

export interface QueuedUploadItem {
  id: string;
  userId: string;
  documentType: string;
  idempotencyKey: string;
  fileName: string;
  mimeType: string;
  blob: Blob;
  metadata?: Record<string, unknown>;
  status: 'queued' | 'uploading' | 'failed';
  attempts: number;
  createdAt: number;
  lastError?: string;
}

export interface KycStorageBackend {
  getDraft(userId: string): Promise<KycDraftRecord | null>;
  putDraft(record: KycDraftRecord): Promise<void>;
  deleteDraft(userId: string): Promise<void>;
  getAllDrafts(): Promise<KycDraftRecord[]>;
  putQueueItem(item: QueuedUploadItem): Promise<void>;
  getQueueItemsByUser(userId: string): Promise<QueuedUploadItem[]>;
  getAllQueueItems(): Promise<QueuedUploadItem[]>;
  deleteQueueItem(id: string): Promise<void>;
  clearAll(): Promise<void>;
  getActiveUser(): string | null;
  setActiveUser(userId: string | null): void;
  getLastActivity(): number | null;
  setLastActivity(ts: number | null): void;
}

export function createMemoryBackend(): KycStorageBackend {
  const drafts = new Map<string, KycDraftRecord>();
  const queue = new Map<string, QueuedUploadItem>();
  let activeUser: string | null = null;
  let lastActivity: number | null = null;
  return {
    async getDraft(userId) {
      return drafts.get(userId) || null;
    },
    async putDraft(record) {
      drafts.set(record.userId, record);
    },
    async deleteDraft(userId) {
      drafts.delete(userId);
    },
    async getAllDrafts() {
      return Array.from(drafts.values());
    },
    async putQueueItem(item) {
      queue.set(item.id, item);
    },
    async getQueueItemsByUser(userId) {
      return Array.from(queue.values()).filter((i) => i.userId === userId);
    },
    async getAllQueueItems() {
      return Array.from(queue.values());
    },
    async deleteQueueItem(id) {
      queue.delete(id);
    },
    async clearAll() {
      drafts.clear();
      queue.clear();
      activeUser = null;
      lastActivity = null;
    },
    getActiveUser() {
      return activeUser;
    },
    setActiveUser(userId) {
      activeUser = userId;
    },
    getLastActivity() {
      return lastActivity;
    },
    setLastActivity(ts) {
      lastActivity = ts;
    }
  };
}

function openKycDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(KYC_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('drafts')) {
        db.createObjectStore('drafts', { keyPath: 'userId' });
      }
      if (!db.objectStoreNames.contains('uploadQueue')) {
        const store = db.createObjectStore('uploadQueue', { keyPath: 'id' });
        store.createIndex('userId', 'userId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function createBrowserIdbBackend(): KycStorageBackend {
  return {
    async getDraft(userId) {
      const db = await openKycDb();
      const tx = db.transaction('drafts', 'readonly');
      return (await idbReq(tx.objectStore('drafts').get(userId))) || null;
    },
    async putDraft(record) {
      const db = await openKycDb();
      const tx = db.transaction('drafts', 'readwrite');
      await idbReq(tx.objectStore('drafts').put(record));
    },
    async deleteDraft(userId) {
      const db = await openKycDb();
      const tx = db.transaction('drafts', 'readwrite');
      await idbReq(tx.objectStore('drafts').delete(userId));
    },
    async getAllDrafts() {
      const db = await openKycDb();
      const tx = db.transaction('drafts', 'readonly');
      return (await idbReq(tx.objectStore('drafts').getAll())) || [];
    },
    async putQueueItem(item) {
      const db = await openKycDb();
      const tx = db.transaction('uploadQueue', 'readwrite');
      await idbReq(tx.objectStore('uploadQueue').put(item));
    },
    async getQueueItemsByUser(userId) {
      const db = await openKycDb();
      const tx = db.transaction('uploadQueue', 'readonly');
      const all: QueuedUploadItem[] = (await idbReq(tx.objectStore('uploadQueue').getAll())) || [];
      return all.filter((i) => i.userId === userId);
    },
    async getAllQueueItems() {
      const db = await openKycDb();
      const tx = db.transaction('uploadQueue', 'readonly');
      return (await idbReq(tx.objectStore('uploadQueue').getAll())) || [];
    },
    async deleteQueueItem(id) {
      const db = await openKycDb();
      const tx = db.transaction('uploadQueue', 'readwrite');
      await idbReq(tx.objectStore('uploadQueue').delete(id));
    },
    async clearAll() {
      const db = await openKycDb();
      const tx = db.transaction(['drafts', 'uploadQueue'], 'readwrite');
      await Promise.all([
        idbReq(tx.objectStore('drafts').clear()),
        idbReq(tx.objectStore('uploadQueue').clear())
      ]);
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(ACTIVE_USER_KEY);
        localStorage.removeItem(LAST_ACTIVITY_KEY);
      }
    },
    getActiveUser() {
      if (typeof localStorage === 'undefined') return null;
      return localStorage.getItem(ACTIVE_USER_KEY);
    },
    setActiveUser(userId) {
      if (typeof localStorage === 'undefined') return;
      if (userId) localStorage.setItem(ACTIVE_USER_KEY, userId);
      else localStorage.removeItem(ACTIVE_USER_KEY);
    },
    getLastActivity() {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(LAST_ACTIVITY_KEY);
      const parsed = raw ? Number(raw) : NaN;
      return Number.isFinite(parsed) ? parsed : null;
    },
    setLastActivity(ts) {
      if (typeof localStorage === 'undefined') return;
      if (ts !== null && Number.isFinite(ts)) localStorage.setItem(LAST_ACTIVITY_KEY, String(ts));
      else localStorage.removeItem(LAST_ACTIVITY_KEY);
    }
  };
}

export function createKycOfflineStore(backend: KycStorageBackend = createBrowserIdbBackend()) {
  async function ensureActiveUser(userId: string): Promise<void> {
    const prev = backend.getActiveUser();
    if (prev && prev !== userId) {
      await backend.clearAll();
    }
    backend.setActiveUser(userId);
  }

  async function saveDraft(userId: string, data: Record<string, unknown>, now = Date.now()): Promise<KycDraftRecord> {
    await ensureActiveUser(userId);
    const existing = await backend.getDraft(userId);
    const record: KycDraftRecord = {
      userId,
      data,
      updatedAt: now,
      lastSyncedAt: existing?.lastSyncedAt ?? null
    };
    await backend.putDraft(record);
    backend.setLastActivity(now);
    return record;
  }

  async function purgeStaleOnAppStart(now = Date.now(), inactivityMs = DEFAULT_INACTIVITY_MS): Promise<boolean> {
    const last = backend.getLastActivity();
    if (last !== null && now - last > inactivityMs) {
      await backend.clearAll();
      return true;
    }
    const drafts = await backend.getAllDrafts();
    let purged = false;
    for (const d of drafts) {
      if (now - d.updatedAt > inactivityMs) {
        await clearDraftsOnSubmit(d.userId);
        purged = true;
      }
    }
    return purged;
  }

  async function loadDraft(userId: string, now = Date.now(), inactivityMs = DEFAULT_INACTIVITY_MS): Promise<KycDraftRecord | null> {
    await ensureActiveUser(userId);
    const record = await backend.getDraft(userId);
    if (!record) return null;
    if (now - record.updatedAt > inactivityMs) {
      await clearDraftsOnInactivity(userId, inactivityMs, now);
      return null;
    }
    return record;
  }

  async function clearDraftsOnLogout(): Promise<void> {
    await backend.clearAll();
  }

  async function clearDraftsOnSubmit(userId: string): Promise<void> {
    await backend.deleteDraft(userId);
    const items = await backend.getQueueItemsByUser(userId);
    await Promise.all(items.map((item) => backend.deleteQueueItem(item.id)));
  }

  async function clearDraftsOnInactivity(
    userId: string,
    inactivityMs = DEFAULT_INACTIVITY_MS,
    now = Date.now()
  ): Promise<boolean> {
    const record = await backend.getDraft(userId);
    if (record && now - record.updatedAt > inactivityMs) {
      await clearDraftsOnSubmit(userId);
      return true;
    }
    return false;
  }

  async function enqueueUpload(
    userId: string,
    params: {
      documentType: string;
      fileName: string;
      mimeType: string;
      blob: Blob;
      idempotencyKey?: string;
      metadata?: Record<string, unknown>;
    },
    now = Date.now()
  ): Promise<QueuedUploadItem> {
    await ensureActiveUser(userId);
    const idempotencyKey =
      params.idempotencyKey ||
      `${userId}-${params.documentType}-${now}-${Math.random().toString(36).slice(2, 10)}`;
    const item: QueuedUploadItem = {
      id: idempotencyKey,
      userId,
      documentType: params.documentType,
      idempotencyKey,
      fileName: params.fileName,
      mimeType: params.mimeType,
      blob: params.blob,
      metadata: params.metadata,
      status: 'queued',
      attempts: 0,
      createdAt: now
    };
    await backend.putQueueItem(item);
    return item;
  }

  async function processUploadQueue(
    userId: string,
    uploadFn: (item: QueuedUploadItem) => Promise<{ ok: boolean; status?: number; data?: unknown }>
  ): Promise<{ uploaded: string[]; failed: Array<{ id: string; error: string }> }> {
    await ensureActiveUser(userId);
    const items = await backend.getQueueItemsByUser(userId);
    const uploaded: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];

    for (const item of items) {
      try {
        await backend.putQueueItem({ ...item, status: 'uploading', attempts: item.attempts + 1 });
        const result = await uploadFn(item);
        if (result.ok) {
          // Delete queued document blob immediately after confirmed upload
          await backend.deleteQueueItem(item.id);
          uploaded.push(item.id);
        } else {
          const msg = `HTTP ${result.status || 500}`;
          await backend.putQueueItem({ ...item, status: 'failed', attempts: item.attempts + 1, lastError: msg });
          failed.push({ id: item.id, error: msg });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error';
        await backend.putQueueItem({ ...item, status: 'failed', attempts: item.attempts + 1, lastError: msg });
        failed.push({ id: item.id, error: msg });
      }
    }

    return { uploaded, failed };
  }

  async function syncDraftWithServer(
    userId: string,
    syncFn: (draft: KycDraftRecord) => Promise<{ status: number; data?: unknown }>,
    now = Date.now()
  ): Promise<{ status: 'synced' | 'conflict' | 'no_draft' | 'error'; serverData?: unknown }> {
    const draft = await backend.getDraft(userId);
    if (!draft) return { status: 'no_draft' };
    const res = await syncFn(draft);
    if (res.status === 409) {
      // Never overwrite server data on 409 conflict
      return { status: 'conflict', serverData: res.data };
    }
    if (res.status >= 200 && res.status < 300) {
      await backend.putDraft({ ...draft, lastSyncedAt: now });
      return { status: 'synced', serverData: res.data };
    }
    return { status: 'error', serverData: res.data };
  }

  return {
    backend,
    ensureActiveUser,
    saveDraft,
    loadDraft,
    clearDraftsOnLogout,
    clearDraftsOnSubmit,
    clearDraftsOnInactivity,
    purgeStaleOnAppStart,
    enqueueUpload,
    processUploadQueue,
    syncDraftWithServer
  };
}

export const kycOfflineStore = createKycOfflineStore();
