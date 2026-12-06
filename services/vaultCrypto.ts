/**
 * Vault Encryption & Decryption Service (Single Source of Truth)
 *
 * Handles client-side AES-256-GCM encryption & decryption at rest for vault items:
 * - Production: All data (blobs, thumbnails, transcripts, titles, URLs) is encrypted
 *   before being stored in IndexedDB.
 * - Development: Encryption is bypassed so developers can inspect plain data in DevTools.
 */

import { VaultItem } from '@/types/vault';
import {
  encryptBytes,
  decryptBytes,
  encryptString,
  decryptString,
  computeSha256,
} from './cryptoUtils';
import { detectMediaContainer } from '@/utils/mediaDetector';
import { formatVaultItemDisplayTitle } from '@/utils/downloader';

/**
 * Detects whether the current execution context is Development.
 * WXT/Vite sets `import.meta.env.DEV` to true during `wxt` dev server.
 */
export function isDevEnvironment(): boolean {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env) {
      if (typeof import.meta.env.DEV === 'boolean') {
        return import.meta.env.DEV;
      }
      if (import.meta.env.MODE === 'development') {
        return true;
      }
    }
  } catch {}

  try {
    if (typeof process !== 'undefined' && process.env) {
      if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
        return true;
      }
    }
  } catch {}

  return false;
}

// Runtime / Test override for dev mode
let devModeOverride: boolean | null = null;

export function setDevModeOverride(override: boolean | null): void {
  devModeOverride = override;
}

export function getDevModeOverride(): boolean | null {
  return devModeOverride;
}

/**
 * Determines whether vault items should be encrypted before saving in IndexedDB.
 * - Production (`true`): All data is encrypted with AES-256-GCM.
 * - Development (`false`): Data is saved unencrypted for easier development & debugging.
 */
export function shouldEncryptVault(): boolean {
  if (devModeOverride !== null) {
    return !devModeOverride;
  }
  return !isDevEnvironment();
}

/**
 * Returns a guaranteed valid media MIME type for HTML5 video/image playback and text notes.
 */
export function getCorrectMimeType(type?: string, format?: string, originalMime?: string): string {
  if (
    originalMime &&
    (originalMime.startsWith('video/') || originalMime.startsWith('image/')) &&
    !originalMime.includes('octet-stream')
  ) {
    return originalMime;
  }
  const fmt = (format || '').toUpperCase();
  if (type === 'video') {
    if (fmt === 'WEBM' || fmt === 'MKV') return 'video/webm';
    if (fmt === 'OGG' || fmt === 'OGV') return 'video/ogg';
    return 'video/mp4';
  }
  if (type === 'image' || type === 'chat_screenshot') {
    if (fmt === 'PNG') return 'image/png';
    if (fmt === 'WEBP') return 'image/webp';
    if (fmt === 'GIF') return 'image/gif';
    if (fmt === 'SVG') return 'image/svg+xml';
    return 'image/jpeg';
  }
  if (type === 'text') {
    return 'text/plain;charset=utf-8';
  }
  return type === 'video' ? 'video/mp4' : type === 'image' ? 'image/jpeg' : 'application/octet-stream';
}

/**
 * Prepares a VaultItem for IndexedDB storage.
 * In Prod: Encrypts binary payload (blobData), thumbnail, metadata, title, and sourceUrl.
 * In Dev: Keeps data in plaintext for easy inspection in Chrome DevTools.
 */
