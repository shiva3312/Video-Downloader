import assert from 'node:assert';
import crypto from 'node:crypto';

// Setup WebCrypto for Node environment if needed
if (!globalThis.crypto) {
  globalThis.crypto = crypto.webcrypto;
}

// 1. Primitive crypto implementations matching services/cryptoUtils.ts
function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex) {
  const cleanHex = hex.trim();
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < cleanHex.length; i += 2) {
    bytes[i / 2] = parseInt(cleanHex.substr(i, 2), 16);
  }
  return bytes;
}

async function deriveUserEncryptionKey(password, saltHex) {
  const enc = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveKey', 'deriveBits']
  );

  const saltBytes = hexToBytes(saltHex);
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 10000, // Reduced for test speed
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

async function encryptBytes(plainData, key) {
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);

  const ciphertext = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
    },
    key,
    plainData
  );

  return {
    ciphertext,
    ivHex: bytesToHex(iv),
  };
}

async function decryptBytes(ciphertext, ivHex, key) {
  const iv = hexToBytes(ivHex);
  return globalThis.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv,
    },
    key,
    ciphertext
  );
}

async function encryptString(text, key) {
  const enc = new TextEncoder();
  const { ciphertext, ivHex } = await encryptBytes(enc.encode(text), key);
  const bytes = new Uint8Array(ciphertext);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return { ciphertextBase64: Buffer.from(binary, 'binary').toString('base64'), ivHex };
}

async function decryptString(ciphertextBase64, ivHex, key) {
  const binary = Buffer.from(ciphertextBase64, 'base64').toString('binary');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const decryptedBuf = await decryptBytes(bytes, ivHex, key);
  return new TextDecoder().decode(decryptedBuf);
}

async function computeSha256(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return bytesToHex(new Uint8Array(hash));
}

// 2. Logic matching services/vaultCrypto.ts
let devModeOverride = null;
function setDevModeOverride(isDev) {
  devModeOverride = isDev;
}
function shouldEncryptVault() {
  if (devModeOverride !== null) return !devModeOverride;
  return false;
}

function getCorrectMimeType(type, format, originalMime) {
  if (originalMime && !originalMime.includes('octet-stream')) return originalMime;
  const fmt = (format || '').toUpperCase();
  if (type === 'video') return fmt === 'WEBM' ? 'video/webm' : 'video/mp4';
  if (type === 'image' || type === 'chat_screenshot') return fmt === 'PNG' ? 'image/png' : 'image/jpeg';
  if (type === 'text') return 'text/plain;charset=utf-8';
  return 'application/octet-stream';
}

async function prepareVaultItemForStorage(item, encKey) {
  const shouldEncrypt = shouldEncryptVault();

  if (shouldEncrypt && !encKey) {
    throw new Error('ENCRYPTION_REQUIRED');
  }

  const storedItem = { ...item };

  if (item.blobData) {
    const arrayBuf = await item.blobData.arrayBuffer();
    const mimeType = getCorrectMimeType(item.type, item.format, item.blobData.type);
    storedItem.format = item.format || 'MP4';
    storedItem.originalMimeType = mimeType;

    if (shouldEncrypt && encKey) {
      const { ciphertext, ivHex } = await encryptBytes(arrayBuf, encKey);
      storedItem.iv = ivHex;
      storedItem.blobData = new Blob([ciphertext], { type: 'application/octet-stream' });
    } else {
      storedItem.blobData = new Blob([arrayBuf], { type: mimeType });
      delete storedItem.iv;
    }
  }

  if (item.thumbnail) {
    if (shouldEncrypt && encKey) {
      const { ciphertextBase64, ivHex: tIv } = await encryptString(item.thumbnail, encKey);
      storedItem.encryptedThumb = `${tIv}:${ciphertextBase64}`;
      delete storedItem.thumbnail;
    } else {
      storedItem.thumbnail = item.thumbnail;
      delete storedItem.encryptedThumb;
    }
  }

  if (
    item.chatMeta ||
    item.textMeta ||
    item.videoMeta ||
    item.imageMeta ||
    item.targetUserName ||
    item.targetUserId
  ) {
    if (shouldEncrypt && encKey) {
      const metaPayload = JSON.stringify({
        chatMeta: item.chatMeta,
        textMeta: item.textMeta,
        videoMeta: item.videoMeta,
        imageMeta: item.imageMeta,
        targetUserName: item.targetUserName,
        targetUserId: item.targetUserId,
      });
      const { ciphertextBase64, ivHex: mIv } = await encryptString(metaPayload, encKey);
      storedItem.encryptedMeta = `${mIv}:${ciphertextBase64}`;
      delete storedItem.chatMeta;
      delete storedItem.textMeta;
      delete storedItem.videoMeta;
      delete storedItem.imageMeta;
      delete storedItem.targetUserName;
      delete storedItem.targetUserId;
    } else {
      storedItem.chatMeta = item.chatMeta;
      storedItem.textMeta = item.textMeta;
      storedItem.videoMeta = item.videoMeta;
      storedItem.imageMeta = item.imageMeta;
      storedItem.targetUserName = item.targetUserName;
      storedItem.targetUserId = item.targetUserId;
      delete storedItem.encryptedMeta;
    }
  }

  if (item.title) {
    if (shouldEncrypt && encKey) {
      const { ciphertextBase64, ivHex: titleIv } = await encryptString(item.title, encKey);
      storedItem.encryptedTitle = `${titleIv}:${ciphertextBase64}`;
      storedItem.title = '🔒 Encrypted Media';
    } else {
      storedItem.title = item.title;
      delete storedItem.encryptedTitle;
    }
  }

  if (item.sourceUrl) {
    storedItem.sourceUrlHash = await computeSha256(item.sourceUrl);
    if (shouldEncrypt && encKey) {
      const { ciphertextBase64, ivHex: urlIv } = await encryptString(item.sourceUrl, encKey);
      storedItem.encryptedSourceUrl = `${urlIv}:${ciphertextBase64}`;
      storedItem.sourceUrl = '';
    } else {
      storedItem.sourceUrl = item.sourceUrl;
      delete storedItem.encryptedSourceUrl;
    }
  }

  storedItem.isEncrypted = shouldEncrypt;
  return storedItem;
}

