import { useEffect } from 'react';
import SettingsModal from './SettingsModal';
import AdminModal from './AdminModal';

function CloseIcon() {
  return (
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
  );
}

function LoginOverlay() {
  return (
    <>
      <div id="loginHeroTag">
        <div
          style={{
            fontSize: 11,
            letterSpacing: '0.22em',
            color: '#e3b959',
            fontWeight: 700,
            textTransform: 'uppercase',
          }}
        >
          3D Survivor Preview
        </div>
        <div
          id="previewHeroName"
          className="font-title"
          style={{
            fontSize: 28,
            fontWeight: 900,
            color: '#f3f1ea',
            textShadow: '0 3px 16px rgba(0,0,0,0.85)',
          }}
        >
          Ranger
        </div>
        <div
          id="previewHeroDesc"
          style={{
            fontSize: 12,
            color: '#a7b8ad',
            textShadow: '0 2px 8px rgba(0,0,0,0.85)',
          }}
        >
          Sunglasses, Blue Fleece Jacket &amp; Gray Trousers
        </div>
      </div>

      <div id="loginScreen">
        <div className="login-card">
          <div className="status-pill">
            <span className="status-dot" /> Wildbound 3D • WebGL
          </div>

          <div>
            <div
              style={{
                fontSize: 11,
                letterSpacing: '0.3em',
                color: '#e3b959',
                fontWeight: 700,
                textTransform: 'uppercase',
                marginBottom: 5,
              }}
            >
              3D Survival Adventure
            </div>
            <h1
              className="font-title"
              style={{
                fontSize: 44,
                fontWeight: 900,
                lineHeight: 1,
                letterSpacing: '0.02em',
                color: '#f3f1ea',
              }}
            >
              WILDBOUND
            </h1>
            <div
              style={{
                fontSize: 11,
                letterSpacing: '0.24em',
                color: '#93a89c',
                marginTop: 7,
                textTransform: 'uppercase',
              }}
            >
              Lost in the Deep Forest
            </div>
          </div>

          <div
            id="authCard"
            className="glass auth-card"
            style={{
              borderRadius: 24,
              padding: '24px 26px',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            {/* Header switches between Sign In & Create a New Hero */}
            <div id="authCardHeader" className="auth-card-header">
              <div id="authHeaderTitle" className="auth-header-title">
                Sign In
              </div>
              <button
                type="button"
                id="accModeSignIn"
                className="link-ghost-btn hidden"
              >
                ← Back to Sign In
              </button>
            </div>

            {/* Signed-in header bar (only shown once authenticated) */}
            <div
              id="signedInRow"
              className="hidden"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                paddingBottom: 12,
                borderBottom: '1px solid rgba(243,241,234,0.09)',
              }}
            >
              <div style={{ fontSize: 12.5, color: '#a7b8ad' }}>
                Signed in as{' '}
                <span id="signedInName" style={{ color: '#e3b959', fontWeight: 800 }}>
                  Player
                </span>
              </div>
              <button type="button" id="signOutBtn" className="save-ghost-btn">
                Sign Out
              </button>
            </div>

            {/* Hero selection — shown on Create a New Hero screen (AQWorlds-style) */}
            <div id="heroSection" className="hidden">
              <div className="auth-section-label">Choose Your 3D Hero</div>
              <div className="hero-select-grid">
                <button type="button" className="hero-card active" data-hero="ranger">
                  <div className="hc-title">Ranger</div>
                </button>
                <button type="button" className="hero-card" data-hero="scout">
                  <div className="hc-title">Scout</div>
                </button>
              </div>
            </div>

            {/* Server selection — shown once signed in */}
            <div id="serverSection" className="hidden">
              <div className="auth-section-label">Server</div>
              <div className="hero-select-grid">
                <button type="button" className="server-card active" data-server="global">
                  <div className="hc-title">Global Server</div>
                </button>
                <button type="button" className="server-card" data-server="private">
                  <div className="hc-title">Private Server</div>
                </button>
              </div>
              <div id="roomCodeRow" className="hidden">
                <input
                  id="roomCodeInput"
                  className="name-input"
                  type="text"
                  maxLength={20}
                  placeholder="Room code — share it with friends"
                  style={{ marginTop: 10 }}
                />
              </div>
            </div>

            {/* Credentials form — shown on Sign In / Create a New Hero / Reset */}
            <div id="accountForm" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                id="accountNameInput"
                className="name-input"
                type="text"
                maxLength={16}
                placeholder="Username"
                autoComplete="username"
                style={{ padding: '12px 14px' }}
              />
              <div className="pass-wrap">
                <input
                  id="accountPassInput"
                  className="name-input"
                  type="password"
                  maxLength={32}
                  placeholder="Password"
                  autoComplete="current-password"
                  style={{ padding: '12px 46px 12px 14px', width: '100%' }}
                />
                <button
                  type="button"
                  id="togglePassBtn"
                  className="pass-eye-btn"
                  aria-label="Show password"
                  title="Show password"
                >
                  <svg
                    id="iconEyeShow"
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                  <svg
                    id="iconEyeHide"
                    className="hidden"
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-6.5 0-10-8-10-8a18.45 18.45 0 0 1 5.06-5.94" />
                    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c6.5 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                </button>
              </div>
              <div
                id="accountMsg"
                style={{ fontSize: 11.5, color: '#e0544e', minHeight: 14, lineHeight: 1.4 }}
              />
              <button
                type="button"
                id="accountActionBtn"
                className="btn-gold"
                style={{
                  width: '100%',
                  padding: 15,
                  borderRadius: 14,
                  fontSize: 13.5,
                  letterSpacing: '0.14em',
                  textTransform: 'uppercase',
                }}
              >
                Sign In
              </button>
              <div id="accModeRow" className="auth-switch-row">
                <button type="button" id="forgotPassBtn" className="link-ghost-btn">
                  Forgot password?
                </button>
                <button type="button" id="accModeCreate" className="link-ghost-btn auth-create-link">
                  Create Account →
                </button>
              </div>
            </div>

            {/* Play CTA — shown once signed in */}
            <button
              id="startGameBtn"
              className="btn-gold hidden"
              style={{
                width: '100%',
                padding: 16,
                borderRadius: 14,
                fontSize: 14,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
              }}
            >
              Start 3D Adventure
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function HudOverlay() {
  return (
    <>
      <div id="gameHUD" className="hidden">
        <div id="chatDock" className="hidden">
          <div
            style={{
              fontSize: 10,
              color: '#a7b8ad',
              letterSpacing: '.08em',
              margin: '0 0 5px 2px',
            }}
          >
            <span id="chatStatus" title="Offline" />
            <span id="chatRoomLabel">OFFLINE · LOCAL WORLD</span>
          </div>
          <input
            id="chatInput"
            type="text"
            maxLength={140}
            autoComplete="off"
            placeholder="Say something…  ↵"
            aria-label="Multiplayer chat"
          />
        </div>

        {/* Top-left status (clickable to open Survivor Profile) */}
        <div
          id="hudProfileCard"
          className="hud-tl hud-glass"
          role="button"
          tabIndex={0}
          title="Edit Profile (Name & Personality)"
          aria-label="Edit survivor profile"
        >
          <div style={{ display: 'flex', gap: 11, alignItems: 'flex-start' }}>
            <div className="portrait-wrap">
              <svg viewBox="0 0 100 100" fill="none">
                <circle
                  cx="50"
                  cy="50"
                  r="47"
                  stroke="rgba(224,84,78,0.22)"
                  strokeWidth="3.2"
                  pathLength="100"
                  strokeDasharray="76.4 100"
                  transform="rotate(137.5 50 50)"
                  strokeLinecap="round"
                />
                <circle
                  id="hudHpArc"
                  cx="50"
                  cy="50"
                  r="47"
                  stroke="#e0544e"
                  strokeWidth="3.2"
                  pathLength="100"
                  strokeDasharray="76.4 100"
                  transform="rotate(137.5 50 50)"
                  strokeLinecap="round"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="40.5"
                  stroke="rgba(91,155,213,0.22)"
                  strokeWidth="3"
                  pathLength="100"
                  strokeDasharray="52.8 100"
                  transform="rotate(-5 50 50)"
                  strokeLinecap="round"
                />
                <circle
                  id="hudExpArc"
                  cx="50"
                  cy="50"
                  r="40.5"
                  stroke="#5b9bd5"
                  strokeWidth="3"
                  pathLength="100"
                  strokeDasharray="0 100"
                  transform="rotate(-5 50 50)"
                  strokeLinecap="round"
                />
              </svg>
              <div id="hudPortrait" className="portrait-face">
                🤠
              </div>
              <div id="hudLevelBadge" className="lvl-badge">
                1
              </div>
            </div>

            <div style={{ flex: 1, minWidth: 0, paddingTop: 2 }}>
              <div
                id="hudPlayerName"
                style={{
                  fontSize: 13.5,
                  fontWeight: 800,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: '#e3b959',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Survivor
              </div>
              <div
                id="hudClassLabel"
                style={{
                  fontSize: 10,
                  color: '#a7b8ad',
                  fontWeight: 600,
                  letterSpacing: '0.04em',
                  marginTop: 2,
                }}
              >
                Wild Ranger · Lvl 1
              </div>
              <div className="bar-wrap" style={{ marginTop: 8 }}>
                <div className="bar-label">
                  <span>HP</span>
                  <span id="hudHpText">100 / 100</span>
                </div>
                <div className="bar-track">
                  <div id="hudHpBar" className="bar-fill fill-hp" style={{ width: '100%' }} />
                </div>
              </div>
              <div
                id="hudZoneLabel"
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  letterSpacing: '0.1em',
                  marginTop: 8,
                  color: '#e3b959',
                }}
              >
                SAFE ZONE
              </div>
              <div
                id="hudCabinBuff"
                className="hidden"
                style={{ fontSize: 10, color: '#e3b959', fontWeight: 700, marginTop: 1 }}
              >
                Cabin Buff: 2x EXP
              </div>
            </div>
          </div>

          <div
            style={{
              height: 1,
              background: 'rgba(243,241,234,0.09)',
              marginTop: 10,
            }}
          />

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              marginTop: 9,
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: '0.08em',
              color: '#93a89c',
            }}
          >
            <span>
              <span style={{ color: '#dd8a3e' }}>●</span> HUNGER{' '}
              <span id="hudHungerText" style={{ color: '#f3f1ea', letterSpacing: '0.02em' }}>
                100 / 100
              </span>
            </span>
            <span>
              <span style={{ color: '#5b9bd5' }}>●</span> EXP{' '}
              <span id="hudExpText" style={{ color: '#f3f1ea', letterSpacing: '0.02em' }}>
                0 / 40
              </span>
            </span>
          </div>
        </div>

        {/* Top-right controls & quest tracker */}
        <div className="hud-tr">
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 8,
              alignItems: 'center',
            }}
          >
            <div
              className="hud-glass"
              style={{
                padding: '8px 14px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 700,
                letterSpacing: '0.04em',
                color: '#f3f1ea',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <span id="timeIcon" style={{ display: 'inline-flex' }}>
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                >
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                </svg>
              </span>
              <span id="timeText">Morning</span>
            </div>
            <button id="muteBtn" className="icon-btn" title="Toggle Sound" aria-label="Toggle Sound">
              <span id="iconSoundOn">
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" stroke="none" />
                  <path d="M16 8.5a5 5 0 0 1 0 7" />
                  <path d="M18.6 6a8.6 8.6 0 0 1 0 12" />
                </svg>
              </span>
              <span id="iconSoundOff" className="hidden">
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" stroke="none" />
                  <path d="M16 9.5l5 5M21 9.5l-5 5" />
                </svg>
              </span>
            </button>
            <button id="camResetBtn" className="icon-btn" title="Switch POV (P) · Scroll / I / O" aria-label="Switch POV">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
                <circle cx="12" cy="12" r="3.2" />
              </svg>
            </button>
            <button id="mapBtn" className="icon-btn" title="Map (M)" aria-label="Map">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4z" />
                <path d="M8 2v16" />
                <path d="M16 6v16" />
              </svg>
            </button>
            <button id="marketBtn" className="icon-btn" title="Market (K)" aria-label="Market">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="9" cy="21" r="1" />
                <circle cx="20" cy="21" r="1" />
                <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
              </svg>
            </button>
            <button
              id="adminHudBtn"
              className="icon-btn hidden"
              title="Admin Panel (Ctrl+Shift+A)"
              aria-label="Admin Panel"
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2l7 4v6c0 5-3.5 9-7 10-3.5-1-7-5-7-10V6l7-4z" />
              </svg>
            </button>
            <button id="settingsBtn" className="icon-btn" title="Settings" aria-label="Settings">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </button>
            <button
              id="logoutBtn"
              className="icon-btn"
              title="Log Out / Switch Account"
              aria-label="Log Out"
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <path d="M16 17l5-5-5-5" />
                <path d="M21 12H9" />
              </svg>
            </button>
          </div>

          <div id="questCard" className="hud-glass quest-card">
            <div className="hud-row quest-card-head">
              <span
                id="questChapterBadge"
                style={{
                  fontSize: 10,
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.18em',
                  color: '#e3b959',
                }}
              >
                Chapter 1
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  id="questProgressText"
                  style={{ fontSize: 11, fontWeight: 700, color: '#f3f1ea' }}
                >
                  0/1
                </span>
                <button
                  id="questCollapseBtn"
                  type="button"
                  className="quest-collapse-btn"
                  aria-expanded="true"
                  aria-label="Toggle quest tracker"
                  title="Minimize quest tracker"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M6 15l6-6 6 6" />
                  </svg>
                </button>
              </div>
            </div>
            <div id="questCardBody" className="quest-card-body">
              <div
                id="questTitle"
                style={{
                  fontSize: 15,
                  fontWeight: 750,
                  letterSpacing: '0.01em',
                  color: '#f3f1ea',
                  marginBottom: 5,
                }}
              >
                Find the Sharp Stone
              </div>
              <div
                id="questDesc"
                style={{
                  fontSize: 12,
                  color: '#a7b8ad',
                  lineHeight: 1.55,
                  marginBottom: 14,
                }}
              >
                Follow the golden beam and press F.
              </div>
              <div className="bar-track">
                <div id="questProgressBar" className="bar-fill" style={{ width: '0%' }} />
              </div>
              <button
                id="dailyGoalsToggle"
                type="button"
                style={{
                  marginTop: 12,
                  padding: 0,
                  border: 0,
                  background: 'none',
                  color: '#e3b959',
                  font: "700 10px 'Segoe UI',system-ui",
                  letterSpacing: '.12em',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                  pointerEvents: 'auto',
                }}
              >
                Daily Goals · <span id="dailyGoalsCount">0/3</span>
              </button>
              <div
                id="dailyGoalsList"
                className="hidden"
                style={{
                  marginTop: 8,
                  display: 'grid',
                  gap: 5,
                  fontSize: 11,
                  color: '#a7b8ad',
                }}
              />
            </div>
          </div>
        </div>

        {/* Boss HP Bar */}
        <div id="bossBarContainer" className="hud-glass hidden">
          <div className="hud-row" style={{ marginBottom: 10 }}>
            <span
              style={{
                fontSize: 12,
                fontWeight: 750,
                letterSpacing: '0.14em',
                color: '#f3f1ea',
              }}
            >
              ALPHA FOREST BOAR
            </span>
            <span
              id="bossHpText"
              style={{ fontSize: 11, fontWeight: 600, color: '#a7b8ad' }}
            >
              280 / 280
            </span>
          </div>
          <div className="bar-track" style={{ height: 6 }}>
            <div id="bossHpBar" className="bar-fill fill-hp" style={{ width: '100%' }} />
          </div>
        </div>

        {/* Active food buffs */}
        <div id="buffStrip" />

        {/* Minimap */}
        <canvas id="minimap" width={296} height={296} title="Map (M)" />
        <div id="dangerVignette" />

        {/* Context prompt */}
        <div id="actionPrompt" className="hidden">
          Press F
        </div>

        {/* In-game tutorial */}
        <div id="tutorialBox" className="hud-glass hidden">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              marginBottom: 10,
            }}
          >
            <div
              style={{
                fontSize: 10,
                fontWeight: 800,
                letterSpacing: '0.16em',
                color: '#e3b959',
                textTransform: 'uppercase',
              }}
            >
              Tutorial{' '}
              <span
                id="tutorialProgress"
                style={{ color: '#a7b8ad', letterSpacing: '0.04em', marginLeft: 6 }}
              >
                1 / 9
              </span>
            </div>
            <button id="tutorialSkipBtn" title="Skip tutorial">
              Skip
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span id="tutorialKeys" className="kbd" style={{ whiteSpace: 'nowrap' }}>
              WASD
            </span>
            <span
              id="tutorialText"
              style={{ fontSize: 13, color: '#f3f1ea', fontWeight: 550, lineHeight: 1.5 }}
            >
              Move around the forest
            </span>
          </div>
        </div>

        {/* Bottom camera hint (desktop) */}
        <div className="cam-hint hud-glass">
          Hold <span className="kbd">Drag</span> Orbit · <span className="kbd">Scroll</span> /{' '}
          <span className="kbd">P</span> POV · <span className="kbd">Shift</span> Sprint ·{' '}
          <span className="kbd">M</span> Map
        </div>

        {/* Subtle center crosshair (visible ONLY in First-Person POV) */}
        <div id="fpCrosshair" aria-hidden="true" />

        {/* Minimalist Skill Bar (only unlocked skills appear — Lv 4/8/14/22) */}
        <div id="skillBar" className="skill-bar hidden" aria-label="Skills">
          <button type="button" id="skillBtn_thunder" className="skill-slot hidden" data-skill="thunder" title="Thunder Storm (3)">
            <span className="sk">3</span>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" />
            </svg>
            <span className="skill-cd-fill" />
            <span className="skill-cd-txt" />
          </button>
          <button type="button" id="skillBtn_frost" className="skill-slot hidden" data-skill="frost" title="Frost Nova (4)">
            <span className="sk">4</span>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9L4.9 19.1" />
            </svg>
            <span className="skill-cd-fill" />
            <span className="skill-cd-txt" />
          </button>
          <button type="button" id="skillBtn_ember" className="skill-slot hidden" data-skill="ember" title="Ember Wave (5)">
            <span className="sk">5</span>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3c2 4 6 6 6 11a6 6 0 1 1-12 0c0-2.5 1.2-4.5 2.6-6.2.4 1.6 1.4 2.4 2.4 2.7-.2-2.8.1-5.4 1-7.5z" />
            </svg>
            <span className="skill-cd-fill" />
            <span className="skill-cd-txt" />
          </button>
          <button type="button" id="skillBtn_dash" className="skill-slot hidden" data-skill="dash" title="Wind Dash (6)">
            <span className="sk">6</span>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9.6 4.6A2 2 0 1 1 11 8H2M17.6 9.6A2 2 0 1 1 19 13H2M12.6 19.4A2 2 0 1 0 14 16H2" />
            </svg>
            <span className="skill-cd-fill" />
            <span className="skill-cd-txt" />
          </button>
        </div>

        {/* Hotbar */}
        <div className="hotbar hud-glass">
          <button id="slotKnife" className="slot active">
            <span className="sk">1</span>
            <span
              id="slotKnifeIcon"
              className="si"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 12V7a2 2 0 0 1 4 0v4M10 11V6a2 2 0 0 1 4 0v5M14 11V7a2 2 0 0 1 4 0v6c0 4.4-2.6 8-6.5 8H10a4 4 0 0 1-4-4v-5z" />
                <path d="M6 13h6a2 2 0 0 1 0 4H9" />
              </svg>
            </span>
            <span id="slotKnifeLabel" className="sl">
              Fist
            </span>
          </button>
          <button id="slotAxe" className="slot locked">
            <span className="sk">2</span>
            <span
              id="slotAxeIcon"
              className="si"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M14 5l5 5c-2.5 2-5.5 2.5-8 1l-3-3c1.5-2.5 3.5-4.5 6-3z" />
                <path d="M11 11L4 18" />
                <path d="M14.5 8.5L16.5 6.5" />
              </svg>
            </span>
            <span id="slotAxeLabel" className="sl">
              Axe
            </span>
          </button>
          <div className="divider" />
          <button id="slotFood" className="slot" title="Eat Food (E)">
            <span className="sk">E</span>
            <span
              className="si"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 7c-3.5-2.2-7.5.2-7.5 4.8 0 4.8 3.2 8.7 5.8 8.7.9 0 1.3-.5 1.7-.5s.8.5 1.7.5c2.6 0 5.8-3.9 5.8-8.7C19.5 7.2 15.5 4.8 12 7z" />
                <path d="M12 7V3.5" />
                <path d="M12.5 5.2c1.8-1.4 3.8-1.4 4.8-.6-1 1.6-2.9 2.2-4.8.6z" />
              </svg>
            </span>
            <span id="hudFoodCount" className="sc">
              0
            </span>
          </button>
          <div className="divider" />
          <button id="openCraftBtn" className="slot" style={{ width: 64 }}>
            <span className="sk">U</span>
            <span
              className="si"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
              </svg>
            </span>
            <span className="sl">Craft</span>
          </button>
          <button id="bagBtn" className="slot" title="Bag (B)">
            <span className="sk">B</span>
            <span
              className="si"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 7h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z" />
                <path d="M9 7V5a3 3 0 0 1 6 0v2" />
                <path d="M4 13h16" />
              </svg>
            </span>
            <span className="sl">Bag</span>
          </button>
        </div>

        {/* Touch Controls (Analog Joystick + Right-Thumb Action Cluster) */}
        <div id="touchControls">
          <div id="touchJoystick" role="application" aria-label="Movement joystick">
            <div className="joy-ring" />
            <div id="touchJoyKnob" className="joy-knob" />
          </div>
          <div id="touchActionGroup">
            <div className="mini-row">
              <button
                id="touchMountBtn"
                type="button"
                className="touch-mini"
                title="Mount (G)"
                aria-label="Toggle Mount"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="5.5" cy="17.5" r="3.5" />
                  <circle cx="18.5" cy="17.5" r="3.5" />
                  <path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM12 17.5V14l-3-3 4-3 2 3h2" />
                </svg>
              </button>
              <button id="touchLieBtn" type="button" className="touch-mini" aria-label="Lie down">
                Lie
              </button>
              <button id="touchSitBtn" type="button" className="touch-mini" aria-label="Sit">
                Sit
              </button>
            </div>
            <div className="mini-row">
              <button
                id="touchJumpBtn"
                type="button"
                className="touch-mini touch-jump"
                aria-label="Jump"
              >
                Jump
              </button>
              <button id="touchActionBtn" type="button" aria-label="Action">
                F
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Rotate-to-landscape prompt (coarse-pointer phones held in portrait) */}
      <div id="rotateOverlay" role="dialog" aria-live="polite" aria-label="Rotate your device">
        <div className="rotate-card">
          <svg
            className="rotate-icon"
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="7" y="2" width="10" height="20" rx="2" />
            <line x1="12" y1="18" x2="12.01" y2="18" />
            <path d="M2 12a10 10 0 0 1 3-7.1" />
            <path d="M2 7v5h5" />
          </svg>
          <div className="rotate-title">WILDBOUND</div>
          <p className="rotate-text">Rotate your device to play</p>
        </div>
      </div>
    </>
  );
}

