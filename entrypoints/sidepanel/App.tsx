import React, { useState, useEffect, useMemo } from 'react';
import { authService } from '@/services/authService';
import { vaultStorage } from '@/services/vaultStorage';
import { snapchatUserService } from '@/services/snapchatUserService';
import { sanitizeUsernameForFilename } from '@/utils/downloader';
import { ActiveSession } from '@/types/auth';
import { VaultItem, VaultMediaType } from '@/types/vault';
import { SidePanelHeader } from './components/SidePanelHeader';
import { VaultTabContent } from './components/VaultTabContent';
import { UserFilterDropdown, UserFilterOption } from './components/UserFilterDropdown';
import { SidePanelRegister } from './components/SidePanelRegister';
import { SidePanelProLocked } from './components/SidePanelProLocked';
import { ProKeyModal } from '@/entrypoints/popup/components/ProKeyModal';
import { MediaPreviewModal } from '@/entrypoints/components/MediaPreviewModal';
import { Film, Image as ImageIcon, MessageSquare, FileText, Loader2, ShieldAlert } from 'lucide-react';
import { isAppExpired, APP_EXPIRATION_DATE_STR } from '@/utils/expiration';
import './style.css';

export const App: React.FC = () => {
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<VaultMediaType>('video');
  const [searchQuery, setSearchQuery] = useState('');
  const [allItems, setAllItems] = useState<VaultItem[]>([]);
  const [selectedUserNames, setSelectedUserNames] = useState<string[]>([]);
  const [trackedUsers, setTrackedUsers] = useState<UserFilterOption[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [savingInfo, setSavingInfo] = useState<{ type?: string; title?: string } | null>(null);

  const [previewItem, setPreviewItem] = useState<VaultItem | null>(null);
  const [showProModal, setShowProModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    checkSession();
  }, []);

  useEffect(() => {
    if (session?.userId && session.isPro) {
      loadVaultData();
    }
  }, [session, searchQuery]);

  // Listen for live vault save events to show loader, update list, and redirect to tab
  useEffect(() => {
    const handleRuntimeMessage = (message: any) => {
      if (message?.type === 'VAULT_SAVE_IN_PROGRESS') {
        setIsSaving(true);
        setSavingInfo({
          type: message.payload?.type,
          title: message.payload?.title,
        });
        const incomingType = message.payload?.type as VaultMediaType;
        if (incomingType && ['video', 'image', 'chat_screenshot', 'text'].includes(incomingType)) {
          setActiveTab(incomingType);
        }
      } else if (message?.type === 'VAULT_ITEM_SAVED') {
        setIsSaving(false);
        setSavingInfo(null);
        const targetType = message.payload?.type as VaultMediaType;
        if (targetType && ['video', 'image', 'chat_screenshot', 'text'].includes(targetType)) {
          setActiveTab(targetType);
        }
        // Reset any filter so the newly saved item is immediately visible
        setSelectedUserNames([]);
        loadVaultData(targetType);
        const tabNames: Record<string, string> = {
          video: 'Videos',
          image: 'Images',
          chat_screenshot: 'Screenshots',
          text: 'Texts & Notes',
        };
        const tabName = targetType ? tabNames[targetType] || 'Vault' : 'Vault';
        showToast(`✅ Saved & updated ${tabName}!`);
      } else if (message?.type === 'VAULT_SAVE_ERROR') {
        setIsSaving(false);
        setSavingInfo(null);
        showToast(`⚠️ Save error: ${message.payload?.error || 'Failed to save'}`);
      }
    };

    chrome.runtime.onMessage.addListener(handleRuntimeMessage);
    return () => {
      chrome.runtime.onMessage.removeListener(handleRuntimeMessage);
    };
  }, [session, activeTab]);

  const checkSession = async () => {
    const safetyTimer = setTimeout(() => {
      setLoading(false);
    }, 1200);

    try {
      const active = await authService.getActiveSession();
      setSession(active);
    } catch (err) {
      console.error('Session check failed:', err);
    } finally {
      clearTimeout(safetyTimer);
      setLoading(false);
    }
  };

  const loadVaultData = async (tabToLoad?: VaultMediaType) => {
    if (!session?.userId) return;
    if (tabToLoad) {
      setActiveTab(tabToLoad);
    }
    try {
      const fetchedItems = await vaultStorage.getItems(session.userId, {
        query: searchQuery,
        sort: 'newest',
      });
      setAllItems(fetchedItems);
      loadTrackedUsers(fetchedItems);
    } catch (err) {
      console.error('Failed to load vault items:', err);
    }
  };

  const loadTrackedUsers = async (currentItems: VaultItem[] = allItems) => {
    try {
      const snapchatUsers = (await snapchatUserService.getAllUsers()) || [];
      const userMap = new Map<string, UserFilterOption>();

      // 1. All tracked Snapchat users
      if (Array.isArray(snapchatUsers)) {
        for (const u of snapchatUsers) {
          if (u?.name && typeof u.name === 'string' && u.name.trim() && u.name !== 'Unknown') {
            userMap.set(u.name.toLowerCase().trim(), { id: u.id, name: u.name.trim() });
          }
        }
      }

      // 2. Discover usernames from all vault items
      if (Array.isArray(currentItems)) {
        for (const it of currentItems) {
          if (it?.targetUserName && typeof it.targetUserName === 'string' && it.targetUserName.trim() && it.targetUserName !== 'Unknown') {
            userMap.set(it.targetUserName.toLowerCase().trim(), {
              id: it.targetUserId,
              name: it.targetUserName.trim(),
            });
          }
          if (it?.chatMeta?.participants && Array.isArray(it.chatMeta.participants)) {
            for (const p of it.chatMeta.participants) {
              if (p && typeof p === 'string' && p.trim() && p !== 'Unknown' && p.toLowerCase() !== 'me') {
                userMap.set(p.toLowerCase().trim(), { name: p.trim() });
              }
            }
          }
        }
      }

      const sorted = Array.from(userMap.values()).sort((a, b) => a.name.localeCompare(b.name));
      setTrackedUsers(sorted);
    } catch (err) {
      console.warn('Failed to load tracked users for filter:', err);
    }
  };

  const itemMatchesUser = (it: VaultItem, userNameOrId: string): boolean => {
    if (!it || !userNameOrId) return false;
    const target = userNameOrId.toLowerCase().trim();
    const cleanTarget = sanitizeUsernameForFilename(userNameOrId).toLowerCase();

    const targetUserName =
      it.targetUserName && typeof it.targetUserName === 'string'
        ? it.targetUserName.toLowerCase().trim()
        : '';
    if (targetUserName && (targetUserName === target || targetUserName.includes(target))) {
      return true;
    }

    const targetUserId =
      it.targetUserId && typeof it.targetUserId === 'string'
        ? it.targetUserId.toLowerCase().trim()
        : '';
    if (targetUserId && targetUserId === target) {
      return true;
    }

    if (it.chatMeta?.participants && Array.isArray(it.chatMeta.participants)) {
      const hasParticipant = it.chatMeta.participants.some(
        (p) =>
          p &&
          typeof p === 'string' &&
          (p.toLowerCase().trim() === target || p.toLowerCase().trim().includes(target))
      );
      if (hasParticipant) return true;
    }

    const lowerTitle = (it.title || '').toLowerCase();
    if (
      (cleanTarget && lowerTitle.includes(cleanTarget)) ||
      (target && lowerTitle.includes(target))
    ) {
      return true;
    }

    return false;
  };

  // Filter all vault items by selected users (or all if none selected)
  const filteredAllItems = useMemo(() => {
    if (!Array.isArray(allItems)) return [];
    if (!selectedUserNames || selectedUserNames.length === 0) return allItems;

    return allItems.filter((it) => {
      return selectedUserNames.some((name) => itemMatchesUser(it, name));
    });
  }, [allItems, selectedUserNames]);

  // Dynamically compute stats from filteredAllItems so counts beside icons update instantly when user filter changes
  const tabStats = useMemo(() => {
    let videoCount = 0;
    let imageCount = 0;
    let chatCount = 0;
    let textCount = 0;
    let totalBytes = 0;

    for (const it of filteredAllItems) {
      totalBytes += it.sizeBytes || 0;
      if (it.type === 'video') videoCount++;
      else if (it.type === 'image') imageCount++;
      else if (it.type === 'chat_screenshot') chatCount++;
      else if (it.type === 'text') textCount++;
    }

    return {
      totalCount: filteredAllItems.length,
      videoCount,
      imageCount,
      chatCount,
      textCount,
      totalBytes,
    };
  }, [filteredAllItems]);

  // Current active tab items from the filtered set
  const activeTabItems = useMemo(() => {
    return filteredAllItems.filter((it) => it.type === activeTab);
  }, [filteredAllItems, activeTab]);

  // Compute item count per user for the active tab
  const userCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!Array.isArray(trackedUsers) || !Array.isArray(allItems)) return counts;

    for (const u of trackedUsers) {
      if (!u?.name || typeof u.name !== 'string') continue;
      let count = 0;
      for (const it of allItems) {
        if (!it) continue;
        if (it.type === activeTab && itemMatchesUser(it, u.name)) {
          count++;
        }
      }
      counts[u.name] = count;
    }
    return counts;
  }, [trackedUsers, allItems, activeTab]);

  const showToast = (message: string) => {
    setToast(message);
    setTimeout(() => {
      setToast(null);
    }, 2800);
  };

  const handleLogout = async () => {
    await authService.logout();
    setSession(null);
    showToast('Signed out of Vault');
  };

  if (loading) {
    return (
      <div className="sp-loading-screen">
        <span className="v-loading-spinner" />
        <span>Loading Media Vault...</span>
      </div>
    );
  }

  // 1. If not logged in -> Show Account Creation / Sign In in Side Panel
  if (!session) {
    return (
      <div className="sp-auth-wrapper">
        <SidePanelRegister
          onAuthenticated={(s) => {
            setSession(s);
            showToast(`Welcome, ${s.username}!`);
          }}
        />
      </div>
    );
  }

  // 2. If user is Free -> Side Panel content is locked (Pro Feature Gate)
  if (!session.isPro) {
    return (
      <SidePanelProLocked
        session={session}
        onActivated={() => {
          checkSession();
          showToast('⭐ Pro Activated! Media Vault unlocked.');
        }}
        onLogout={handleLogout}
      />
    );
  }

  // 3. If user is PRO -> Show Full Media Vault with the 3 Tabs
  return (
    <div className="sp-container">
      {/* Toast Notification */}
      {toast && <div className="sp-toast">{toast}</div>}

      {/* Expiration Notice Banner if expired */}
      {isAppExpired() && (
        <div
          style={{
            background: 'rgba(239, 68, 68, 0.12)',
            borderBottom: '1px solid rgba(239, 68, 68, 0.28)',
            padding: '8px 12px',
            fontSize: '11px',
            color: '#fca5a5',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <ShieldAlert size={15} style={{ flexShrink: 0, color: '#ef4444' }} />
          <span>
            Application expired on <strong>{APP_EXPIRATION_DATE_STR}</strong>. New downloads and captures are disabled. Existing items can be previewed or exported to PC.
          </span>
        </div>
      )}

      {/* Header with Search and User Info */}
      <SidePanelHeader
        session={session}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onOpenProModal={() => setShowProModal(true)}
        onLogout={handleLogout}
        totalStats={{
          totalCount: tabStats.totalCount,
          totalBytes: tabStats.totalBytes,
        }}
      />

      {/* 4 Main Tabs: Video, Images, Chat Screenshot, Text (Icon-only with tooltips for a concise UI) */}
      <nav className="sp-tabs-nav" aria-label="Media Tabs">
        <button
          type="button"
          className={`sp-tab-btn ${activeTab === 'video' ? 'active' : ''}`}
          onClick={() => setActiveTab('video')}
          title={`Videos (${tabStats.videoCount})`}
          aria-label={`Videos (${tabStats.videoCount})`}
        >
          <Film size={16} />
          <span className="sp-tab-badge">{tabStats.videoCount}</span>
        </button>

        <button
          type="button"
          className={`sp-tab-btn ${activeTab === 'image' ? 'active' : ''}`}
          onClick={() => setActiveTab('image')}
          title={`Images (${tabStats.imageCount})`}
          aria-label={`Images (${tabStats.imageCount})`}
        >
          <ImageIcon size={16} />
          <span className="sp-tab-badge">{tabStats.imageCount}</span>
        </button>

        <button
          type="button"
          className={`sp-tab-btn ${activeTab === 'chat_screenshot' ? 'active' : ''}`}
          onClick={() => setActiveTab('chat_screenshot')}
          title={`Chat Screenshots (${tabStats.chatCount})`}
          aria-label={`Chat Screenshots (${tabStats.chatCount})`}
        >
          <MessageSquare size={16} />
          <span className="sp-tab-badge">{tabStats.chatCount}</span>
        </button>

        <button
          type="button"
          className={`sp-tab-btn ${activeTab === 'text' ? 'active' : ''}`}
          onClick={() => setActiveTab('text')}
          title={`Texts & Notes (${tabStats.textCount})`}
          aria-label={`Texts & Notes (${tabStats.textCount})`}
        >
          <FileText size={16} />
          <span className="sp-tab-badge">{tabStats.textCount}</span>
        </button>
      </nav>

      {/* User Multi-Selection Filter Toolbar */}
      <div className="sp-filter-toolbar">
        <UserFilterDropdown
          users={trackedUsers}
          selectedUserNames={selectedUserNames}
          onChange={setSelectedUserNames}
          userCounts={userCounts}
        />
      </div>

      {/* Saving In Progress Animated Banner */}
      {isSaving && (
        <div className="sp-saving-banner">
          <Loader2 size={16} className="sp-icon-spin" color="#38bdf8" />
          <div className="sp-saving-text">
            <strong>Saving in progress...</strong>
            <span>
              {savingInfo?.title
                ? `Encrypting "${savingInfo.title}" to Vault`
                : 'Content is being saved & encrypted to Vault'}
            </span>
          </div>
        </div>
      )}

      {/* Tab Body Content */}
      <main className="sp-content-body">
        <VaultTabContent
          type={activeTab}
          items={activeTabItems}
          userId={session.userId}
          onPreview={(item) => setPreviewItem(item)}
          onItemDeleted={loadVaultData}
          onShowToast={showToast}
          isFiltered={selectedUserNames.length > 0}
          onClearFilter={() => setSelectedUserNames([])}
        />
      </main>

      {/* Modals */}
      {previewItem && (
        <MediaPreviewModal item={previewItem} onClose={() => setPreviewItem(null)} />
      )}

      {showProModal && (
        <ProKeyModal
          onClose={() => setShowProModal(false)}
          onActivated={() => {
            checkSession();
            showToast('Pro License Activated!');
          }}
        />
      )}
    </div>
  );
};

export default App;