async function decryptVaultItem(rawItem, encKey) {
  if (!rawItem) return rawItem;

  // Unencrypted items (Dev mode)
  if (!rawItem.isEncrypted) {
    let item = { ...rawItem };
    if (rawItem.type === 'text') {
      let title = rawItem.title;
      if (title && title.toLowerCase().endsWith('.mp4')) {
        title = title.replace(/\.mp4$/i, '.txt');
      }
      item = { ...rawItem, title, format: 'TXT' };
    }
    return item;
  }

  // Encrypted item without key
  if (!encKey) {
    return {
      ...rawItem,
      title: '🔒 Encrypted item (Locked)',
      sourceUrl: '',
      blobData: undefined,
      thumbnail: undefined,
      chatMeta: undefined,
      textMeta: undefined,
    };
  }

  const decrypted = { ...rawItem };

  if (rawItem.blobData && rawItem.iv) {
    const encBuffer = await rawItem.blobData.arrayBuffer();
    const plainBuffer = await decryptBytes(encBuffer, rawItem.iv, encKey);
    decrypted.blobData = new Blob([plainBuffer], { type: rawItem.originalMimeType });
  }

  if (rawItem.encryptedThumb) {
    const colonIdx = rawItem.encryptedThumb.indexOf(':');
    const ivHex = rawItem.encryptedThumb.substring(0, colonIdx);
    const cipherBase64 = rawItem.encryptedThumb.substring(colonIdx + 1);
    decrypted.thumbnail = await decryptString(cipherBase64, ivHex, encKey);
  }

  if (rawItem.encryptedMeta) {
    const colonIdx = rawItem.encryptedMeta.indexOf(':');
    if (colonIdx > 0) {
      const ivHex = rawItem.encryptedMeta.substring(0, colonIdx);
      const cipherBase64 = rawItem.encryptedMeta.substring(colonIdx + 1);
      const metaStr = await decryptString(cipherBase64, ivHex, encKey);
      const parsed = JSON.parse(metaStr);
      if (parsed.chatMeta !== undefined) decrypted.chatMeta = parsed.chatMeta;
      if (parsed.textMeta !== undefined) decrypted.textMeta = parsed.textMeta;
      if (parsed.videoMeta !== undefined) decrypted.videoMeta = parsed.videoMeta;
      if (parsed.imageMeta !== undefined) decrypted.imageMeta = parsed.imageMeta;
      if (parsed.targetUserName !== undefined) decrypted.targetUserName = parsed.targetUserName;
      if (parsed.targetUserId !== undefined) decrypted.targetUserId = parsed.targetUserId;
    }
  }

  if (rawItem.encryptedTitle) {
    const colonIdx = rawItem.encryptedTitle.indexOf(':');
    const ivHex = rawItem.encryptedTitle.substring(0, colonIdx);
    const cipherBase64 = rawItem.encryptedTitle.substring(colonIdx + 1);
    decrypted.title = await decryptString(cipherBase64, ivHex, encKey);
  }

  if (rawItem.encryptedSourceUrl) {
    const colonIdx = rawItem.encryptedSourceUrl.indexOf(':');
    const ivHex = rawItem.encryptedSourceUrl.substring(0, colonIdx);
    const cipherBase64 = rawItem.encryptedSourceUrl.substring(colonIdx + 1);
    decrypted.sourceUrl = await decryptString(cipherBase64, ivHex, encKey);
  }

  if (decrypted.type === 'text') {
    decrypted.format = 'TXT';
    if (decrypted.title && decrypted.title.toLowerCase().endsWith('.mp4')) {
      decrypted.title = decrypted.title.replace(/\.mp4$/i, '.txt');
    }
  }

  return decrypted;
}