function GameModals() {
  return (
    <>
      {/* Story Modal */}
      <div id="storyModal" className="hidden">
        <div className="story-box glass">
          <div id="storyAvatar" className="story-avatar">
            🧙‍♂️
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="hud-row" style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span
                  id="storyChapter"
                  style={{
                    padding: '4px 11px',
                    borderRadius: 999,
                    background: 'transparent',
                    border: '1px solid rgba(227,185,89,0.45)',
                    color: '#e3b959',
                    fontSize: 10,
                    fontWeight: 800,
                    letterSpacing: '0.14em',
                    textTransform: 'uppercase',
                  }}
                >
                  Chapter 1
                </span>
                <span
                  id="storySpeaker"
                  style={{ fontSize: 12, fontWeight: 600, color: '#a7b8ad' }}
                >
                  Forest Guide
                </span>
              </div>
              <button
                id="storySkipBtn"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#93a89c',
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '4px 8px',
                  cursor: 'pointer',
                }}
              >
                Skip
              </button>
            </div>
            <h3
              id="storyTitle"
              style={{ fontSize: 16, fontWeight: 800, color: '#f3f1ea', marginBottom: 6 }}
            >
              Lost in the Whispering Woods
            </h3>
            <p
              id="storyText"
              style={{ fontSize: 13, color: '#a7b8ad', lineHeight: 1.6, marginBottom: 16 }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                id="storyContinueBtn"
                className="craft-btn"
                style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Craft Modal */}
      <div id="craftModal" className="hidden">
        <div className="modal-card glass">
          <div className="hud-row">
            <div>
              <h2 style={{ fontSize: 20, fontWeight: 800, color: '#f3f1ea' }}>
                Craft &amp; Upgrades
              </h2>
              <p style={{ fontSize: 12, color: '#a7b8ad', lineHeight: 1.55, marginTop: 4 }}>
                Forge gear and build your cabin.
              </p>
            </div>
            <button id="closeCraftBtn" className="icon-btn" aria-label="Close">
              <CloseIcon />
            </button>
          </div>
          <div id="craftList" />
        </div>
      </div>

      {/* Bag Modal */}
      <div id="bagModal" className="hidden">
        <div className="modal-card glass">
          <div className="hud-row">
            <div>
              <h2 style={{ fontSize: 20, fontWeight: 800, color: '#f3f1ea' }}>Bag</h2>
              <p style={{ fontSize: 12, color: '#a7b8ad', lineHeight: 1.55, marginTop: 4 }}>
                Materials, food, gear &amp; mounts.
              </p>
            </div>
            <button id="closeBagBtn" className="icon-btn" aria-label="Close">
              <CloseIcon />
            </button>
          </div>
          <div id="bagList" />
        </div>
      </div>

      {/* Cook Modal */}
      <div id="cookModal" className="hidden">
        <div className="modal-card glass">
          <div className="hud-row">
            <div>
              <h2 style={{ fontSize: 20, fontWeight: 800, color: '#f3f1ea' }}>
                Campfire Cooking
              </h2>
              <p style={{ fontSize: 12, color: '#a7b8ad', lineHeight: 1.55, marginTop: 4 }}>
                60-second buff recipes at the fire.
              </p>
            </div>
            <button id="closeCookBtn" className="icon-btn" aria-label="Close">
              <CloseIcon />
            </button>
          </div>
          <div
            id="cookList"
            style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 18 }}
          />
        </div>
      </div>

      {/* Perk Modal */}
      <div id="perkModal" className="hidden">
        <div className="modal-card glass">
          <div className="hud-row">
            <div>
              <h2 id="perkTitle" style={{ fontSize: 20, fontWeight: 800, color: '#e3b959' }}>
                Level 25 Milestone
              </h2>
              <p style={{ fontSize: 12, color: '#a7b8ad', lineHeight: 1.55, marginTop: 4 }}>
                Choose one permanent perk. It stacks with future milestones.
              </p>
            </div>
          </div>
          <div
            id="perkList"
            style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 18 }}
          />
        </div>
      </div>

      {/* Market Modal */}
      <div id="marketModal" className="hidden">
        <div className="modal-card glass market-card">
          <div className="hud-row">
            <div>
              <h2 style={{ fontSize: 20, fontWeight: 800, color: '#f3f1ea' }}>Market</h2>
            </div>
            <button id="closeMarketBtn" className="icon-btn" aria-label="Close">
              <CloseIcon />
            </button>
          </div>
          <div id="marketList" />
        </div>
      </div>

      {/* Map Modal */}
      <div id="mapModal" className="hidden">
        <div className="modal-card glass" style={{ textAlign: 'center', maxWidth: 600 }}>
          <div className="hud-row" style={{ marginBottom: 16 }}>
            <h2 style={{ fontSize: 20, fontWeight: 800, color: '#f3f1ea' }}>World Map</h2>
            <button id="closeMapBtn" className="icon-btn" aria-label="Close">
              <CloseIcon />
            </button>
          </div>
          <canvas
            id="mapCanvas"
            width={1040}
            height={1040}
            style={{
              width: 'min(520px,80vw)',
              height: 'auto',
              borderRadius: 16,
              border: '1px solid var(--line)',
              background: '#132019',
            }}
          />
          <p style={{ fontSize: 12, color: '#93a89c', lineHeight: 1.55, marginTop: 14 }}>
            Gold marker = objective · M or Esc to close
          </p>
        </div>
      </div>

      {/* End / Defeat Modal */}
      <div id="endModal" className="hidden">
        <div className="modal-card glass" style={{ textAlign: 'center' }}>
          <div id="endIcon" style={{ fontSize: 44, marginBottom: 14 }}>
            🏆
          </div>
          <h2
            id="endTitle"
            style={{
              fontSize: 30,
              fontWeight: 900,
              letterSpacing: '0.02em',
              color: '#f3f1ea',
              marginBottom: 10,
            }}
          >
            VICTORY!
          </h2>
          <p
            id="endDesc"
            style={{ fontSize: 13, color: '#a7b8ad', lineHeight: 1.65, marginBottom: 24 }}
          />
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              id="endContinueBtn"
              className="btn-gold"
              style={{
                padding: '13px 24px',
                borderRadius: 999,
                fontSize: 13,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
              }}
            >
              Endless Survival
            </button>
            <button
              id="endRestartBtn"
              style={{
                padding: '13px 24px',
                borderRadius: 999,
                background: 'transparent',
                border: '1px solid rgba(243,241,234,0.2)',
                color: '#f3f1ea',
                fontWeight: 700,
                fontSize: 13,
                letterSpacing: '0.1em',
                cursor: 'pointer',
                textTransform: 'uppercase',
              }}
            >
              Play Again
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * React owns the overlay mount. The legacy game runtime deliberately keeps its
 * existing DOM IDs and updates those elements directly, so this tree mounts once.
 * The Three.js scene and requestAnimationFrame loop remain in game.ts.
 */
export default function OverlayApp({ onReady }: { onReady: () => void }) {
  useEffect(() => {
    onReady();
  }, [onReady]);

  return (
    <>
      <LoginOverlay />
      <HudOverlay />
      <GameModals />
      <SettingsModal />
      <AdminModal />
    </>
  );
}
