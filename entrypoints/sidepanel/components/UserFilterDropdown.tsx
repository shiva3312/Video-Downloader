import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Users, ChevronDown, ChevronUp, X, CheckSquare, Square, Search, UserCheck } from 'lucide-react';

export interface UserFilterOption {
  id?: string;
  name: string;
}

interface UserFilterDropdownProps {
  users: UserFilterOption[];
  selectedUserNames: string[];
  onChange: (selected: string[]) => void;
  userCounts?: Record<string, number>;
}

export const UserFilterDropdown: React.FC<UserFilterDropdownProps> = ({
  users = [],
  selectedUserNames = [],
  onChange,
  userCounts = {},
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Filter users by search term
  const filteredUsers = useMemo(() => {
    const safeUsers = Array.isArray(users) ? users.filter((u) => u && typeof u.name === 'string') : [];
    if (!searchTerm.trim()) return safeUsers;
    const term = searchTerm.toLowerCase().trim();
    return safeUsers.filter((u) => u.name.toLowerCase().includes(term));
  }, [users, searchTerm]);

  // Toggle single user
  const handleToggleUser = (name: string) => {
    if (selectedUserNames.includes(name)) {
      onChange(selectedUserNames.filter((n) => n !== name));
    } else {
      onChange([...selectedUserNames, name]);
    }
  };

  // Select all currently visible users
  const handleSelectAll = () => {
    const visibleNames = filteredUsers.map((u) => u.name);
    const combined = Array.from(new Set([...selectedUserNames, ...visibleNames]));
    onChange(combined);
  };

  // Clear all selections
  const handleClearAll = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    onChange([]);
  };

  const isAllSelected =
    filteredUsers.length > 0 && filteredUsers.every((u) => selectedUserNames.includes(u.name));

  // Determine button display label
  const getButtonLabel = () => {
    if (selectedUserNames.length === 0) {
      return 'All Users';
    }
    if (selectedUserNames.length === 1) {
      return selectedUserNames[0];
    }
    return `${selectedUserNames.length} Users Selected`;
  };

  return (
    <div className="sp-user-filter-wrap" ref={dropdownRef}>
      {/* Trigger Button */}
      <button
        type="button"
        className={`sp-user-filter-btn ${selectedUserNames.length > 0 ? 'active' : ''} ${
          isOpen ? 'open' : ''
        }`}
        onClick={() => setIsOpen((prev) => !prev)}
        title="Filter saved media by friend/username"
      >
        <span className="sp-user-filter-btn-left">
          {selectedUserNames.length > 0 ? (
            <UserCheck size={14} className="sp-user-filter-icon active" />
          ) : (
            <Users size={14} className="sp-user-filter-icon" />
          )}
          <span className="sp-user-filter-label">{getButtonLabel()}</span>
        </span>

        <span className="sp-user-filter-btn-right">
          {selectedUserNames.length > 0 && (
            <span
              role="button"
              tabIndex={0}
              className="sp-user-filter-clear-pill"
              onClick={handleClearAll}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') handleClearAll();
              }}
              title="Clear user filter"
            >
              <X size={11} />
            </span>
          )}
          {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </span>
      </button>

      {/* Dropdown Menu Popover */}
      {isOpen && (
        <div className="sp-user-filter-menu" role="menu">
          {/* Header Controls */}
          <div className="sp-user-filter-menu-header">
            <span className="sp-user-filter-menu-title">Filter by User</span>
            <div className="sp-user-filter-header-actions">
              {filteredUsers.length > 0 && (
                <button
                  type="button"
                  className="sp-user-filter-action-btn"
                  onClick={isAllSelected ? handleClearAll : handleSelectAll}
                >
                  {isAllSelected ? 'Deselect All' : 'Select All'}
                </button>
              )}
              {selectedUserNames.length > 0 && (
                <button
                  type="button"
                  className="sp-user-filter-action-btn clear"
                  onClick={handleClearAll}
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Search box if users list has multiple items */}
          {users.length > 3 && (
            <div className="sp-user-filter-search-box">
              <Search size={12} className="sp-user-filter-search-icon" />
              <input
                type="text"
                className="sp-user-filter-search-input"
                placeholder="Search user..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                autoFocus
              />
              {searchTerm && (
                <button
                  type="button"
                  className="sp-user-filter-search-clear"
                  onClick={() => setSearchTerm('')}
                >
                  <X size={11} />
                </button>
              )}
            </div>
          )}

          {/* User List */}
          <div className="sp-user-filter-list">
            {users.length === 0 ? (
              <div className="sp-user-filter-empty">
                <span>No tracked users yet.</span>
                <small>Open a chat on Snapchat to track friends automatically.</small>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="sp-user-filter-empty">
                <span>No matching user found.</span>
              </div>
            ) : (
              filteredUsers.map((user) => {
                const isSelected = selectedUserNames.includes(user.name);
                const count = userCounts[user.name] || 0;

                return (
                  <div
                    key={user.id || user.name}
                    className={`sp-user-filter-item ${isSelected ? 'selected' : ''}`}
                    onClick={() => handleToggleUser(user.name)}
                  >
                    <div className="sp-user-filter-item-left">
                      {isSelected ? (
                        <CheckSquare size={14} className="sp-user-checkbox-icon checked" />
                      ) : (
                        <Square size={14} className="sp-user-checkbox-icon" />
                      )}
                      <span className="sp-user-item-name" title={user.name}>
                        {user.name}
                      </span>
                    </div>

                    {count > 0 && (
                      <span className="sp-user-item-count" title={`${count} items`}>
                        {count}
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