export async function prepareVaultItemForStorage(
  item: VaultItem,
  encKey: CryptoKey | null
): Promise<any> {
  const shouldEncrypt = shouldEncryptVault();

  // In PROD: Encryption is strictly required before saving in IndexedDB
  if (shouldEncrypt && !encKey) {
    throw new Error(
      'ENCRYPTION_REQUIRED: Active user encryption key not available. Please unlock your profile to securely encrypt files.'
    );
  }

  const storedItem: any = { ...item };

  // 1. Process binary blobData
  if (item.blobData) {
    let arrayBuf: ArrayBuffer;
    if (typeof item.blobData.arrayBuffer === 'function') {
      arrayBuf = await item.blobData.arrayBuffer();
    } else if (item.blobData instanceof ArrayBuffer) {
      arrayBuf = item.blobData;
    } else if ((item.blobData as any).buffer instanceof ArrayBuffer) {
      arrayBuf = (item.blobData as any).buffer;
    } else {
      arrayBuf = new ArrayBuffer(0);
    }

    if (arrayBuf.byteLength > 0) {
      // Sniff binary magic bytes to guarantee accurate format and container
      let sniffedFormat = item.format;
      let sniffedMime = item.blobData.type;

      try {
        const headerBytes = new Uint8Array(arrayBuf.slice(0, 128));
        const sniffed = detectMediaContainer(headerBytes);
        if (item.type === 'video' || sniffed.type === 'video') {
          sniffedFormat = sniffed.format;
          sniffedMime = sniffed.mimeType;
        } else if (item.type === 'image' || item.type === 'chat_screenshot' || sniffed.type === 'image') {
          sniffedFormat = sniffed.format;
          sniffedMime = sniffed.mimeType;
        }
      } catch {}

      sniffedMime = getCorrectMimeType(item.type, sniffedFormat, sniffedMime);
      storedItem.format = sniffedFormat;
      storedItem.originalMimeType = sniffedMime;

      if (shouldEncrypt && encKey) {
        // PROD: Encrypt binary payload with AES-256-GCM
        const { ciphertext, ivHex } = await encryptBytes(arrayBuf, encKey);
        storedItem.iv = ivHex;
        // Ciphertext stored as octet-stream so no external player can read or parse it
        storedItem.blobData = new Blob([ciphertext], { type: 'application/octet-stream' });
      } else {
        // DEV: Store raw binary blob directly with its genuine media MIME type
        storedItem.blobData = new Blob([arrayBuf], { type: sniffedMime });
        delete storedItem.iv;
      }
    }
  }

  // 2. Process thumbnail string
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

  // 3. Process sensitive chat transcripts, text metadata, target user info, and media metadata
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

  // 4. Process title
  if (item.title) {
    if (shouldEncrypt && encKey) {
      const { ciphertextBase64, ivHex: titleIv } = await encryptString(item.title, encKey);
      storedItem.encryptedTitle = `${titleIv}:${ciphertextBase64}`;
      storedItem.title = '🔒 Encrypted Media'; // Shielded placeholder at rest
    } else {
      storedItem.title = item.title;
      delete storedItem.encryptedTitle;
    }
  }

  // 5. Process sourceUrl and deterministic hash
  if (item.sourceUrl) {
    storedItem.sourceUrlHash = await computeSha256(item.sourceUrl);
    if (shouldEncrypt && encKey) {
      const { ciphertextBase64, ivHex: urlIv } = await encryptString(item.sourceUrl, encKey);
      storedItem.encryptedSourceUrl = `${urlIv}:${ciphertextBase64}`;
      storedItem.sourceUrl = ''; // Stripped at rest
    } else {
      storedItem.sourceUrl = item.sourceUrl;
      delete storedItem.encryptedSourceUrl;
    }
  }

  storedItem.isEncrypted = shouldEncrypt;
  return storedItem;
}

/**
 * Decrypts a stored vault item from IndexedDB.
 * - If item was stored unencrypted (Dev mode), returns plaintext item directly.
 * - If item is encrypted (Prod mode), decrypts all payloads using user's active AES-256-GCM key.
 */
