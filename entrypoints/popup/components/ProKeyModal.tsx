import React, { useState, useEffect } from 'react';
import { licenseService } from '@/services/licenseService';
import { LicenseStatus } from '@/types/license';
import {
  X,
  Key,
  Sparkles,
  CheckCircle,
  AlertCircle,
  Clock,
  Shield,
  Layers,
} from 'lucide-react';

interface ProKeyModalProps {
  onClose: () => void;
  onActivated: () => void;
}

export const ProKeyModal: React.FC<ProKeyModalProps> = ({ onClose, onActivated }) => {
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showKeyInput, setShowKeyInput] = useState(false);

  useEffect(() => {
    refreshStatus();
  }, []);

  const refreshStatus = async () => {
    const s = await licenseService.getStatus();
    setStatus(s);
  };

  const handleActivate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setSuccess(null);
    const cleanKey = keyInput.trim();
    if (!cleanKey) {
      setError('Please enter a license key.');
      return;
    }

    setLoading(true);
    try {
      const res = await licenseService.activateKey(cleanKey);
      if (res.isValid) {
        setSuccess(`Pro successfully activated! Valid for ${res.daysRemaining || 30} days.`);
        setKeyInput('');
        await refreshStatus();
        onActivated();
      } else {
        setError(res.error || 'Failed to activate license key.');
      }
    } catch (err: any) {
      setError(err?.message || 'Activation failed.');
    } finally {
      setLoading(false);
    }
  };

  const isProActive = status?.isValid && !status?.isExpired && status.tier !== 'FREE';

  return (
    <div className="v-modal-overlay" onClick={onClose}>
      <div className="v-modal-card pro-card" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="v-modal-header">
          <div className="v-modal-title-wrap">
            <span className="v-pro-gem-icon">
              <Sparkles size={20} color="#fbbf24" />
            </span>
            <div className="v-modal-text">
              <h3 className="v-modal-title">
                {isProActive ? 'Pro Mode Status' : 'Pro License Activation'}
              </h3>
              <div className="v-modal-subtitle">
                {isProActive ? (
                  <span className="v-pro-active-badge">
                    <CheckCircle size={12} style={{ marginRight: 4 }} />
                    PRO ACTIVE ({status?.tier})
                  </span>
                ) : (
                  <span className="v-free-tier-badge">FREE TIER</span>
                )}
              </div>
            </div>
          </div>
          <button type="button" className="v-close-btn" onClick={onClose} title="Close">
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="v-modal-body">
          {/* Status Banner */}
          {isProActive ? (
            <div className="v-pro-status-banner active">
              <div className="v-banner-row">
                <Clock size={16} color="#10b981" />
                <span>
                  <strong>Validity:</strong> {status?.daysRemaining} days remaining (Expires:{' '}
                  {status?.expiresAt ? new Date(status.expiresAt).toLocaleDateString() : 'Never'})
                </span>
              </div>
              <div className="v-banner-features">
                <span>✓ Unlimited Private Vault Storage</span>
                <span>✓ Unlimited Multi-User Profiles</span>
                <span>✓ Chat Screenshot & Transcript Vault</span>
                <span>✓ High-Resolution Video Sniffer</span>
              </div>
            </div>
          ) : (
            <div className="v-pro-status-banner inactive">
              <div className="v-banner-row">
                <AlertCircle size={16} color="#f59e0b" />
                <span>
                  Free tier is limited to <strong>1 profile</strong> and{' '}
                  <strong>3 saved items</strong>. Activate a Pro key to unlock all features.
                </span>
              </div>
            </div>
          )}

          {/* Feedback messages */}
          {error && (
            <div className="v-auth-error">
              <AlertCircle size={15} style={{ flexShrink: 0, marginRight: 8 }} />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="v-auth-success">
              <CheckCircle size={15} style={{ flexShrink: 0, marginRight: 8 }} color="#10b981" />
              <span>{success}</span>
            </div>
          )}

          {/* If Pro is active, show the activated message and Done button instead of asking for code again */}
          {isProActive && !showKeyInput ? (
            <div className="v-pro-active-box">
              <div className="v-pro-active-message">
                <CheckCircle size={20} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <h4 className="v-pro-active-title">Pro mode is activated</h4>
                  <p className="v-pro-active-desc">
                    Your Pro license is active and all features are unlocked. You do not need to enter a license key again.
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="v-submit-btn pro-btn"
                onClick={onClose}
                style={{ marginTop: 8 }}
              >
                <CheckCircle size={15} style={{ marginRight: 6 }} /> Done
              </button>

              <div style={{ marginTop: 8, textAlign: 'center' }}>
                <button
                  type="button"
                  className="v-toggle-key-input-btn"
                  onClick={() => setShowKeyInput(true)}
                >
                  Have a different license key? Click here to switch
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleActivate} className="v-key-form">
              {isProActive && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
                  <button
                    type="button"
                    className="v-toggle-key-input-btn"
                    onClick={() => {
                      setShowKeyInput(false);
                      setError(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              )}
              <label className="v-input-label">
                {isProActive ? 'Enter New License Key' : 'Enter Pro License Key'}
              </label>
              <div className="v-input-field-wrap">
                <Key size={15} className="v-field-icon" />
                <input
                  type="text"
                  className="v-text-input"
                  placeholder="PRO-PRO-XXXXXXXX-XXXX-XXXXXXXXXXXX"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  autoFocus
                />
              </div>
              <button type="submit" className="v-submit-btn pro-btn" disabled={loading}>
                {loading ? (
                  'Verifying Key...'
                ) : (
                  <>
                    <Sparkles size={15} style={{ marginRight: 6 }} />{' '}
                    {isProActive ? 'Update License Key' : 'Activate Pro Features'}
                  </>
                )}
              </button>
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="v-modal-footer">
          <span className="v-modal-note">
            Keys are tied to installation instance. On extension uninstall, a fresh key is required.
          </span>
        </div>
      </div>
    </div>
  );
};
