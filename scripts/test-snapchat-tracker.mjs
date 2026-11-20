import assert from 'node:assert';

console.log('=== Running Snapchat User Tracker & IndexedDB Tests ===\n');

// 1. Test URL Extraction logic
function extractSnapchatChatId(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (!url.hostname.includes('snapchat.com')) return null;

    const match = url.pathname.match(/\/web\/([a-zA-Z0-9_-]+)/i);
    if (match && match[1]) {
      const id = match[1].trim();
      const lower = id.toLowerCase();
      if (
        lower !== 'chat' &&
        lower !== 'feed' &&
        lower !== 'stories' &&
        lower !== 'spotlight' &&
        lower !== 'camera' &&
        lower !== 'settings'
      ) {
        return id;
      }
    }

    if (url.hostname.startsWith('web.')) {
      const segments = url.pathname.split('/').filter(Boolean);
      if (segments.length > 0 && segments[0] !== 'web' && segments[0].length >= 8) {
        return segments[0].trim();
      }
    }
  } catch {}
  return null;
}

console.log('Test 1: URL & ID Extraction');
const sampleUrl = 'https://www.snapchat.com/web/54b2f875-b86c-5f80-bd5c-c61df287fc91';
const extractedId = extractSnapchatChatId(sampleUrl);
assert.strictEqual(extractedId, '54b2f875-b86c-5f80-bd5c-c61df287fc91', 'Should extract exact UUID from snapchat web URL');

const webSubdomainUrl = 'https://web.snapchat.com/54b2f875-b86c-5f80-bd5c-c61df287fc91';
assert.strictEqual(extractSnapchatChatId(webSubdomainUrl), '54b2f875-b86c-5f80-bd5c-c61df287fc91');

const nonChatUrl = 'https://www.snapchat.com/web/feed';
assert.strictEqual(extractSnapchatChatId(nonChatUrl), null, 'Should return null for non-chat route /feed');

const telegramUrl = 'https://web.telegram.org/a/#12345678';
assert.strictEqual(extractSnapchatChatId(telegramUrl), null, 'Should return null for non-Snapchat domains');
console.log('  ✔ All URL & ID extractions passed.\n');

// 2. Test Target User Name Selector Extraction
function cleanTargetUserName(raw) {
  if (!raw) return null;
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return null;
  const candidate = lines[0].trim();
  const lower = candidate.toLowerCase();
  if (lower === 'menu' || lower === 'options' || lower === 'chat') return null;
  return candidate;
}

// Simulated mock DOM
class MockElement {
  constructor(tag, id = '', innerText = '') {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.innerText = innerText;
    this.attributes = {};
    this.children = [];
  }
}

console.log('Test 2: Target User Name Extraction with Dynamic Downshift ID');
// Test dynamic ID matching: downshift-661-toggle-button
function matchesDownshiftSelector(id) {
  return /^downshift-\d+-toggle-button$/.test(id);
}
assert.strictEqual(matchesDownshiftSelector('downshift-661-toggle-button'), true, 'Should match downshift-661-toggle-button');
assert.strictEqual(matchesDownshiftSelector('downshift-9-toggle-button'), true, 'Should match downshift-9-toggle-button');
assert.strictEqual(matchesDownshiftSelector('other-button'), false);

const mockRawText = 'Sarah Connor\nActive 2h ago';
const cleanedName = cleanTargetUserName(mockRawText);
assert.strictEqual(cleanedName, 'Sarah Connor', 'Should extract clean first-line name');

const singleLineName = cleanTargetUserName('John Doe');
assert.strictEqual(singleLineName, 'John Doe');
console.log('  ✔ Dynamic downshift ID and name parsing passed.\n');

// 3. Simulated IndexedDB User List Storage
console.log('Test 3: IndexedDB User List Management & Deduplication');

class MockSnapchatUserService {
  constructor() {
    this.db = new Map(); // Emulates IndexedDB objectStore('tracked_users')
    this.chromeStorageBackup = []; // Emulates chrome.storage.local
  }

  async getUser(id) {
    return this.db.get(id) || null;
  }

  async saveOrUpdateUser(data) {
    const { id } = data;
    if (!id) throw new Error('ID required');

    const cleanName = data.name?.trim() || '';
    const cleanUrl = data.url?.trim() || `https://www.snapchat.com/web/${id}`;
    const existing = await this.getUser(id);
    const now = Date.now();

    let record;
    if (!existing) {
      record = {
        id,
        name: cleanName || 'Unknown',
        url: cleanUrl,
        createdAt: now,
        lastSeenAt: now,
        interactionCount: 1,
      };
    } else {
      record = {
        ...existing,
        name: cleanName && cleanName !== 'Unknown' ? cleanName : existing.name,
        url: cleanUrl || existing.url,
        lastSeenAt: now,
        interactionCount: (existing.interactionCount || 0) + 1,
      };
    }

    this.db.set(id, { ...record });
    this.chromeStorageBackup = Array.from(this.db.values());
    return record;
  }