export async function decryptVaultItem(
  rawItem: any,
  encKey: CryptoKey | null
): Promise<VaultItem> {
  if (!rawItem) return rawItem;

  // Unencrypted items (Dev mode or plaintext)
  if (!rawItem.isEncrypted) {
    let item = { ...rawItem };
    if (rawItem.type === 'text') {
      item.format = 'TXT';
    }
    item.title = formatVaultItemDisplayTitle(item);
    if (item.blobData) {
      const mimeType = getCorrectMimeType(
        item.type,
        item.format,
        item.originalMimeType || item.blobData.type
      );
      if (item.blobData.type !== mimeType) {
        item.blobData = new Blob([item.blobData], { type: mimeType });
      }
    }
    return item as VaultItem;
  }

  // Encrypted item but no key available -> return shielded locked placeholder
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

  try {
    const decrypted: VaultItem = { ...rawItem };

    // 1. Decrypt binary blobData
    if (rawItem.blobData && rawItem.iv) {
      let encBuffer: ArrayBuffer;
      if (rawItem.blobData instanceof ArrayBuffer) {
        encBuffer = rawItem.blobData;
      } else if (rawItem.blobData?.buffer instanceof ArrayBuffer) {
        encBuffer = rawItem.blobData.buffer;
      } else if (typeof rawItem.blobData.arrayBuffer === 'function') {
        encBuffer = await rawItem.blobData.arrayBuffer();
      } else {
        encBuffer = new ArrayBuffer(0);
      }

      if (encBuffer.byteLength > 0) {
        const plainBuffer = await decryptBytes(encBuffer, rawItem.iv, encKey);

        let finalMime = getCorrectMimeType(rawItem.type, rawItem.format, rawItem.originalMimeType);
        let finalFormat = rawItem.format;

        try {
          const headerBytes = new Uint8Array(plainBuffer.slice(0, 128));
          const sniffed = detectMediaContainer(headerBytes);
          if (rawItem.type === 'video' || sniffed.type === 'video') {
            finalFormat = sniffed.format;
            finalMime = sniffed.mimeType;
          } else if (rawItem.type === 'image' || rawItem.type === 'chat_screenshot' || sniffed.type === 'image') {
            finalFormat = sniffed.format;
            finalMime = sniffed.mimeType;
          }
        } catch {}

        if (rawItem.type === 'text') {
          finalFormat = 'TXT';
          finalMime = 'text/plain;charset=utf-8';
        }

        decrypted.format = finalFormat;
        decrypted.blobData = new Blob([plainBuffer], { type: finalMime });
      }
    }

    // 2. Decrypt thumbnail
    if (rawItem.encryptedThumb) {
      const colonIdx = rawItem.encryptedThumb.indexOf(':');
      if (colonIdx > 0) {
        const ivHex = rawItem.encryptedThumb.substring(0, colonIdx);
        const cipherBase64 = rawItem.encryptedThumb.substring(colonIdx + 1);
        decrypted.thumbnail = await decryptString(cipherBase64, ivHex, encKey);
      }
    }

    // 3. Decrypt chat transcripts, text metadata, target user info & media metadata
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

    // 4. Decrypt title
    if (rawItem.encryptedTitle) {
      const colonIdx = rawItem.encryptedTitle.indexOf(':');
      if (colonIdx > 0) {
        const ivHex = rawItem.encryptedTitle.substring(0, colonIdx);
        const cipherBase64 = rawItem.encryptedTitle.substring(colonIdx + 1);
        decrypted.title = await decryptString(cipherBase64, ivHex, encKey);
      }
    }

    // 5. Decrypt sourceUrl
    if (rawItem.encryptedSourceUrl) {
      const colonIdx = rawItem.encryptedSourceUrl.indexOf(':');
      if (colonIdx > 0) {
        const ivHex = rawItem.encryptedSourceUrl.substring(0, colonIdx);
        const cipherBase64 = rawItem.encryptedSourceUrl.substring(colonIdx + 1);
        decrypted.sourceUrl = await decryptString(cipherBase64, ivHex, encKey);
      }
    }

    // Universal format & title normalization to standard <username>-<date>.<ext> or <prefix>-<date>.<ext>
    if (decrypted.type === 'text') {
      decrypted.format = 'TXT';
    }
    decrypted.title = formatVaultItemDisplayTitle(decrypted);

    return decrypted;
  } catch (err) {
    console.warn('[VaultCrypto] Decryption failed for item:', rawItem.id, err);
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
}
