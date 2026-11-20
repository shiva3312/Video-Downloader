import { TrackedSnapchatUser } from '@/types/snapchat';

const STORAGE_KEY = 'vd_tracked_snapchat_users';
const BACKUP_STORAGE_KEY = 'vd_snapchat_users_backup';
const DB_NAME = 'SnapchatUserDB';
const DB_VERSION = 1;
const STORE_USERS = 'tracked_users';

class SnapchatUserService {
  private usersCache: Map<string, TrackedSnapchatUser> = new Map();
  private isCacheLoaded = false;
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  constructor() {
    // Automatically load storage cache on startup
    this.initCache();

    // Listen to chrome.storage changes so all contexts (content script, background, sidepanel, popup) stay synchronized in real time
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
        chrome.storage.onChanged.addListener((changes, areaName) => {
          if (areaName === 'local' && (changes[STORAGE_KEY] || changes[BACKUP_STORAGE_KEY])) {
            const newUsers: TrackedSnapchatUser[] = changes[STORAGE_KEY]?.newValue || changes[BACKUP_STORAGE_KEY]?.newValue || [];
            if (Array.isArray(newUsers)) {
              this.usersCache.clear();
              for (const u of newUsers) {
                if (u?.id) this.usersCache.set(u.id, u);
              }
              this.isCacheLoaded = true;
            }
          }
        });
      }
    } catch {}
  }

  /**
   * Initializes in-memory user cache from chrome.storage.local
   */
  private async initCache(): Promise<void> {
    if (this.isCacheLoaded) return;
    try {
      const stored = await this.storageGet<TrackedSnapchatUser[]>(STORAGE_KEY);
      const list = stored || (await this.storageGet<TrackedSnapchatUser[]>(BACKUP_STORAGE_KEY)) || [];
      if (Array.isArray(list)) {
        for (const u of list) {
          if (u?.id) this.usersCache.set(u.id, u);
        }
      }
      this.isCacheLoaded = true;
    } catch {
      this.isCacheLoaded = true;
    }
  }

  /**
   * Non-blocking getter for IndexedDB instance
   */
  private getDB(): Promise<IDBDatabase | null> {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }

      // 1000ms safety timeout (never blocks callers)
      const timeout = setTimeout(() => {
        resolve(null);
      }, 1000);

      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);

        req.onupgradeneeded = () => {
          try {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_USERS)) {
              const store = db.createObjectStore(STORE_USERS, { keyPath: 'id' });
              store.createIndex('name', 'name', { unique: false });
              store.createIndex('lastSeenAt', 'lastSeenAt', { unique: false });
              store.createIndex('createdAt', 'createdAt', { unique: false });
            }
          } catch {}
        };

        req.onsuccess = () => {
          clearTimeout(timeout);
          const db = req.result;
          db.onversionchange = () => {
            try {
              db.close();
            } catch {}
            this.dbPromise = null;
          };
          resolve(db);
        };

        req.onerror = () => {
          clearTimeout(timeout);
          this.dbPromise = null;
          resolve(null);
        };

        req.onblocked = () => {
          clearTimeout(timeout);
          this.dbPromise = null;
          resolve(null);
        };
      } catch {
        clearTimeout(timeout);
        this.dbPromise = null;
        resolve(null);
      }
    });

    return this.dbPromise;
  }

  /**
   * Best-effort background persistence to IndexedDB (non-blocking)
   */
  private async putInIndexedDB(user: TrackedSnapchatUser): Promise<void> {
    try {
      const db = await this.getDB();
      if (!db || !db.objectStoreNames.contains(STORE_USERS)) return;

      const tx = db.transaction(STORE_USERS, 'readwrite');
      const store = tx.objectStore(STORE_USERS);
      store.put(user);
    } catch {}
  }

  /**
   * Safe chrome.storage.local getter
   */
  private async storageGet<T>(key: string): Promise<T | null> {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        const res = await chrome.storage.local.get(key);
        return (res?.[key] as T) ?? null;
      }
    } catch {}
    return null;
  }

  /**
   * Safe chrome.storage.local setter
   */
  private async storageSet(key: string, value: any): Promise<void> {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({ [key]: value });
      }
    } catch {}
  }

  /**
   * Retrieves a single tracked user by their conversation/user ID (instant <1ms response)
   */
  public async getUser(id: string): Promise<TrackedSnapchatUser | null> {
    if (!id) return null;

    // 1. Fast in-memory cache lookup
    if (this.usersCache.has(id)) {
      return this.usersCache.get(id) || null;
    }

    await this.initCache();
    if (this.usersCache.has(id)) {
      return this.usersCache.get(id) || null;
    }

    // 2. Direct chrome.storage.local lookup
    try {
      const list =
        (await this.storageGet<TrackedSnapchatUser[]>(STORAGE_KEY)) ||
        (await this.storageGet<TrackedSnapchatUser[]>(BACKUP_STORAGE_KEY)) ||
        [];
      const found = list.find((u) => u?.id === id);
      if (found) {
        this.usersCache.set(id, found);
        return found;
      }
    } catch {}

    // 3. Fallback to IndexedDB (best-effort)
    try {
      const db = await this.getDB();
      if (db && db.objectStoreNames.contains(STORE_USERS)) {
        const user = await new Promise<TrackedSnapchatUser | null>((resolve) => {
          try {
            const tx = db.transaction(STORE_USERS, 'readonly');
            const store = tx.objectStore(STORE_USERS);
            const req = store.get(id);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
          } catch {
            resolve(null);
          }
        });
        if (user) {
          this.usersCache.set(id, user);
          return user;
        }
      }
    } catch {}

    return null;
  }

  /**
   * Saves a newly encountered user or updates an existing user entry
   * If entry doesn't exist: creates new entry with createdAt = now, lastSeenAt = now, interactionCount = 1
   * If entry exists: updates lastSeenAt = now, increments interactionCount, and updates name if provided
   */
  public async saveOrUpdateUser(data: {
    id: string;
    name?: string | null;
    url?: string;
  }): Promise<TrackedSnapchatUser> {
    const { id } = data;
    if (!id) throw new Error('Cannot track user without valid ID');

    const cleanName = data.name?.trim() || '';
    const cleanUrl = data.url?.trim() || `https://www.snapchat.com/web/${id}`;

    let existing: TrackedSnapchatUser | null = await this.getUser(id);
    const now = Date.now();
    let targetRecord: TrackedSnapchatUser;

    if (!existing) {
      targetRecord = {
        id,
        name: cleanName || 'Unknown',
        url: cleanUrl,
        createdAt: now,
        lastSeenAt: now,
        interactionCount: 1,
      };
    } else {
      // If name is provided and different from existing saved name, update it!
      const shouldUpdateName = cleanName && cleanName !== 'Unknown' && cleanName !== existing.name;
      const updatedName = shouldUpdateName ? cleanName : existing.name;

      targetRecord = {
        ...existing,
        name: updatedName,
        url: cleanUrl || existing.url,
        lastSeenAt: now,
        interactionCount: (existing.interactionCount || 0) + 1,
      };
    }

    // Update in-memory cache immediately
    this.usersCache.set(id, targetRecord);

    // Persist to chrome.storage.local
    try {
      const allUsers = Array.from(this.usersCache.values());
      await this.storageSet(STORAGE_KEY, allUsers);
      await this.storageSet(BACKUP_STORAGE_KEY, allUsers);
    } catch {}

    // Best-effort IndexedDB write
    this.putInIndexedDB(targetRecord).catch(() => {});

    return targetRecord;
  }

  /**
   * Returns all tracked Snapchat users sorted by most recently interacted first
   */
  public async getAllUsers(): Promise<TrackedSnapchatUser[]> {
    await this.initCache();

    // 1. Check in-memory cache & chrome.storage.local
    let users = Array.from(this.usersCache.values());

    if (users.length === 0) {
      try {
        const stored =
          (await this.storageGet<TrackedSnapchatUser[]>(STORAGE_KEY)) ||
          (await this.storageGet<TrackedSnapchatUser[]>(BACKUP_STORAGE_KEY)) ||
          [];
        if (Array.isArray(stored) && stored.length > 0) {
          for (const u of stored) {
            if (u?.id) this.usersCache.set(u.id, u);
          }
          users = stored;
        }
      } catch {}
    }

    // 2. Best-effort fallback to IndexedDB if storage was empty
    if (users.length === 0) {
      try {
        const db = await this.getDB();
        if (db && db.objectStoreNames.contains(STORE_USERS)) {
          const fromDb = await new Promise<TrackedSnapchatUser[]>((resolve) => {
            try {
              const tx = db.transaction(STORE_USERS, 'readonly');
              const store = tx.objectStore(STORE_USERS);
              const req = store.getAll();
              req.onsuccess = () => resolve(req.result || []);
              req.onerror = () => resolve([]);
            } catch {
              resolve([]);
            }
          });
          if (fromDb.length > 0) {
            for (const u of fromDb) {
              if (u?.id) this.usersCache.set(u.id, u);
            }
            users = fromDb;
            this.storageSet(STORAGE_KEY, users).catch(() => {});
            this.storageSet(BACKUP_STORAGE_KEY, users).catch(() => {});
          }
        }
      } catch {}
    }

    return users.sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  }

  /**
   * Deletes a tracked user from storage and cache
   */
  public async deleteUser(id: string): Promise<void> {
    this.usersCache.delete(id);
    const remaining = Array.from(this.usersCache.values());
    await this.storageSet(STORAGE_KEY, remaining);
    await this.storageSet(BACKUP_STORAGE_KEY, remaining);

    try {
      const db = await this.getDB();
      if (db && db.objectStoreNames.contains(STORE_USERS)) {
        const tx = db.transaction(STORE_USERS, 'readwrite');
        const store = tx.objectStore(STORE_USERS);
        store.delete(id);
      }
    } catch {}
  }

  /**
   * Clears all tracked users
   */
  public async clearUsers(): Promise<void> {
    this.usersCache.clear();
    await this.storageSet(STORAGE_KEY, []);
    await this.storageSet(BACKUP_STORAGE_KEY, []);

    try {
      const db = await this.getDB();
      if (db && db.objectStoreNames.contains(STORE_USERS)) {
        const tx = db.transaction(STORE_USERS, 'readwrite');
        const store = tx.objectStore(STORE_USERS);
        store.clear();
      }
    } catch {}
  }
}

export const snapchatUserService = new SnapchatUserService();