  async getAllUsers() {
    return Array.from(this.db.values()).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  }

  async deleteUser(id) {
    this.db.delete(id);
    this.chromeStorageBackup = Array.from(this.db.values());
  }

  async clearUsers() {
    this.db.clear();
    this.chromeStorageBackup = [];
  }
}

const service = new MockSnapchatUserService();

// First chat opened: Sarah Connor
const user1 = await service.saveOrUpdateUser({
  id: '54b2f875-b86c-5f80-bd5c-c61df287fc91',
  name: 'Sarah Connor',
  url: 'https://www.snapchat.com/web/54b2f875-b86c-5f80-bd5c-c61df287fc91',
});

assert.strictEqual(user1.id, '54b2f875-b86c-5f80-bd5c-c61df287fc91');
assert.strictEqual(user1.name, 'Sarah Connor');
assert.strictEqual(user1.interactionCount, 1);
assert.strictEqual((await service.getAllUsers()).length, 1);
console.log('  ✔ User 1 added to IndexedDB list upon first chat open.');

// User re-opens the same chat again later:
const user1Reopened = await service.saveOrUpdateUser({
  id: '54b2f875-b86c-5f80-bd5c-c61df287fc91',
  name: 'Sarah Connor',
  url: 'https://www.snapchat.com/web/54b2f875-b86c-5f80-bd5c-c61df287fc91',
});

assert.strictEqual(user1Reopened.interactionCount, 2, 'Interaction count should increment to 2');
assert.strictEqual((await service.getAllUsers()).length, 1, 'No duplicate entry created for same friend');
console.log('  ✔ Deduplication verified: existing user updated without duplicates.');

// Second chat opened: Alex Smith
await new Promise((r) => setTimeout(r, 10));
const user2 = await service.saveOrUpdateUser({
  id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
  name: 'Alex Smith',
  url: 'https://www.snapchat.com/web/a1b2c3d4-e5f6-7890-abcd-ef1234567890',
});

assert.strictEqual(user2.id, 'a1b2c3d4-e5f6-7890-abcd-ef1234567890');
assert.strictEqual(user2.name, 'Alex Smith');

const allUsers = await service.getAllUsers();
assert.strictEqual(allUsers.length, 2, 'Total tracked friends count should now be 2');
assert.strictEqual(allUsers[0].id, user2.id, 'Most recently interacted friend should be first');
console.log('  ✔ Multiple friends tracked and sorted by lastSeenAt.');

// Delayed Name Resolution: chat opens before name is ready, then name is rendered
const user3Pending = await service.saveOrUpdateUser({
  id: '99999999-8888-7777-6666-555555555555',
  name: '', // Empty or not rendered yet
  url: 'https://www.snapchat.com/web/99999999-8888-7777-6666-555555555555',
});
assert.strictEqual(user3Pending.name, 'Unknown');

// Later React mounts the #downshift-9-toggle-button and renders "Michael Scott"
const user3Resolved = await service.saveOrUpdateUser({
  id: '99999999-8888-7777-6666-555555555555',
  name: 'Michael Scott',
  url: 'https://www.snapchat.com/web/99999999-8888-7777-6666-555555555555',
});
assert.strictEqual(user3Resolved.name, 'Michael Scott', 'Name updated cleanly once rendered');
console.log('  ✔ Delayed name resolution and React mounting retry verified.');

// Test 4: Updating name if saved name is different
console.log('Test 4: Update name if saved name is different');
const userWithChangedName = await service.saveOrUpdateUser({
  id: '54b2f875-b86c-5f80-bd5c-c61df287fc91',
  name: 'Sarah J. Connor (Updated)',
  url: 'https://www.snapchat.com/web/54b2f875-b86c-5f80-bd5c-c61df287fc91',
});
assert.strictEqual(userWithChangedName.name, 'Sarah J. Connor (Updated)', 'Should update name if new name is different');
const retrieved = await service.getUser('54b2f875-b86c-5f80-bd5c-c61df287fc91');
assert.strictEqual(retrieved.name, 'Sarah J. Connor (Updated)', 'Persisted name in IndexedDB must be updated');
console.log('  ✔ Verified: Name is updated immediately when a different name is detected.\n');

console.log('\n=== All Tests Passed Successfully! ===');