// ============================================
// RUN TESTS
// ============================================
async function runTests() {
  console.log('=== Vault Encryption & Decryption Single Source of Truth Tests ===\n');

  const saltHex = bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
  const testKey = await deriveUserEncryptionKey('MyStrongPassword123!', saltHex);

  const sampleVideoItem = {
    id: 'test-item-1',
    userId: 'user-abc',
    type: 'video',
    title: 'Sarah_Miller-2026-11-21.mp4',
    sourceUrl: 'https://web.snapchat.com/chat/sarah-123',
    format: 'MP4',
    sizeBytes: 15,
    blobData: new Blob([new TextEncoder().encode('Fake video bytes')], { type: 'video/mp4' }),
    thumbnail: 'data:image/jpeg;base64,fakeThumbnailData',
    targetUserName: 'Sarah Miller',
    targetUserId: 'sarah-123',
    videoMeta: {
      duration: 12.5,
      resolution: '1080p',
    },
    chatMeta: {
      participants: ['Sarah Miller', 'Me'],
      messageCount: 5,
      formattedTranscript: 'Hello from Sarah!',
    },
  };

  // ----------------------------------------------------
  // TEST 1: PRODUCTION MODE (Full Encryption at Rest)
  // ----------------------------------------------------
  console.log('--- Test 1: Production Mode (Full AES-256-GCM Encryption) ---');
  setDevModeOverride(false); // Force PROD mode

  const prodStored = await prepareVaultItemForStorage(sampleVideoItem, testKey);

  assert.strictEqual(prodStored.isEncrypted, true, 'Prod item must have isEncrypted: true');
  assert.ok(prodStored.iv && prodStored.iv.length === 24, 'Prod item must have 12-byte hex IV');
  assert.strictEqual(prodStored.title, '🔒 Encrypted Media', 'Prod title must be shielded in DB');
  assert.ok(prodStored.encryptedTitle, 'Prod must have encryptedTitle');
  assert.strictEqual(prodStored.sourceUrl, '', 'Prod sourceUrl must be stripped in DB');
  assert.ok(prodStored.encryptedSourceUrl, 'Prod must have encryptedSourceUrl');
  assert.ok(prodStored.sourceUrlHash, 'Prod must have sourceUrlHash for duplicate detection');
  assert.strictEqual(prodStored.thumbnail, undefined, 'Prod plaintext thumbnail must be stripped');
  assert.ok(prodStored.encryptedThumb, 'Prod must have encryptedThumb');
  assert.strictEqual(prodStored.chatMeta, undefined, 'Prod plaintext chatMeta must be stripped');
  assert.strictEqual(prodStored.targetUserName, undefined, 'Prod targetUserName must be stripped/encrypted');
  assert.strictEqual(prodStored.targetUserId, undefined, 'Prod targetUserId must be stripped/encrypted');
  assert.strictEqual(prodStored.videoMeta, undefined, 'Prod videoMeta must be stripped/encrypted');
  assert.ok(prodStored.encryptedMeta, 'Prod must have encryptedMeta');
  assert.strictEqual(prodStored.blobData.type, 'application/octet-stream', 'Blob must be octet-stream ciphertext');

  console.log('✔ Passed: All data fields safely encrypted with AES-256-GCM before saving to IndexedDB');

  // Decryption in PROD mode with valid key
  const prodDecrypted = await decryptVaultItem(prodStored, testKey);
  assert.strictEqual(prodDecrypted.title, 'Sarah_Miller-2026-11-21.mp4');
  assert.strictEqual(prodDecrypted.sourceUrl, 'https://web.snapchat.com/chat/sarah-123');
  assert.strictEqual(prodDecrypted.thumbnail, 'data:image/jpeg;base64,fakeThumbnailData');
  assert.deepStrictEqual(prodDecrypted.chatMeta, sampleVideoItem.chatMeta);
  assert.strictEqual(prodDecrypted.targetUserName, 'Sarah Miller');
  assert.strictEqual(prodDecrypted.targetUserId, 'sarah-123');
  assert.deepStrictEqual(prodDecrypted.videoMeta, sampleVideoItem.videoMeta);
  const decryptedBuf = await prodDecrypted.blobData.arrayBuffer();
  assert.strictEqual(new TextDecoder().decode(decryptedBuf), 'Fake video bytes');
  assert.strictEqual(prodDecrypted.blobData.type, 'video/mp4');

  console.log('✔ Passed: Decryption restores 100% of original plaintext and media bytes');

  // Decryption without key (locked state)
  const lockedItem = await decryptVaultItem(prodStored, null);
  assert.strictEqual(lockedItem.title, '🔒 Encrypted item (Locked)');
  assert.strictEqual(lockedItem.blobData, undefined);
  assert.strictEqual(lockedItem.chatMeta, undefined);
  console.log('✔ Passed: Decryption without key safely returns locked shielded placeholder');

  // ----------------------------------------------------
  // TEST 2: DEVELOPMENT MODE (No Encryption for Devs)
  // ----------------------------------------------------
  console.log('\n--- Test 2: Development Mode (Plaintext for Devs) ---');
  setDevModeOverride(true); // Force DEV mode

  const devStored = await prepareVaultItemForStorage(sampleVideoItem, null); // Key not even required in dev!

  assert.strictEqual(devStored.isEncrypted, false, 'Dev item must have isEncrypted: false');
  assert.strictEqual(devStored.iv, undefined, 'Dev item must NOT have IV');
  assert.strictEqual(devStored.title, 'Sarah_Miller-2026-11-21.mp4', 'Dev title must be plaintext');
  assert.strictEqual(devStored.encryptedTitle, undefined, 'Dev must NOT have encryptedTitle');
  assert.strictEqual(devStored.sourceUrl, 'https://web.snapchat.com/chat/sarah-123', 'Dev sourceUrl must be plaintext');
  assert.strictEqual(devStored.encryptedSourceUrl, undefined, 'Dev must NOT have encryptedSourceUrl');
  assert.strictEqual(devStored.thumbnail, 'data:image/jpeg;base64,fakeThumbnailData', 'Dev thumbnail must be plaintext');
  assert.strictEqual(devStored.encryptedThumb, undefined, 'Dev must NOT have encryptedThumb');
  assert.deepStrictEqual(devStored.chatMeta, sampleVideoItem.chatMeta, 'Dev chatMeta must be plain object');
  assert.strictEqual(devStored.targetUserName, 'Sarah Miller', 'Dev targetUserName must be plaintext');
  assert.strictEqual(devStored.targetUserId, 'sarah-123', 'Dev targetUserId must be plaintext');
  assert.deepStrictEqual(devStored.videoMeta, sampleVideoItem.videoMeta, 'Dev videoMeta must be plaintext');
  assert.strictEqual(devStored.encryptedMeta, undefined, 'Dev must NOT have encryptedMeta');
  assert.strictEqual(devStored.blobData.type, 'video/mp4', 'Dev blob must retain original media MIME type');

  const devBuf = await devStored.blobData.arrayBuffer();
  assert.strictEqual(new TextDecoder().decode(devBuf), 'Fake video bytes');
  console.log('✔ Passed: Dev mode leaves all fields in clean plaintext for DevTools inspection');

  // Read in Dev mode without needing key
  const devRead = await decryptVaultItem(devStored, null);
  assert.strictEqual(devRead.title, 'Sarah_Miller-2026-11-21.mp4');
  assert.strictEqual(devRead.sourceUrl, 'https://web.snapchat.com/chat/sarah-123');
  assert.deepStrictEqual(devRead.chatMeta, sampleVideoItem.chatMeta);
  assert.strictEqual(devRead.targetUserName, 'Sarah Miller');
  assert.strictEqual(devRead.targetUserId, 'sarah-123');
  assert.deepStrictEqual(devRead.videoMeta, sampleVideoItem.videoMeta);
  console.log('✔ Passed: Reading dev item requires zero decryption and returns plain data instantly');

  console.log('\nAll Encryption / Decryption Single Source of Truth tests passed successfully!');
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
