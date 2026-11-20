import assert from 'node:assert';
import crypto from 'node:crypto';

console.log('=== Running Duplicate Prevention Tests ===');

// 1. Test SHA-256 computation
async function computeSha256(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
}

const testUrl = 'https://cf-st.sc-cdn.net/d/sample-snap-video-1234.mp4';
const hash1 = await computeSha256(testUrl);
const hash2 = await computeSha256(testUrl);
assert.strictEqual(hash1, hash2, 'Hash must be deterministic');
assert.strictEqual(hash1.length, 64, 'SHA-256 hex must be 64 characters');
console.log('Test 1 Passed: Deterministic URL hashing verified.');

// 2. Simulate vault items collection
const mockVaultItems = [
  {
    id: 'item_1',
    userId: 'user_abc',
    type: 'video',
    title: 'Telegram Video 1',
    sourceUrlHash: hash1,
    sizeBytes: 1542000,
    createdAt: Date.now() - 50000,
  },
  {
    id: 'item_2',
    userId: 'user_abc',
    type: 'image',
    title: 'Snapchat Photo 1',
    sourceUrlHash: await computeSha256('https://cf-st.sc-cdn.net/d/sample-snap-photo-999.jpg'),
    sizeBytes: 450000,
    createdAt: Date.now() - 20000,
  },
];

// Test duplicate detection by URL
async function findExisting(userId, criteria) {
  const targetHash = criteria.sourceUrl ? await computeSha256(criteria.sourceUrl) : null;
  const found = mockVaultItems.find((it) => {
    if (it.userId !== userId) return false;
    if (targetHash && it.sourceUrlHash === targetHash) return true;
    if (criteria.sizeBytes && it.sizeBytes === criteria.sizeBytes && (!criteria.type || it.type === criteria.type)) return true;
    return false;
  });
  return found || null;
}

const existingVideo = await findExisting('user_abc', { sourceUrl: testUrl, type: 'video' });
assert.ok(existingVideo, 'Should find existing video by sourceUrl');
assert.strictEqual(existingVideo.id, 'item_1');
console.log('Test 2 Passed: Detected duplicate video by source URL hash.');

// Test duplicate detection by size & type
const existingBySize = await findExisting('user_abc', { sizeBytes: 1542000, type: 'video' });
assert.ok(existingBySize, 'Should find existing video by matching size & type');
console.log('Test 3 Passed: Detected duplicate video by exact size & type.');

// Test non-duplicate item
const newUrl = 'https://cf-st.sc-cdn.net/d/brand-new-video.mp4';
const notFound = await findExisting('user_abc', { sourceUrl: newUrl, type: 'video' });
assert.strictEqual(notFound, null, 'New item should not match anything');
console.log('Test 4 Passed: Unsaved item correctly returns null.');

// Test User Isolation (User XYZ must not match User ABC's items)
const otherUserMatch = await findExisting('user_xyz', { sourceUrl: testUrl, type: 'video' });
assert.strictEqual(otherUserMatch, null, 'Other user must not match duplicate');
console.log('Test 5 Passed: User isolation for duplicate check verified.');

console.log('=== ALL DUPLICATE PREVENTION TESTS PASSED! ===');
