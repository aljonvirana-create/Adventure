import { useEffect, useRef, useState } from 'react';
import {
  CameraViewMode,
  DEFAULT_SETTINGS,
  GameSettings,
  QualityMode,
  SETTINGS_CHANGED_EVENT,
  SETTINGS_CLOSE_EVENT,
  SETTINGS_OPEN_EVENT,
  SETTINGS_SYNC_EVENT,
  loadSettings,
  normalizeSettings,
  saveSettings,
} from '../systems/settings';
import {
  HeroId,
  HeroProfile,
  PERSONALITY_DEFS,
  PROFILE_OPEN_EVENT,
  PROFILE_SYNC_EVENT,
  PROFILE_UPDATED_EVENT,
  PersonalityId,
  normalizeProfile,
  sanitizeBio,
  sanitizeHeroName,
} from '../systems/profile';

type ModalTab = 'profile' | 'game';

function emitSettingsChanged(settings: GameSettings) {
  window.dispatchEvent(new CustomEvent<GameSettings>(SETTINGS_CHANGED_EVENT, { detail: settings }));
}

function emitProfileUpdated(profile: HeroProfile) {
  window.dispatchEvent(new CustomEvent<HeroProfile>(PROFILE_UPDATED_EVENT, { detail: profile }));
}

export default function SettingsModal() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<ModalTab>('game');
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const settingsRef = useRef<GameSettings>(settings);

  const [profile, setProfile] = useState<HeroProfile>({
    name: 'Ranger',
    hero: 'ranger',
    personality: 'brave',
    bio: '',
  });
  const [savedNotice, setSavedNotice] = useState('');
  const noticeTimerRef = useRef<number | null>(null);

  const commitSettings = (next: GameSettings) => {
    settingsRef.current = next;
    setSettings(next);
  };

  useEffect(() => {
    const handleOpen = () => {
      commitSettings(loadSettings());
      setTab('game');
      setSavedNotice('');
      setOpen(true);
    };
    const handleProfileOpen = (event: Event) => {
      commitSettings(loadSettings());
      const detail = (event as CustomEvent<Partial<HeroProfile>>).detail;
      if (detail) setProfile(normalizeProfile(detail));
      setTab('profile');
      setSavedNotice('');
      setOpen(true);
    };
    const handleProfileSync = (event: Event) => {
      const detail = (event as CustomEvent<Partial<HeroProfile>>).detail;
      if (detail) setProfile(normalizeProfile(detail));
    };
    const handleClose = () => {
      setOpen(false);
    };
    const handleSync = (event: Event) => {
      const detail = (event as CustomEvent<Partial<GameSettings>>).detail;
      if (detail) {
        commitSettings(normalizeSettings({ ...settingsRef.current, ...detail }));
      } else {
        commitSettings(loadSettings());
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    window.addEventListener(SETTINGS_OPEN_EVENT, handleOpen);
    window.addEventListener(PROFILE_OPEN_EVENT, handleProfileOpen);
    window.addEventListener(PROFILE_SYNC_EVENT, handleProfileSync);
    window.addEventListener(SETTINGS_CLOSE_EVENT, handleClose);
    window.addEventListener(SETTINGS_SYNC_EVENT, handleSync);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener(SETTINGS_OPEN_EVENT, handleOpen);
      window.removeEventListener(PROFILE_OPEN_EVENT, handleProfileOpen);
      window.removeEventListener(PROFILE_SYNC_EVENT, handleProfileSync);
      window.removeEventListener(SETTINGS_CLOSE_EVENT, handleClose);
      window.removeEventListener(SETTINGS_SYNC_EVENT, handleSync);
      window.removeEventListener('keydown', handleKeyDown);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const updateSettings = (patch: Partial<GameSettings>) => {
    const next = saveSettings({ ...settingsRef.current, ...patch });
    commitSettings(next);
    emitSettingsChanged(next);
  };

  const resetDefaults = () => {
    const next = saveSettings(DEFAULT_SETTINGS);
    commitSettings(next);
    emitSettingsChanged(next);
  };

  const saveProfile = () => {
    const clean: HeroProfile = {
      name: sanitizeHeroName(profile.name, profile.hero === 'scout' ? 'Scout' : 'Ranger'),
      hero: profile.hero,
      personality: profile.personality,
      bio: sanitizeBio(profile.bio),
    };
    setProfile(clean);
    emitProfileUpdated(clean);
    setSavedNotice('Profile saved');
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setSavedNotice(''), 2200);
  };

  const activePersonality = PERSONALITY_DEFS.find((p) => p.id === profile.personality) ?? PERSONALITY_DEFS[0];

  return (
    <div
      id="settingsModal"
      className={open ? '' : 'hidden'}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settingsModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="modal-card glass settings-card">
        <div className="hud-row">
          <div>
            <h2 id="settingsModalTitle" className="settings-title">
              {tab === 'profile' ? 'Survivor Profile' : 'Settings'}
            </h2>
            <p className="settings-subtitle">
              {tab === 'profile'
                ? 'Customize your name, hero look, and personality.'
                : 'Camera, audio, and rendering quality. Saved locally.'}
            </p>
          </div>
          <button
            type="button"
            id="closeSettingsBtn"
            className="icon-btn settings-close-btn"
            aria-label="Close settings"
            onClick={() => setOpen(false)}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="settings-tabs" role="tablist" aria-label="Settings sections">
          <button
            type="button"
            id="settingsTabProfile"
            role="tab"
            aria-selected={tab === 'profile'}
            className={`settings-seg-btn ${tab === 'profile' ? 'active' : ''}`}
            onClick={() => setTab('profile')}
          >
            Profile
          </button>
          <button
            type="button"
            id="settingsTabGame"
            role="tab"
            aria-selected={tab === 'game'}
            className={`settings-seg-btn ${tab === 'game' ? 'active' : ''}`}
            onClick={() => setTab('game')}
          >
            Game
          </button>
        </div>

        {tab === 'profile' ? (
          <>
            <div className="settings-list">
              <div className="settings-row">
                <label htmlFor="profileNameInput" className="settings-label">
                  Hero Name
                </label>
                <input
                  id="profileNameInput"
                  className="name-input profile-input"
                  type="text"
                  maxLength={16}
                  placeholder="Survivor name..."
                  value={profile.name}
                  onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') saveProfile();
                  }}
                />
              </div>

              <div className="settings-row">
                <div className="settings-label">Hero Look</div>
                <div className="settings-segment" role="group" aria-label="Hero look">
                  {(['ranger', 'scout'] as HeroId[]).map((h) => {
                    const active = profile.hero === h;
                    return (
                      <button
                        key={h}
                        type="button"
                        id={h === 'ranger' ? 'profileHeroRanger' : 'profileHeroScout'}
                        className={`settings-seg-btn ${active ? 'active' : ''}`}
                        aria-pressed={active}
                        onClick={() => setProfile((p) => ({ ...p, hero: h }))}
                      >
                        {h === 'ranger' ? 'Ranger' : 'Scout'}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-label">Personality</div>
                <div className="settings-segment settings-segment-2x2" role="group" aria-label="Personality">
                  {PERSONALITY_DEFS.map((pd) => {
                    const active = profile.personality === pd.id;
                    return (
                      <button
                        key={pd.id}
                        type="button"
                        id={`profilePersonality_${pd.id}`}
                        className={`settings-seg-btn ${active ? 'active' : ''}`}
                        aria-pressed={active}
                        onClick={() => setProfile((p) => ({ ...p, personality: pd.id as PersonalityId }))}
                      >
                        {pd.label}
                      </button>
                    );
                  })}
                </div>
                <div className="settings-hint">{activePersonality.desc}</div>
              </div>

              <div className="settings-row">
                <div className="settings-row-head">
                  <label htmlFor="profileBioInput" className="settings-label">
                    Motto / Bio
                  </label>
                  <span className="settings-hint">{profile.bio.length}/48</span>
                </div>
                <input
                  id="profileBioInput"
                  className="name-input profile-input"
                  type="text"
                  maxLength={48}
                  placeholder="Optional short motto..."
                  value={profile.bio}
                  onChange={(e) => setProfile((p) => ({ ...p, bio: e.target.value }))}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') saveProfile();
                  }}
                />
              </div>
            </div>

            <div className="settings-footer">
              <span className="profile-saved-note" aria-live="polite">
                {savedNotice}
              </span>
              <button
                type="button"
                id="profileSaveBtn"
                className="craft-btn settings-done-btn"
                onClick={saveProfile}
              >
                Save Profile
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="settings-list">
              <div className="settings-row">
                <div className="settings-row-head">
                  <label htmlFor="settingsSensitivity" className="settings-label">
                    Camera Sensitivity
                  </label>
                  <span id="settingsSensitivityValue" className="settings-value">
                    {settings.cameraSensitivity.toFixed(1)}×
                  </span>
                </div>
                <input
                  id="settingsSensitivity"
                  className="settings-range"
                  type="range"
                  min={0.4}
                  max={2.0}
                  step={0.1}
                  value={settings.cameraSensitivity}
                  onChange={(e) => updateSettings({ cameraSensitivity: Number(e.target.value) })}
                />
                <div className="settings-scale">
                  <span>Slow</span>
                  <span>Default</span>
                  <span>Fast</span>
                </div>
              </div>

              <div className="settings-row settings-row-inline">
                <div>
                  <div className="settings-label">Audio</div>
                  <div className="settings-hint">Sound effects and feedback clicks.</div>
                </div>
                <button
                  type="button"
                  id="settingsAudioToggle"
                  className={`settings-toggle ${settings.muted ? '' : 'active'}`}
                  aria-pressed={!settings.muted}
                  onClick={() => updateSettings({ muted: !settings.muted })}
                >
                  {settings.muted ? 'Muted' : 'On'}
                </button>
              </div>

              <div className="settings-row settings-row-inline">
                <div>
                  <div className="settings-label">Forest Ambience</div>
                  <div className="settings-hint">Soft breeze, birds, crickets &amp; fire crackle.</div>
                </div>
                <button
                  type="button"
                  id="settingsAmbienceToggle"
                  className={`settings-toggle ${settings.ambience && !settings.muted ? 'active' : ''}`}
                  aria-pressed={settings.ambience}
                  onClick={() => updateSettings({ ambience: !settings.ambience })}
                >
                  {settings.ambience ? 'On' : 'Off'}
                </button>
              </div>

              <div className="settings-row">
                <div className="settings-label">Camera View</div>
                <div className="settings-hint">
                  Press <b>L</b> to switch view · <b>P</b> to toggle mouse-look lock (desktop).
                </div>
                <div className="settings-segment" role="group" aria-label="Camera view">
                  {(['third', 'first'] as CameraViewMode[]).map((mode) => {
                    const active = settings.cameraView === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        id={mode === 'third' ? 'settingsViewThird' : 'settingsViewFirst'}
                        className={`settings-seg-btn ${active ? 'active' : ''}`}
                        aria-pressed={active}
                        onClick={() => updateSettings({ cameraView: mode })}
                      >
                        {mode === 'third' ? 'Third-Person' : 'First-Person'}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-label">Quality</div>
                <div className="settings-hint">
                  Low-end mode disables shadows and caps pixel ratio at 1×.
                </div>
                <div className="settings-segment" role="group" aria-label="Rendering quality">
                  {(['standard', 'low'] as QualityMode[]).map((mode) => {
                    const active = settings.quality === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        id={mode === 'standard' ? 'settingsQualityStandard' : 'settingsQualityLow'}
                        className={`settings-seg-btn ${active ? 'active' : ''}`}
                        aria-pressed={active}
                        onClick={() => updateSettings({ quality: mode })}
                      >
                        {mode === 'standard' ? 'Standard' : 'Low-end'}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="settings-footer">
              <button
                type="button"
                id="openAdminFromSettingsBtn"
                className="save-ghost-btn settings-reset-btn"
                onClick={() => {
                  setOpen(false);
                  window.dispatchEvent(new CustomEvent('wildbound:admin-open'));
                }}
              >
                Server Admin
              </button>
              <button
                type="button"
                id="settingsResetBtn"
                className="save-ghost-btn settings-reset-btn"
                onClick={resetDefaults}
              >
                Reset Defaults
              </button>
              <button
                type="button"
                id="settingsDoneBtn"
                className="craft-btn settings-done-btn"
                onClick={() => setOpen(false)}
              >
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
