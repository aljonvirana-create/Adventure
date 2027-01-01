import { useEffect, useRef, useState } from 'react';

export type UserRole = 'player' | 'mod' | 'admin';

interface AdminPlayerRow {
  id: string;
  name: string;
  account?: string;
  role?: UserRole;
  room: string;
  level: number;
  mount: string;
  muted: boolean;
  connectedSec: number;
}

interface AdminRoomRow {
  key: string;
  count: number;
  bossAlive: boolean;
  bossTier: number;
}

interface AdminUserRow {
  name: string;
  role: UserRole;
  online: boolean;
  createdAt: string;
}

type AdminTab = 'players' | 'rooms' | 'users';

const SESSION_KEY = 'wildbound_rbac_session';

const MOUNT_LABELS: Record<string, string> = {
  bike: 'Trail Bike',
  horse: 'Forest Horse',
  wolf: 'Dire Dog',
  dragon: 'Elder Dragon',
};

function formatDuration(sec: number): string {
  if (sec < 60) return `${sec}s online`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m < 60 ? `${m}m ${s}s online` : `${Math.floor(m / 60)}h ${m % 60}m online`;
}

function emitRoleChange(username: string, role: UserRole) {
  window.dispatchEvent(new CustomEvent('wildbound:role-changed', { detail: { username, role } }));
}

