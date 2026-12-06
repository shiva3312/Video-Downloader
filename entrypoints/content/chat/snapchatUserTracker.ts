import { snapchatUserService } from '@/services/snapchatUserService';
import { TrackedSnapchatUser } from '@/types/snapchat';

/**
 * Extracts the Snapchat chat/user ID from the URL.
 * Supports:
 * - https://www.snapchat.com/web/54b2f875-b86c-5f80-bd5c-c61df287fc91
 * - https://web.snapchat.com/54b2f875-b86c-5f80-bd5c-c61df287fc91
 */
export function extractSnapchatChatId(rawUrl?: string): string | null {
  try {
    const targetUrl = rawUrl || (typeof window !== 'undefined' ? window.location?.href : '');
    if (!targetUrl) return null;
    const url = new URL(targetUrl);
    if (!url.hostname.includes('snapchat.com')) return null;

    // Pattern 1: /web/<chatId>
    const match = url.pathname.match(/\/web\/([a-zA-Z0-9_-]+)/i);
    if (match && match[1]) {
      const id = match[1].trim();
      const lower = id.toLowerCase();
      // Exclude static navigation endpoints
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

    // Pattern 2: web.snapchat.com/<chatId>
    if (url.hostname.startsWith('web.')) {
      const segments = url.pathname.split('/').filter(Boolean);
      if (segments.length > 0 && segments[0] !== 'web' && segments[0].length >= 8) {
        return segments[0].trim();
      }
    }
  } catch {}

  return null;
}

/**
 * Cleans extracted text to get a clean target user display name
 */
export function cleanTargetUserName(raw?: string | null): string | null {
  if (!raw) return null;
  const lines = raw
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return null;

  // The first line contains the friend's name
  for (const candidate of lines) {
    const trimmed = candidate.trim();
    const lower = trimmed.toLowerCase();
    if (
      lower === 'menu' ||
      lower === 'options' ||
      lower === 'chat' ||
      lower.startsWith('active ') ||
      lower === 'active now' ||
      lower === 'delivered' ||
      lower === 'opened' ||
      lower === 'received' ||
      lower === 'typing...' ||
      lower === 'offline'
    ) {
      continue;
    }
    return trimmed;
  }

  return null;
}

/**
 * Extracts current target user name using selector:
 * Matches downshift toggle button: e.g. downshift-661-toggle-button, downshift-9-toggle-button, etc.
 */
export function extractTargetUserName(): string | null {
  try {
    if (typeof document === 'undefined') return null;

    // Primary: Snapchat Web downshift toggle button (id^='downshift-'][id$='-toggle-button'])
    const el = document.querySelector<HTMLElement>(
      "button[id^='downshift-'][id$='-toggle-button'], [id^='downshift-'][id$='-toggle-button'], button[id*='downshift'][id*='toggle-button'], #root [role='presentation'] [id^='downshift-']"
    );

    if (el) {
      const ariaLabel = el.getAttribute('aria-label');
      if (ariaLabel) {
        const cleaned = cleanTargetUserName(ariaLabel);
        if (cleaned) return cleaned;
      }

      const titleAttr = el.getAttribute('title');
      if (titleAttr) {
        const cleaned = cleanTargetUserName(titleAttr);
        if (cleaned) return cleaned;
      }

      if (typeof el.innerText === 'string' && el.innerText.trim()) {
        const cleaned = cleanTargetUserName(el.innerText);
        if (cleaned) return cleaned;
      }
    }

    // Secondary: Chat header presentation title or username heading
    const headerTitle = document.querySelector<HTMLElement>(
      "#root [role='presentation'] [data-testid*='chat-title'], #root [role='presentation'] h1, #root [role='presentation'] h2"
    );
    if (headerTitle && headerTitle.innerText) {
      const cleaned = cleanTargetUserName(headerTitle.innerText);
      if (cleaned) return cleaned;
    }

    // Tertiary: Telegram Web K and Telegram Web A/Z chat title detection
    if (typeof window !== 'undefined' && window.location?.hostname?.includes('telegram.org')) {
      const tgHeader = document.querySelector<HTMLElement>(
        '.chat-info .person .title, .chat-info .title, .chat-info .user-title, .chat-info .peer-title, .top .chat-info h3, .ChatInfo .title, .ChatInfo h3, .middle-column-header .chat-info h3, .middle-column-header .user-title'
      );
      if (tgHeader && tgHeader.innerText) {
        const cleaned = cleanTargetUserName(tgHeader.innerText);
        if (cleaned) return cleaned;
      }
      if (document.title && !document.title.toLowerCase().startsWith('telegram')) {
        const titleClean = document.title.replace(/\s*[-–|]\s*Telegram.*$/i, '').trim();
        const cleaned = cleanTargetUserName(titleClean);
        if (cleaned) return cleaned;
      }
    }
  } catch {}

  return null;
}

/**
 * Lightweight, non-intrusive background tracker for Snapchat Friends & Active Chats.
 * - Zero UI overhead: runs silently without altering page elements or showing notifications.
 * - Zero layout thrashing: uses URL routing and gentle polling without heavy subtree DOM observers.
 */
export class SnapchatUserTracker {
  private lastTrackedChatId: string | null = null;
  private lastTrackedName: string | null = null;
  private lastObservedUrl: string = '';
  private isChecking: boolean = false;
  private pollIntervalId: number | null = null;
  private retryTimeouts: number[] = [];

  constructor() {
    this.lastObservedUrl = typeof window !== 'undefined' ? window.location.href : '';
  }

  public start(): void {
    if (typeof window === 'undefined') return;

    // Check once upon initialization
    this.checkCurrentChat();

    // Listen to browser forward/backward navigations
    window.addEventListener('popstate', this.onUrlChange, { passive: true });
    window.addEventListener('hashchange', this.onUrlChange, { passive: true });

    // Lightweight URL & name polling
    this.pollIntervalId = window.setInterval(() => {
      const currentUrl = window.location.href;
      const urlChanged = currentUrl !== this.lastObservedUrl;
      const namePending = !this.lastTrackedName || this.lastTrackedName === 'Unknown';

      if (urlChanged || namePending) {
        this.lastObservedUrl = currentUrl;
        this.checkCurrentChat();
      }
    }, 1200);

    // Expose inspection helper on window for debugging in DevTools console
    try {
      (window as any).__vdSnapchatTracker = {
        getCurrentUser: () => ({
          id: extractSnapchatChatId(),
          name: extractTargetUserName(),
          url: window.location.href,
        }),
        getAllUsers: () => snapchatUserService.getAllUsers(),
        getUser: (id: string) => snapchatUserService.getUser(id),
        clearAll: () => snapchatUserService.clearUsers(),
      };
    } catch {}
  }

  public stop(): void {
    if (typeof window === 'undefined') return;

    window.removeEventListener('popstate', this.onUrlChange);
    window.removeEventListener('hashchange', this.onUrlChange);

    if (this.pollIntervalId !== null) {
      clearInterval(this.pollIntervalId);
      this.pollIntervalId = null;
    }

    this.clearRetries();
  }

  private onUrlChange = (): void => {
    this.lastObservedUrl = window.location.href;
    this.checkCurrentChat();
  };

  private clearRetries(): void {
    for (const t of this.retryTimeouts) {
      clearTimeout(t);
    }
    this.retryTimeouts = [];
  }

  /**
   * Checks the current chat URL and records the friend if newly opened or if name is different
   */
  public async checkCurrentChat(): Promise<void> {
    if (this.isChecking) return;

    try {
      const currentUrl = window.location.href;
      const chatId = extractSnapchatChatId(currentUrl);

      // Not an active friend chat URL
      if (!chatId) return;

      const targetUserName = extractTargetUserName();

      // Check if already recorded this exact chat with the exact same name
      const isSameChat = chatId === this.lastTrackedChatId;
      const isSameName = Boolean(targetUserName && targetUserName === this.lastTrackedName);

      // If same chat and same name, no update needed
      if (isSameChat && isSameName) {
        return;
      }

      this.isChecking = true;

      await snapchatUserService.saveOrUpdateUser({
        id: chatId,
        name: targetUserName,
        url: currentUrl,
      });

      this.lastTrackedChatId = chatId;
      if (targetUserName && targetUserName !== 'Unknown') {
        this.lastTrackedName = targetUserName;
        this.clearRetries();
      } else {
        // Schedule gentle retries if React hasn't rendered the header name yet
        this.scheduleGentleRetries(chatId, currentUrl);
      }
    } catch (e) {
      // Completely silent: never throw or break page execution
    } finally {
      this.isChecking = false;
    }
  }

  /**
   * Gentle retries for React DOM mounting delay
   */
  private scheduleGentleRetries(chatId: string, url: string): void {
    this.clearRetries();

    const delays = [600, 1400, 2600];
    for (const delay of delays) {
      const timer = window.setTimeout(async () => {
        try {
          if (extractSnapchatChatId() !== chatId) return;

          const name = extractTargetUserName();
          if (name && name !== 'Unknown' && name !== this.lastTrackedName) {
            await snapchatUserService.saveOrUpdateUser({
              id: chatId,
              name,
              url,
            });
            this.lastTrackedName = name;
            this.clearRetries();
          }
        } catch {}
      }, delay);

      this.retryTimeouts.push(timer);
    }
  }
}

// Singleton tracker instance
let trackerInstance: SnapchatUserTracker | null = null;

export function initSnapchatUserTracker(): SnapchatUserTracker {
  if (!trackerInstance) {
    trackerInstance = new SnapchatUserTracker();
    trackerInstance.start();
  }
  return trackerInstance;
}
