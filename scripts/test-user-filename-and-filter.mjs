import assert from 'node:assert';

// 1. Test Username Sanitization
function sanitizeUsernameForFilename(name) {
  if (!name) return '';
  return name
    .trim()
    .replace(/[\/\\:*?"<>|]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function getFormattedDateString(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  return `${yyyy}-${mm}-${dd}`;
}

function generateUserMediaFilename(
  username,
  type,
  extension = 'mp4',
  index = 1,
  date = new Date()
) {
  const ext = extension.replace(/^\./, '').toLowerCase() || (type === 'video' ? 'mp4' : type === 'image' ? 'jpg' : 'txt');
  const dateStr = getFormattedDateString(date);
  const cleanName = username ? sanitizeUsernameForFilename(username) : '';

  if (cleanName && cleanName.toLowerCase() !== 'unknown') {
    return `${cleanName}-${dateStr}.${ext}`;
  }

  const prefix =
    type === 'video'
      ? `Video_${index}`
      : type === 'image'
      ? `Photo_${index}`
      : type === 'text'
      ? `Note_${index}`
      : `Chat_${index}`;
  return `${prefix}-${dateStr}.${ext}`;
}

console.log('--- Suite 1: User Media Filename Generation ---');
const testDate = new Date(2026, 10, 21); // 2026-11-21
const testDateStr = '2026-11-21';

// Case 1: Standard Snapchat Friend Name
const fn1 = generateUserMediaFilename('John Doe', 'video', 'mp4', 1, testDate);
assert.strictEqual(fn1, `John_Doe-${testDateStr}.mp4`, 'Should format as John_Doe-2026-11-21.mp4');
console.log('✔ Passed: Standard name formatted as <username>-<date>.mp4');

// Case 2: Special characters in name (e.g. Sarah / Miller :*?)
const fn2 = generateUserMediaFilename('Sarah / Miller: *?', 'video', 'webm', 1, testDate);
assert.strictEqual(fn2, `Sarah_Miller-${testDateStr}.webm`, 'Should sanitize special chars');
console.log('✔ Passed: Special characters stripped');

// Case 3: Empty or Unknown username fallback
const fn3 = generateUserMediaFilename('Unknown', 'video', 'mp4', 1, testDate);
assert.strictEqual(fn3, `Video_1-${testDateStr}.mp4`, 'Should fallback to Video_1-2026-11-21.mp4');
const fn4 = generateUserMediaFilename('', 'image', 'jpg', 2, testDate);
assert.strictEqual(fn4, `Photo_2-${testDateStr}.jpg`, 'Should fallback to Photo_2-2026-11-21.jpg');
console.log('✔ Passed: Unknown and empty fallbacks');

// Suite 2: Multi-Selection User Filtering
console.log('\n--- Suite 2: Multi-Selection User Filtering ---');

const mockItems = [
  {
    id: '1',
    title: `Sarah_Miller-${testDateStr}.mp4`,
    targetUserName: 'Sarah Miller',
    targetUserId: '54b2f875-b86c-5f80-bd5c-c61df287fc91',
    format: 'MP4',
    sizeBytes: 15000000,
  },
  {
    id: '2',
    title: `John_Doe-${testDateStr}.mp4`,
    targetUserName: 'John Doe',
    targetUserId: '88c3a991-1234-5678-abcd-ef0123456789',
    format: 'WEBM',
    sizeBytes: 8000000,
  },
  {
    id: '3',
    title: `Alice_Smith-${testDateStr}.mp4`,
    targetUserName: 'Alice Smith',
    format: 'MP4',
    sizeBytes: 25000000,
  },
  {
    id: '4',
    title: `Chat_Screenshot-${testDateStr}.png`,
    chatMeta: { participants: ['Sarah Miller', 'Me'] },
    format: 'PNG',
    sizeBytes: 400000,
  },
  {
    id: '5',
    title: `Video_1-${testDateStr}.mp4`,
    format: 'MP4',
    sizeBytes: 12000000,
  },
];

function filterItemsByUsers(items, selectedUserNames) {
  if (!selectedUserNames || selectedUserNames.length === 0) return items;
  const selectedSet = new Set(selectedUserNames.map((n) => n.toLowerCase().trim()));

  return items.filter((it) => {
    if (it.targetUserName && selectedSet.has(it.targetUserName.toLowerCase().trim())) {
      return true;
    }
    if (it.targetUserId && selectedSet.has(it.targetUserId.toLowerCase().trim())) {
      return true;
    }
    if (it.chatMeta?.participants?.some((p) => selectedSet.has(p.toLowerCase().trim()))) {
      return true;
    }
    const lowerTitle = it.title.toLowerCase();
    for (const name of selectedUserNames) {
      const clean = sanitizeUsernameForFilename(name).toLowerCase();
      if (lowerTitle.includes(clean) || lowerTitle.includes(name.toLowerCase())) {
        return true;
      }
    }
    return false;
  });
}

// 1. No selection -> returns all 5 items
const resAll = filterItemsByUsers(mockItems, []);
assert.strictEqual(resAll.length, 5, 'Unfiltered returns all items');
console.log('✔ Passed: Empty filter returns all items');

// 2. Filter by single user: "Sarah Miller" -> returns items 1 and 4
const resSarah = filterItemsByUsers(mockItems, ['Sarah Miller']);
assert.strictEqual(resSarah.length, 2, 'Sarah filter should return video and chat screenshot');
assert.deepStrictEqual(resSarah.map((i) => i.id).sort(), ['1', '4']);
console.log('✔ Passed: Single user filter matches targetUserName and chatMeta.participants');

// 3. Multi-selection: "Sarah Miller" AND "John Doe" -> returns items 1, 2, and 4
const resMulti = filterItemsByUsers(mockItems, ['Sarah Miller', 'John Doe']);
assert.strictEqual(resMulti.length, 3, 'Multi filter should return items for Sarah and John');
assert.deepStrictEqual(resMulti.map((i) => i.id).sort(), ['1', '2', '4']);
console.log('✔ Passed: Multi-user selection returns union of both users');

// 4. Case-insensitivity test: "john doe" lowercase
const resLower = filterItemsByUsers(mockItems, ['john doe']);
assert.strictEqual(resLower.length, 1);
assert.strictEqual(resLower[0].id, '2');
console.log('✔ Passed: Case-insensitive matching');

// Suite 3: File Size Formatting (B, KB, MB, GB, TB)
console.log('\n--- Suite 3: File Size Formatting (B, KB, MB, GB, TB) ---');

function formatBytes(bytes, decimals = 1) {
  if (!bytes || bytes <= 0 || isNaN(bytes)) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const safeI = Math.max(0, Math.min(i, sizes.length - 1));
  const val = bytes / Math.pow(k, safeI);
  const formattedVal = safeI === 0 || val % 1 === 0 ? Math.round(val) : parseFloat(val.toFixed(dm));
  return `${formattedVal} ${sizes[safeI]}`;
}

// 0 bytes -> '0 B'
assert.strictEqual(formatBytes(0), '0 B');
assert.strictEqual(formatBytes(null), '0 B');
assert.strictEqual(formatBytes(undefined), '0 B');
console.log('✔ Passed: 0 bytes formats as "0 B"');

// Small bytes: 120 -> '120 B', 500 -> '500 B'
assert.strictEqual(formatBytes(120), '120 B');
assert.strictEqual(formatBytes(500), '500 B');
console.log('✔ Passed: Small bytes format as B (e.g. 120 B)');

// Kilobytes: 1024 -> '1 KB', 1536 -> '1.5 KB', 500 * 1024 -> '500 KB'
assert.strictEqual(formatBytes(1024), '1 KB');
assert.strictEqual(formatBytes(1536), '1.5 KB');
assert.strictEqual(formatBytes(500 * 1024), '500 KB');
console.log('✔ Passed: Kilobytes format as KB (e.g. 1 KB, 1.5 KB, 500 KB)');

// Megabytes: 1048576 -> '1 MB', 14.2 MB
assert.strictEqual(formatBytes(1024 * 1024), '1 MB');
assert.strictEqual(formatBytes(14.2 * 1024 * 1024), '14.2 MB');
console.log('✔ Passed: Megabytes format as MB (e.g. 1 MB, 14.2 MB)');

// Gigabytes: 1.5 GB
assert.strictEqual(formatBytes(1.5 * 1024 * 1024 * 1024), '1.5 GB');
assert.strictEqual(formatBytes(10 * 1024 * 1024 * 1024), '10 GB');
console.log('✔ Passed: Gigabytes format as GB (e.g. 1.5 GB, 10 GB)');

// Terabytes: 2 TB
assert.strictEqual(formatBytes(2 * 1024 * 1024 * 1024 * 1024), '2 TB');
console.log('✔ Passed: Terabytes format as TB (e.g. 2 TB)');

// Suite 4: Text Items Formatting (TXT format, .txt extension, never .mp4)
console.log('\n--- Suite 4: Text Files Formatting & Sanitization ---');

// Case 1: Filename generation for text files
const textFn1 = generateUserMediaFilename('Sarah Miller', 'text', 'txt', 1, testDate);
assert.strictEqual(textFn1, `Sarah_Miller-${testDateStr}.txt`);
assert.ok(!textFn1.endsWith('.mp4'), 'Text filename must not end with .mp4');
console.log('✔ Passed: Text filename generated with .txt extension');

// Case 2: Text file with fallback name
const textFn2 = generateUserMediaFilename(undefined, 'text', 'txt', 1, testDate);
assert.strictEqual(textFn2, `Note_1-${testDateStr}.txt`);
console.log('✔ Passed: Fallback text filename uses Note_1-YYYY-MM-DD.txt');

// Case 3: Text item normalization function
function normalizeVaultItemForDisplay(item) {
  let title = item.title;
  let format = item.format;
  if (item.type === 'text') {
    format = 'TXT';
    if (title && title.toLowerCase().endsWith('.mp4')) {
      title = title.replace(/\.mp4$/i, '.txt');
    }
  }
  return { ...item, title, format };
}

const legacyMislabeledText = {
  id: 't1',
  type: 'text',
  title: 'Sarah_Miller-2026-11-21.mp4',
  format: 'MP4',
  sizeBytes: 450,
};

const normalized = normalizeVaultItemForDisplay(legacyMislabeledText);
assert.strictEqual(normalized.format, 'TXT', 'Format must be TXT');
assert.strictEqual(normalized.title, 'Sarah_Miller-2026-11-21.txt', 'Title must end in .txt');
assert.strictEqual(formatBytes(normalized.sizeBytes), '450 B', 'Size must be 450 B');
console.log('✔ Passed: Legacy text item sanitized from .mp4/MP4 to .txt/TXT and formatted size');

// Suite 5: Tab Icon Badge Counts when Filtering by User
console.log('\n--- Suite 5: Tab Icon Badge Counts when Filtering by User ---');

const testItems = [
  { id: 'v1', type: 'video', targetUserName: 'Sarah Miller', title: 'Sarah_Miller-2026-11-21.mp4', sizeBytes: 5000000 },
  { id: 'v2', type: 'video', targetUserName: 'John Doe', title: 'John_Doe-2026-11-21.mp4', sizeBytes: 8000000 },
  { id: 'v3', type: 'video', title: 'Video_1-2026-11-21.mp4', sizeBytes: 10000000 },
  { id: 'img1', type: 'image', targetUserName: 'Sarah Miller', title: 'Sarah_Miller-2026-11-21.jpg', sizeBytes: 200000 },
  { id: 'img2', type: 'image', targetUserName: 'Bob Ross', title: 'Bob_Ross-2026-11-21.jpg', sizeBytes: 300000 },
  { id: 'chat1', type: 'chat_screenshot', chatMeta: { participants: ['Sarah Miller', 'Me'] }, title: 'Chat_1-2026-11-21.png', sizeBytes: 400000 },
  { id: 'chat2', type: 'chat_screenshot', chatMeta: { participants: ['Alice Wonder', 'Me'] }, title: 'Chat_2-2026-11-21.png', sizeBytes: 450000 },
  { id: 'txt1', type: 'text', targetUserName: 'John Doe', title: 'John_Doe-2026-11-21.txt', sizeBytes: 150 },
  { id: 'txt2', type: 'text', title: 'Note_1-2026-11-21.txt', sizeBytes: 200 },
];

function computeTabStats(allItems, selectedUserNames = []) {
  const filtered = filterItemsByUsers(allItems, selectedUserNames);
  let videoCount = 0;
  let imageCount = 0;
  let chatCount = 0;
  let textCount = 0;
  let totalBytes = 0;

  for (const it of filtered) {
    totalBytes += it.sizeBytes || 0;
    if (it.type === 'video') videoCount++;
    else if (it.type === 'image') imageCount++;
    else if (it.type === 'chat_screenshot') chatCount++;
    else if (it.type === 'text') textCount++;
  }

  return {
    totalCount: filtered.length,
    videoCount,
    imageCount,
    chatCount,
    textCount,
    totalBytes,
  };
}

// 1. Unfiltered: returns global totals
const globalStats = computeTabStats(testItems, []);
assert.strictEqual(globalStats.videoCount, 3, 'Unfiltered: 3 videos');
assert.strictEqual(globalStats.imageCount, 2, 'Unfiltered: 2 images');
assert.strictEqual(globalStats.chatCount, 2, 'Unfiltered: 2 chat screenshots');
assert.strictEqual(globalStats.textCount, 2, 'Unfiltered: 2 texts');
assert.strictEqual(globalStats.totalCount, 9, 'Unfiltered: 9 total items');
console.log('✔ Passed: Unfiltered tab icon counts match total items in vault');

// 2. Filter by "Sarah Miller": counts beside icons update to Sarah's items only!
const sarahStats = computeTabStats(testItems, ['Sarah Miller']);
assert.strictEqual(sarahStats.videoCount, 1, 'Sarah has 1 video');
assert.strictEqual(sarahStats.imageCount, 1, 'Sarah has 1 image');
assert.strictEqual(sarahStats.chatCount, 1, 'Sarah has 1 chat screenshot');
assert.strictEqual(sarahStats.textCount, 0, 'Sarah has 0 texts');
assert.strictEqual(sarahStats.totalCount, 3, 'Sarah has 3 total items');
console.log('✔ Passed: When filtered by "Sarah Miller", icon counts update to [1 Video, 1 Image, 1 Screenshot, 0 Texts]');

// 3. Filter by "John Doe":
const johnStats = computeTabStats(testItems, ['John Doe']);
assert.strictEqual(johnStats.videoCount, 1, 'John has 1 video');
assert.strictEqual(johnStats.imageCount, 0, 'John has 0 images');
assert.strictEqual(johnStats.chatCount, 0, 'John has 0 chat screenshots');
assert.strictEqual(johnStats.textCount, 1, 'John has 1 text');
assert.strictEqual(johnStats.totalCount, 2, 'John has 2 total items');
console.log('✔ Passed: When filtered by "John Doe", icon counts update to [1 Video, 0 Images, 0 Screenshots, 1 Text]');

// 4. Multi-selection: "Sarah Miller" + "John Doe"
const multiStats = computeTabStats(testItems, ['Sarah Miller', 'John Doe']);
assert.strictEqual(multiStats.videoCount, 2, 'Sarah + John: 2 videos');
assert.strictEqual(multiStats.imageCount, 1, 'Sarah + John: 1 image');
assert.strictEqual(multiStats.chatCount, 1, 'Sarah + John: 1 screenshot');
assert.strictEqual(multiStats.textCount, 1, 'Sarah + John: 1 text');
assert.strictEqual(multiStats.totalCount, 5, 'Sarah + John: 5 total items');
console.log('✔ Passed: When multi-selected, icon counts update to union of selected users');

// 5. Clear filter: reverts back to unfiltered global totals
const clearedStats = computeTabStats(testItems, []);
assert.deepStrictEqual(clearedStats, globalStats, 'Cleared filter must match global stats');
console.log('✔ Passed: Clearing filter restores global counts beside all icons');

// Suite 6: Unified Filename Format for Videos, Images, Texts, and Screenshots
console.log('\n--- Suite 6: Unified Filename Format for Video & Image & Text ---');

function formatVaultItemDisplayTitle(item) {
  const itemType = item.type || 'video';
  let defaultExt =
    itemType === 'text'
      ? 'txt'
      : itemType === 'image' || itemType === 'chat_screenshot'
      ? 'jpg'
      : 'mp4';
  if (itemType === 'chat_screenshot') defaultExt = 'png';
  if (itemType === 'video' && (item.format === 'WEBM' || item.format === 'MKV')) {
    defaultExt = item.format.toLowerCase();
  } else if (itemType === 'image' && (item.format === 'PNG' || item.format === 'WEBP')) {
    defaultExt = item.format.toLowerCase();
  }

  const rawExt = (item.format || defaultExt).toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt === 'txt' || itemType === 'text' ? 'txt' : rawExt;

  const itemDate = item.createdAt ? new Date(item.createdAt) : new Date();
  const dateStr = getFormattedDateString(itemDate);

  let rawUsername = item.targetUserName;
  if (!rawUsername || rawUsername === 'Unknown') {
    if (item.chatMeta?.participants && Array.isArray(item.chatMeta.participants) && item.chatMeta.participants.length > 0) {
      const p = item.chatMeta.participants.find((name) => name && name !== 'Unknown' && name !== 'Me');
      if (p) rawUsername = p;
    }
  }

  if (rawUsername && rawUsername.trim() && rawUsername.toLowerCase() !== 'unknown') {
    const cleanUser = sanitizeUsernameForFilename(rawUsername);
    if (cleanUser) {
      return `${cleanUser}-${dateStr}.${ext}`;
    }
  }

  const currentTitle = (item.title || '').trim();
  const standardPattern = /^[a-zA-Z0-9_]+-\d{4}-\d{2}-\d{2}\.[a-zA-Z0-9]+$/i;

  if (
    currentTitle &&
    standardPattern.test(currentTitle) &&
    !currentTitle.includes('(') &&
    !currentTitle.startsWith('blob:') &&
    !currentTitle.includes('://')
  ) {
    if (itemType === 'text' && currentTitle.toLowerCase().endsWith('.mp4')) {
      return currentTitle.replace(/\.mp4$/i, '.txt');
    }
    return currentTitle;
  }

  return generateUserMediaFilename(undefined, itemType, ext, 1, itemDate);
}

// 1. Video with username
const vNamed = formatVaultItemDisplayTitle({
  type: 'video',
  targetUserName: 'Sarah Miller',
  createdAt: testDate.getTime(),
});
assert.strictEqual(vNamed, 'Sarah_Miller-2026-11-21.mp4', 'Video with username must format as <username>-<date>.mp4');
console.log('✔ Passed: Video with username matches Sarah_Miller-2026-11-21.mp4');

// 2. Image with username
const imgNamed = formatVaultItemDisplayTitle({
  type: 'image',
  targetUserName: 'Sarah Miller',
  format: 'JPG',
  createdAt: testDate.getTime(),
});
assert.strictEqual(imgNamed, 'Sarah_Miller-2026-11-21.jpg', 'Image with username must format as <username>-<date>.jpg');
console.log('✔ Passed: Image with username matches Sarah_Miller-2026-11-21.jpg');

// 3. Text with username
const textNamed = formatVaultItemDisplayTitle({
  type: 'text',
  targetUserName: 'Sarah Miller',
  createdAt: testDate.getTime(),
});
assert.strictEqual(textNamed, 'Sarah_Miller-2026-11-21.txt', 'Text with username must format as <username>-<date>.txt');
console.log('✔ Passed: Text with username matches Sarah_Miller-2026-11-21.txt');

// 4. Video without username (replaces legacy "Video 1 (Nov 21, 1:15 PM)")
const vGeneric = formatVaultItemDisplayTitle({
  type: 'video',
  title: 'Video 1 (Nov 21, 1:15 PM)',
  createdAt: testDate.getTime(),
});
assert.strictEqual(vGeneric, 'Video_1-2026-11-21.mp4', 'Generic video must format as Video_1-<date>.mp4');
console.log('✔ Passed: Generic video title normalized to Video_1-2026-11-21.mp4');

// 5. Image without username (replaces legacy "Snapchat Photo (Nov 21, 1:15 PM)")
const imgGeneric = formatVaultItemDisplayTitle({
  type: 'image',
  title: 'Snapchat Photo (Nov 21, 1:15 PM)',
  createdAt: testDate.getTime(),
});
assert.strictEqual(imgGeneric, 'Photo_1-2026-11-21.jpg', 'Generic image must format as Photo_1-<date>.jpg');
console.log('✔ Passed: Generic photo title normalized to Photo_1-2026-11-21.jpg');

// 6. Telegram document video with participant in chatMeta
const tgVideo = formatVaultItemDisplayTitle({
  type: 'video',
  title: 'telegram_document_5516.mp4',
  chatMeta: { participants: ['Alex Smith', 'Me'] },
  createdAt: testDate.getTime(),
});
assert.strictEqual(tgVideo, 'Alex_Smith-2026-11-21.mp4', 'Telegram video with chatMeta participant must format with username');
console.log('✔ Passed: Telegram video with participant normalized to Alex_Smith-2026-11-21.mp4');

console.log('\nAll tests passed successfully!');