export default function AdminModal() {
  const [open, setOpen] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [role, setRole] = useState<UserRole>('player');
  const [accountName, setAccountName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [tab, setTab] = useState<AdminTab>('players');
  const [players, setPlayers] = useState<AdminPlayerRow[]>([]);
  const [rooms, setRooms] = useState<AdminRoomRow[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [wsConnected, setWsConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [offline, setOffline] = useState(false);
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastScope, setBroadcastScope] = useState('all');
  const [eventRoom, setEventRoom] = useState('global');
  const [boarTierInput, setBoarTierInput] = useState('');
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingRef = useRef<Array<(ws: WebSocket) => void>>([]);
  const sessionRef = useRef<string>('');
  const wantConnectedRef = useRef(false);
  const authenticatingRef = useRef(false);
  const authTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const userInputRef = useRef<HTMLInputElement | null>(null);

  const clearAuthTimer = () => {
    if (authTimerRef.current !== null) {
      window.clearTimeout(authTimerRef.current);
      authTimerRef.current = null;
    }
  };

  const isStaff = role === 'mod' || role === 'admin';
  const isAdmin = role === 'admin';

  const applySnapshot = (msg: { players?: unknown; rooms?: unknown; users?: unknown }) => {
    setPlayers(Array.isArray(msg.players) ? (msg.players as AdminPlayerRow[]) : []);
    setRooms(Array.isArray(msg.rooms) ? (msg.rooms as AdminRoomRow[]) : []);
    if (Array.isArray(msg.users)) setUsers(msg.users as AdminUserRow[]);
  };

  const closeSocket = () => {
    clearAuthTimer();
    wantConnectedRef.current = false;
    authenticatingRef.current = false;
    pendingRef.current = [];
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      try { ws.close(); } catch { /* ignore */ }
    }
    setWsConnected(false);
    setConnecting(false);
  };

  const ensureSocket = (onOpen?: (ws: WebSocket) => void) => {
    wantConnectedRef.current = true;
    const cur = wsRef.current;
    if (cur && cur.readyState === WebSocket.OPEN) {
      if (onOpen) onOpen(cur);
      return;
    }
    if (cur && cur.readyState === WebSocket.CONNECTING) {
      if (onOpen) pendingRef.current.push(onOpen);
      return;
    }
    setConnecting(true);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = (import.meta.env.VITE_WS_URL as string | undefined) || `${proto}//${location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    if (onOpen) pendingRef.current.push(onOpen);

    ws.addEventListener('open', () => {
      if (wsRef.current !== ws || !mountedRef.current) return;
      setWsConnected(true);
      setConnecting(false);
      setOffline(false);
      setErrorMsg('');
      const savedTok = sessionRef.current || localStorage.getItem(SESSION_KEY) || '';
      if (savedTok && pendingRef.current.length === 0) {
        ws.send(JSON.stringify({ type: 'auth_resume', sessionToken: savedTok }));
      }
      const queued = pendingRef.current;
      pendingRef.current = [];
      queued.forEach((cb) => cb(ws));
    });

    ws.addEventListener('message', (evt) => {
      if (wsRef.current !== ws || !mountedRef.current) return;
      try {
        const msg = JSON.parse(String(evt.data));
        if (msg.type === 'auth_ok') {
          clearAuthTimer();
          authenticatingRef.current = false;
          const nextRole: UserRole = (msg.role === 'admin' || msg.role === 'mod') ? msg.role : 'player';
          const nextUser = String(msg.username || '');
          const tok = String(msg.sessionToken || '');
          if (tok) {
            sessionRef.current = tok;
            try { localStorage.setItem(SESSION_KEY, tok); } catch { /* ignore */ }
          }
          setAccountName(nextUser);
          setRole(nextRole);
          setPassword('');
          emitRoleChange(nextUser, nextRole);
          if (nextRole === 'player') {
            setAuthed(false);
            setErrorMsg(`Signed in as ${nextUser} (player). Ask an admin to promote your role.`);
            setStatusMsg('');
          } else {
            setAuthed(true);
            setErrorMsg('');
            setStatusMsg('');
          }
        } else if (msg.type === 'auth_error') {
          clearAuthTimer();
          authenticatingRef.current = false;
          if (msg.expired) {
            sessionRef.current = '';
            try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
            setAuthed(false);
            setRole('player');
            emitRoleChange('', 'player');
          }
          setStatusMsg('');
          setErrorMsg(String(msg.error || 'Authentication failed.'));
        } else if (msg.type === 'auth_logged_out') {
          sessionRef.current = '';
          try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
          setAuthed(false);
          setAccountName('');
          setRole('player');
          setPlayers([]);
          setRooms([]);
          setUsers([]);
          emitRoleChange('', 'player');
        } else if (msg.type === 'role_changed') {
          const nextRole: UserRole = (msg.role === 'admin' || msg.role === 'mod') ? msg.role : 'player';
          setRole(nextRole);
          emitRoleChange(String(msg.username || accountName), nextRole);
          if (nextRole === 'player') {
            setAuthed(false);
            setErrorMsg('Your account role was changed to player.');
          } else {
            setStatusMsg(`Role updated to ${nextRole}.`);
          }
        } else if (msg.type === 'admin_auth_ok') {
          authenticatingRef.current = false;
          setAuthed(true);
          setErrorMsg('');
          applySnapshot(msg);
        } else if (msg.type === 'admin_status') {
          applySnapshot(msg);
        } else if (msg.type === 'admin_ack') {
          setErrorMsg('');
          setStatusMsg(String(msg.message || 'Done.'));
        } else if (msg.type === 'admin_error') {
          authenticatingRef.current = false;
          setStatusMsg('');
          setErrorMsg(String(msg.error || 'Request rejected.'));
        }
      } catch {
        // ignore malformed packets
      }
    });

    ws.addEventListener('close', () => {
      if (wsRef.current !== ws || !mountedRef.current) return;
      clearAuthTimer();
      authenticatingRef.current = false;
      wsRef.current = null;
      setWsConnected(false);
      setConnecting(false);
      if (wantConnectedRef.current) {
        setOffline(true);
        const isLocal = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
        setErrorMsg(
          isLocal
            ? 'Server disconnected. Make sure python server.py is running, then retry.'
            : 'Connection lost. Tap Retry to reconnect.',
        );
        setStatusMsg('');
      }
    });

    ws.addEventListener('error', () => {
      if (wsRef.current !== ws || !mountedRef.current) return;
      clearAuthTimer();
      authenticatingRef.current = false;
      setConnecting(false);
      setOffline(true);
      setStatusMsg('');
      const isLocal = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
      setErrorMsg(
        isLocal
          ? 'Cannot reach server (/ws). Start python server.py and retry.'
          : 'Unable to reach the live game server. Tap Retry.',
      );
    });
  };

  const sendAdmin = (payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setOffline(true);
      setErrorMsg('Offline — reconnect to send commands.');
      return;
    }
    ws.send(JSON.stringify(payload));
  };

  useEffect(() => {
    mountedRef.current = true;
    const savedTok = localStorage.getItem(SESSION_KEY) || '';
    if (savedTok) {
      sessionRef.current = savedTok;
      ensureSocket();
    }
    const checkHash = () => {
      if (window.location.hash === '#admin') {
        setOpen(true);
        ensureSocket();
      }
    };
    const handleOpenEvent = () => {
      setOpen(true);
      ensureSocket();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setOpen((prev) => {
          const next = !prev;
          if (next) ensureSocket();
          return next;
        });
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    checkHash();
    window.addEventListener('hashchange', checkHash);
    window.addEventListener('wildbound:admin-open', handleOpenEvent);
    window.addEventListener('keydown', handleKey);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('hashchange', checkHash);
      window.removeEventListener('wildbound:admin-open', handleOpenEvent);
      window.removeEventListener('keydown', handleKey);
      closeSocket();
    };
  }, []);

  useEffect(() => {
    if (open && !authed) {
      const id = window.setTimeout(() => userInputRef.current?.focus(), 40);
      return () => window.clearTimeout(id);
    }
  }, [open, authed]);

  useEffect(() => {
    if (!open || !authed) return;
    const id = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'admin_status' }));
      }
    }, 10000);
    return () => window.clearInterval(id);
  }, [open, authed]);

  const handleClose = () => {
    setOpen(false);
    if (window.location.hash === '#admin') {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  };

  const handleAuthSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (authenticatingRef.current) return;
    clearAuthTimer();
    setErrorMsg('');
    setStatusMsg('Signing in…');
    authenticatingRef.current = true;
    authTimerRef.current = window.setTimeout(() => {
      if (!mountedRef.current) return;
      authenticatingRef.current = false;
      setStatusMsg('');
      setErrorMsg('Server took too long to respond. Tap Sign In again.');
    }, 8000);
    const payload = {
      type: 'auth_login',
      username: username.trim(),
      password,
    };
    ensureSocket((ws) => {
      ws.send(JSON.stringify(payload));
    });
  };

  const handleSignOut = () => {
    const tok = sessionRef.current || localStorage.getItem(SESSION_KEY) || '';
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'auth_logout', sessionToken: tok }));
    }
    sessionRef.current = '';
    try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
    setAuthed(false);
    setAccountName('');
    setRole('player');
    setPlayers([]);
    setRooms([]);
    setUsers([]);
    setStatusMsg('');
    setErrorMsg('');
    setConfirmKickId(null);
    emitRoleChange('', 'player');
  };

  const handleRetry = () => {
    setOffline(false);
    setErrorMsg('');
    ensureSocket();
  };

  const handleBroadcast = (e: React.FormEvent) => {
    e.preventDefault();
    const text = broadcastText.trim();
    if (!text) return;
    sendAdmin({ type: 'admin_broadcast', scope: broadcastScope, text });
    setBroadcastText('');
  };

  const aliveBoarCount = rooms.filter((r) => r.bossAlive).length;

  return (
    <div
      id="adminModal"
      className={open ? '' : 'hidden'}
      role="dialog"
      aria-modal="true"
      aria-labelledby="adminModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="modal-card glass admin-card">
        <div className="admin-header">
          <div className="admin-header-title">
            <h2 id="adminModalTitle" className="admin-title">Server Admin</h2>
            {authed && (
              <span className={`admin-live-pill${wsConnected ? ' live' : ''}`}>
                <span className={`admin-conn-dot${wsConnected ? ' online' : ''}`} />
                {wsConnected ? role.toUpperCase() : connecting ? 'CONNECTING' : 'OFFLINE'}
              </span>
            )}
          </div>
          <div className="admin-header-actions">
            {authed && (
              <>
                <button
                  type="button"
                  id="adminRefreshBtn"
                  className="icon-btn admin-hdr-icon"
                  aria-label="Refresh"
                  title="Refresh"
                  onClick={() => sendAdmin({ type: 'admin_status' })}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                    <path d="M21 3v6h-6" />
                  </svg>
                </button>
                <button
                  type="button"
                  id="adminLogoutBtn"
                  className="icon-btn admin-hdr-icon"
                  aria-label="Sign out"
                  title="Sign out"
                  onClick={handleSignOut}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <path d="M16 17l5-5-5-5" />
                    <path d="M21 12H9" />
                  </svg>
                </button>
              </>
            )}
            <button
              type="button"
              id="closeAdminBtn"
              className="icon-btn admin-close-btn"
              aria-label="Close admin panel"
              onClick={handleClose}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {!authed ? (
          <form onSubmit={handleAuthSubmit} className="admin-auth-form">
            <label htmlFor="adminUserInput" className="admin-label">Username</label>
            <input
              ref={userInputRef}
              id="adminUserInput"
              type="text"
              className="name-input admin-input"
              placeholder="Username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              maxLength={16}
              required
            />

            <label htmlFor="adminPassInput" className="admin-label">Password</label>
            <input
              id="adminPassInput"
              type="password"
              className="name-input admin-input"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />

            <button type="submit" id="adminAuthBtn" className="btn-gold admin-primary-btn">
              Sign In
            </button>

            <div aria-live="polite" className={`admin-msg${errorMsg ? ' error' : statusMsg ? ' ok' : ''}`}>
              {errorMsg || statusMsg}
            </div>
          </form>
        ) : (
          <div className="admin-body">
            {offline && (
              <div className="admin-offline-bar" role="status">
                <span>Connection lost.</span>
                <button type="button" id="adminRetryBtn" className="save-ghost-btn admin-small-btn" onClick={handleRetry}>
                  Retry
                </button>
              </div>
            )}

            <div className="admin-stats-line">
              <span><strong>{players.length}</strong> online</span>
              <span className="admin-sep">·</span>
              <span><strong>{rooms.length}</strong> {rooms.length === 1 ? 'room' : 'rooms'}</span>
              <span className="admin-sep">·</span>
              <span><strong>{aliveBoarCount}</strong> boar alive</span>
            </div>

            <div className="admin-segmented admin-segmented-full" role="tablist" aria-label="Admin sections">
              <button
                type="button"
                id="adminTabPlayers"
                role="tab"
                aria-selected={tab === 'players'}
                className={`admin-seg-btn${tab === 'players' ? ' active' : ''}`}
                onClick={() => setTab('players')}
              >
                Players
              </button>
              <button
                type="button"
                id="adminTabRooms"
                role="tab"
                aria-selected={tab === 'rooms'}
                className={`admin-seg-btn${tab === 'rooms' ? ' active' : ''}`}
                onClick={() => setTab('rooms')}
              >
                Rooms &amp; Events
              </button>
              <button
                type="button"
                id="adminTabUsers"
                role="tab"
                aria-selected={tab === 'users'}
                className={`admin-seg-btn${tab === 'users' ? ' active' : ''}`}
                onClick={() => setTab('users')}
              >
                Roles
              </button>
            </div>

            {(errorMsg || statusMsg) && (
              <div aria-live="polite" className={`admin-msg${errorMsg ? ' error' : ' ok'}`}>
                {errorMsg || statusMsg}
              </div>
            )}

            {tab === 'players' ? (
              <div className="admin-list" id="adminPlayersList">
                {players.length === 0 ? (
                  <div className="admin-empty">No players online</div>
                ) : (
                  players.map((p) => {
                    const mountLabel = p.mount ? (MOUNT_LABELS[p.mount] || p.mount) : 'On foot';
                    const confirming = confirmKickId === p.id;
                    return (
                      <div key={p.id} className="admin-row">
                        <div className="admin-row-info">
                          <div className="admin-row-title">
                            <span>{p.name}</span>
                            <span className="admin-dim">Lv {p.level}</span>
                            {p.role && p.role !== 'player' && (
                              <span className={`admin-role-badge ${p.role}`}>{p.role}</span>
                            )}
                            {p.muted && <span className="admin-badge-muted">Muted</span>}
                          </div>
                          <div className="admin-row-meta">
                            {p.room} · {mountLabel} · {formatDuration(p.connectedSec)}
                          </div>
                        </div>
                        <div className="admin-row-actions">
                          <button
                            type="button"
                            className="admin-ghost-btn"
                            onClick={() => sendAdmin({ type: 'admin_mute', targetId: p.id, muted: !p.muted })}
                          >
                            {p.muted ? 'Unmute' : 'Mute'}
                          </button>
                          {confirming ? (
                            <>
                              <button
                                type="button"
                                className="admin-ghost-btn admin-danger-btn"
                                onClick={() => {
                                  sendAdmin({ type: 'admin_kick', targetId: p.id, reason: 'Removed by server staff' });
                                  setConfirmKickId(null);
                                }}
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                className="admin-ghost-btn"
                                onClick={() => setConfirmKickId(null)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="admin-ghost-btn admin-danger-btn"
                              onClick={() => setConfirmKickId(p.id)}
                            >
                              Kick
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : tab === 'rooms' ? (
              <div className="admin-events">
                <form onSubmit={handleBroadcast} className="admin-section">
                  <div className="admin-label">Broadcast Announcement</div>
                  <div className="admin-field-row">
                    <select
                      id="adminBroadcastScope"
                      className="name-input admin-select"
                      value={broadcastScope}
                      onChange={(e) => setBroadcastScope(e.target.value)}
                    >
                      <option value="all">All rooms</option>
                      {rooms.map((r) => (
                        <option key={r.key} value={r.key}>{r.key} ({r.count})</option>
                      ))}
                    </select>
                    <input
                      id="adminBroadcastInput"
                      className="name-input admin-input"
                      maxLength={160}
                      placeholder="Message shown as amber banner…"
                      value={broadcastText}
                      onChange={(e) => setBroadcastText(e.target.value)}
                    />
                  </div>
                  <button type="submit" id="adminBroadcastBtn" className="btn-gold admin-primary-btn">
                    Send Broadcast
                  </button>
                </form>

                <div className="admin-section">
                  <div className="admin-label">
                    Live Room Events {!isAdmin && <span className="admin-dim">· Admin only</span>}
                  </div>
                  <div className="admin-field-row">
                    <select
                      id="adminEventRoom"
                      className="name-input admin-select"
                      value={eventRoom}
                      onChange={(e) => setEventRoom(e.target.value)}
                      disabled={!isAdmin}
                    >
                      <option value="global">global</option>
                      <option value="all">All rooms</option>
                      {rooms.filter((r) => r.key !== 'global').map((r) => (
                        <option key={r.key} value={r.key}>{r.key} ({r.count})</option>
                      ))}
                    </select>
                    <input
                      id="adminBoarTier"
                      type="number"
                      min={0}
                      max={999}
                      className="name-input admin-input"
                      placeholder="Boar tier (optional)"
                      value={boarTierInput}
                      onChange={(e) => setBoarTierInput(e.target.value)}
                      disabled={!isAdmin}
                    />
                  </div>
                  <div className="admin-row-actions">
                    <button
                      type="button"
                      id="adminRespawnBoarBtn"
                      className="save-ghost-btn admin-action-btn"
                      disabled={!isAdmin}
                      onClick={() => sendAdmin({
                        type: 'admin_event',
                        event: 'respawn_boar',
                        room: eventRoom,
                        tier: boarTierInput.trim() === '' ? undefined : Number(boarTierInput),
                      })}
                    >
                      Respawn Alpha Boar
                    </button>
                    <button
                      type="button"
                      id="adminBloodMoonBtn"
                      className="save-ghost-btn admin-action-btn admin-danger-btn"
                      disabled={!isAdmin}
                      onClick={() => sendAdmin({ type: 'admin_event', event: 'blood_moon', room: eventRoom })}
                    >
                      Trigger Blood Moon
                    </button>
                  </div>
                </div>

                <div className="admin-section">
                  <div className="admin-label">Active Rooms</div>
                  {rooms.length === 0 ? (
                    <div className="admin-empty">No active rooms</div>
                  ) : (
                    <div className="admin-list">
                      {rooms.map((r) => (
                        <div key={r.key} className="admin-row">
                          <div className="admin-row-info">
                            <div className="admin-row-title">{r.key}</div>
                            <div className="admin-row-meta">
                              {r.count} online · Boar {r.bossAlive ? `alive (Tier ${r.bossTier})` : 'respawning'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="admin-list" id="adminUsersList">
                {!isStaff ? (
                  <div className="admin-empty">Insufficient role.</div>
                ) : users.length === 0 ? (
                  <div className="admin-empty">No registered server accounts yet</div>
                ) : (
                  users.map((u) => (
                    <div key={u.name} className="admin-row">
                      <div className="admin-row-info">
                        <div className="admin-row-title">
                          <span className={`admin-conn-dot${u.online ? ' online' : ''}`} />
                          <span>{u.name}</span>
                          {u.name.toLowerCase() === accountName.toLowerCase() && (
                            <span className="admin-dim">(you)</span>
                          )}
                        </div>
                        <div className="admin-row-meta">
                          {u.online ? 'Online' : 'Offline'} · Role: {u.role}
                        </div>
                      </div>
                      <div className="admin-row-actions">
                        <select
                          className="name-input admin-role-select"
                          aria-label={`Role for ${u.name}`}
                          value={u.role}
                          disabled={!isAdmin}
                          onChange={(e) => sendAdmin({
                            type: 'admin_set_role',
                            username: u.name,
                            role: e.target.value,
                          })}
                        >
                          <option value="player">player</option>
                          <option value="mod">mod</option>
                          <option value="admin">admin</option>
                        </select>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
