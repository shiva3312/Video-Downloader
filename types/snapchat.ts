export interface TrackedSnapchatUser {
  id: string;               // Unique chat/user ID from URL (e.g. '54b2f875-b86c-5f80-bd5c-c61df287fc91')
  name: string;             // Friend's display name extracted from the downshift toggle button
  url: string;              // Full chat URL (e.g. 'https://www.snapchat.com/web/54b2f875-b86c-5f80-bd5c-c61df287fc91')
  createdAt: number;        // Epoch timestamp when first tracked
  lastSeenAt: number;       // Epoch timestamp when user last opened/interacted with this chat
  interactionCount: number; // Number of times this chat was opened
}
