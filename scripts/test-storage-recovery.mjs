import assert from 'node:assert';

console.log('=== Running Storage Recovery & Persistence Tests ===');

// Mock chrome.storage.local
const chromeLocalStorage = new Map();
globalThis.chrome = {
  storage: {
    local: {
      get: async (key) => {
        if (typeof key === 'string') {
          return { [key]: chromeLocalStorage.get(key) };
        }
        return {};
      },
      set: async (obj) => {
        for (const [k, v] of Object.entries(obj)) {
          chromeLocalStorage.set(k, v);
        }
      },
      remove: async (key) => {
        chromeLocalStorage.delete(key);
      },
    },
  },
};

// Simulated mock IndexedDB
let mockIndexedDBUsers = [];

// Emulate VaultStorage dual-persistence logic
async function putUser(user) {
  // 1. Write to mock IndexedDB
  mockIndexedDBUsers.push({ ...user });

  // 2. Mirror into chrome.storage.local (immune to clear cookies/site data)
  const users = (await chrome.storage.local.get('vd_users_backup'))?.vd_users_backup || [];
  const idx = users.findIndex((u) => u.id === user.id || u.username === user.username);
  if (idx >= 0) users[idx] = user;
  else users.push(user);
  await chrome.storage.local.set({ vd_users_backup: users, vd_last_active_username: user.username });
}

async function getAllUsers() {
  if (mockIndexedDBUsers.length > 0) {
    return mockIndexedDBUsers;
  }

  // Fallback: If IndexedDB was wiped, recover from chrome.storage.local
  const backup = (await chrome.storage.local.get('vd_users_backup'))?.vd_users_backup || [];
  if (backup.length > 0) {
    // Re-hydrate IndexedDB
    mockIndexedDBUsers = [...backup];
    return backup;
  }
  return [];
}

// 1. Create a user
const testUser = {
  id: 'user_123',
  username: 'Alex',
  isPro: true,
  createdAt: Date.now(),
};
await putUser(testUser);

let loaded = await getAllUsers();
assert.strictEqual(loaded.length, 1);
assert.strictEqual(loaded[0].username, 'Alex');
console.log('Test 1 Passed: User "Alex" saved to both stores.');

// 2. Simulate Chrome "Clear Cookies and Site Data" (IndexedDB wiped completely)
mockIndexedDBUsers = [];
console.log('Simulating Chrome "Clear site data" wipe on IndexedDB...');

// 3. Request users after wipe -> should auto-recover from chrome.storage.local
loaded = await getAllUsers();
assert.strictEqual(loaded.length, 1);
assert.strictEqual(loaded[0].username, 'Alex');
assert.strictEqual(mockIndexedDBUsers.length, 1, 'IndexedDB must be re-hydrated');
console.log('Test 2 Passed: User "Alex" recovered from chrome.storage.local and IndexedDB was re-hydrated!');

// 4. Verify last active username is also retained
const lastUser = (await chrome.storage.local.get('vd_last_active_username'))?.vd_last_active_username;
assert.strictEqual(lastUser, 'Alex');
console.log('Test 3 Passed: Last active username preserved:', lastUser);

console.log('=== ALL STORAGE RECOVERY TESTS PASSED! ===');
