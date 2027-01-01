"""WILDBOUND 3D — static file server + real-time WebSocket multiplayer + cloud saves (stdlib only).

Run locally:
    python server.py            # http://127.0.0.1:8000/index.html  +  ws://127.0.0.1:8000/ws

Production env vars:
    HOST                        — bind address (defaults to 0.0.0.0 in containers, 127.0.0.1 locally)
    PORT                        — HTTP/WS port (default 8000)
    WILDBOUND_MAX_CONN_PER_IP   — max concurrent WebSocket connections per IP (default 20)
    WILDBOUND_DEBUG             — set to WS to print debug logs

Rooms:
    global               — everyone on this server shares one world
    private:<room code>  — only players using the same room code share a world

Syncs player positions/rotation/level/stance/mount, chat, shared Alpha Boar HP/respawn,
RBAC accounts (data/users.json), and per-account cloud saves (data/saves/<user>.json).
When the server is unreachable, the client falls back seamlessly to localStorage offline mode.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import signal
import socket
import struct
import threading
import time
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB_ROOT = os.path.join(ROOT, 'dist') if os.path.isfile(os.path.join(ROOT, 'dist', 'index.html')) else ROOT
DATA_DIR = os.path.join(ROOT, 'data')
BACKUPS_DIR = os.path.join(DATA_DIR, 'backups')
USERS_FILE = os.path.join(DATA_DIR, 'users.json')
SESSIONS_FILE = os.path.join(DATA_DIR, 'sessions.json')
SAVES_DIR = os.path.join(DATA_DIR, 'saves')
SESSION_TTL_DAYS = max(1, int(os.environ.get('WILDBOUND_SESSION_TTL_DAYS', '30')))
SESSION_MAX_AGE_SEC = SESSION_TTL_DAYS * 24 * 3600
BACKUP_KEEP = max(1, min(30, int(os.environ.get('WILDBOUND_BACKUP_KEEP', '5'))))
ENABLE_HSTS = os.environ.get('WILDBOUND_ENABLE_HSTS', '0') == '1'
ALLOWED_ORIGINS = frozenset(
    o.strip().rstrip('/').lower()
    for o in os.environ.get('WILDBOUND_ALLOWED_ORIGINS', '').split(',')
    if o.strip()
)
CSP_HEADER = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; img-src 'self' data:"
BOSS_HIT_COOLDOWN = 0.18
BOSS_MAX_HIT_DMG = 350
BOSS_MAX_HIT_DIST = 14.0

PORT = int(os.environ.get('PORT', '8000'))
_in_container = (
    'PORT' in os.environ
    or os.environ.get('WILDBOUND_CONTAINER') == '1'
    or os.path.isfile('/.dockerenv')
)
HOST = os.environ.get('HOST') or ('0.0.0.0' if _in_container else '127.0.0.1')
MAX_CONN_PER_IP = max(1, int(os.environ.get('WILDBOUND_MAX_CONN_PER_IP', '20')))
MAX_SAVE_BYTES = 256 * 1024       # 256 KB max cloud save payload
MAX_WS_FRAME_BYTES = 320 * 1024   # 320 KB hard WS frame/message cap (fits 256 KB save JSON)
SAVE_MIN_INTERVAL = 3.0           # min seconds between non-forced cloud save writes per account
SAVE_FORCE_FLOOR = 0.5            # hard floor even for forced exit writes
START_TIME = time.time()

USERNAME_RE = re.compile(r'^[A-Za-z0-9_]{3,16}$')
SAFE_USER_KEY_RE = re.compile(r'^[a-z0-9_]{3,16}$')
SAFE_SLOT_RE = re.compile(r'^[a-z0-9_-]{1,40}$')
VALID_ROLES = ('player', 'mod', 'admin')
ROLE_LEVEL = {'player': 0, 'mod': 1, 'admin': 2}
VALID_BUILD_IDS = frozenset({'floor', 'wall_wood', 'wall_stone', 'roof', 'fence', 'door', 'torch', 'worktable', 'chest'})
MAX_ROOM_BUILDS = 800
MAX_BUILD_COORD = 2000
BUILD_MIN_INTERVAL = 0.08  # <= ~12 builds/sec per client

users_lock = threading.RLock()
users_db = {}
_users_mtime = 0.0
sessions_lock = threading.Lock()
sessions = {}  # session_token -> lowercase username

saves_lock = threading.RLock()
_save_last_write = {}  # lowercase username -> monotonic timestamp

ip_counts_lock = threading.Lock()
ip_counts = {}  # client_ip -> active WS count

# Auth brute-force sliding-window rate limiter & temporary exponential backoff
AUTH_WINDOW_SEC = 60.0
AUTH_MAX_FAILS = 5
AUTH_BASE_LOCK_SEC = 10.0
AUTH_MAX_LOCK_SEC = 300.0
_auth_guard_lock = threading.Lock()
_auth_fails = {}     # key ('ip:...' | 'user:...') -> [monotonic fail timestamps]
_auth_lockouts = {}  # key -> (unlock_monotonic, strike_count)
_last_auth_cleanup = 0.0
_last_backup_at = 0.0


def audit_log(event, detail=''):
    ts = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    safe_detail = str(detail or '').replace('\n', ' ').replace('\r', ' ')[:180]
    print(f'[AUDIT {ts}] {event}: {safe_detail}' if safe_detail else f'[AUDIT {ts}] {event}', flush=True)


def _cleanup_auth_maps(now):
    global _last_auth_cleanup
    if now - _last_auth_cleanup < 60.0:
        return
    _last_auth_cleanup = now
    cutoff = now - AUTH_WINDOW_SEC * 2
    for k in [k for k, v in _auth_fails.items() if not v or v[-1] < cutoff]:
        _auth_fails.pop(k, None)
    for k in [k for k, (until, _) in _auth_lockouts.items() if now > until + AUTH_MAX_LOCK_SEC]:
        _auth_lockouts.pop(k, None)


def _check_auth_lockout(ip, username=''):
    now = time.monotonic()
    keys = [f'ip:{ip}'] + ([f'user:{username.lower()}'] if username else [])
    with _auth_guard_lock:
        _cleanup_auth_maps(now)
        for k in keys:
            rec = _auth_lockouts.get(k)
            if rec and now < rec[0]:
                return max(1, int(rec[0] - now))
    return 0


def _record_auth_fail(ip, username=''):
    now = time.monotonic()
    keys = [f'ip:{ip}'] + ([f'user:{username.lower()}'] if username else [])
    locked_for = 0
    with _auth_guard_lock:
        _cleanup_auth_maps(now)
        for k in keys:
            hist = [t for t in _auth_fails.get(k, []) if now - t < AUTH_WINDOW_SEC]
            hist.append(now)
            _auth_fails[k] = hist
            if len(hist) >= AUTH_MAX_FAILS:
                prev_strikes = _auth_lockouts.get(k, (0.0, 0))[1]
                strikes = min(prev_strikes + 1, 6)
                dur = min(AUTH_MAX_LOCK_SEC, AUTH_BASE_LOCK_SEC * (2 ** (strikes - 1)))
                _auth_lockouts[k] = (now + dur, strikes)
                _auth_fails[k] = []
                locked_for = max(locked_for, int(dur))
    if locked_for:
        audit_log('auth_lockout', f'ip={ip} user={username.lower()[:16] or "-"} lock_sec={locked_for}')
    return locked_for


def _clear_auth_fail(ip, username=''):
    with _auth_guard_lock:
        _auth_fails.pop(f'ip:{ip}', None)
        _auth_lockouts.pop(f'ip:{ip}', None)
        if username:
            _auth_fails.pop(f'user:{username.lower()}', None)
            _auth_lockouts.pop(f'user:{username.lower()}', None)


def _is_origin_allowed(origin, host_header):
    """CSWSH guard: enforce WILDBOUND_ALLOWED_ORIGINS if configured, else safe local defaults."""
    if not origin:
        return True
    norm = str(origin).strip().rstrip('/').lower()
    if ALLOWED_ORIGINS:
        return norm in ALLOWED_ORIGINS
    try:
        parsed = urlparse(norm)
        if parsed.scheme not in ('http', 'https') or not parsed.netloc:
            return False
        o_host = (parsed.hostname or '').lower()
        h_host = str(host_header or '').split(':')[0].strip().lower()
        if h_host and o_host == h_host:
            return True
        if o_host in ('127.0.0.1', 'localhost', '::1'):
            return True
        return False
    except ValueError:
        return False


def rotate_backup(src_path, label=None, keep=BACKUP_KEEP):
    """Atomic rotating snapshot copy of a data file into data/backups/ (best-effort)."""
    if not src_path or not os.path.isfile(src_path):
        return False
    try:
        os.makedirs(BACKUPS_DIR, exist_ok=True)
        tag = label or os.path.basename(src_path)
        stamp = time.strftime('%Y%m%d-%H%M%S', time.gmtime()) + f'-{int((time.time() % 1) * 1000):03d}'
        dst = os.path.join(BACKUPS_DIR, f'{tag}.{stamp}.bak')
        tmp = dst + '.tmp'
        shutil.copy2(src_path, tmp)
        os.replace(tmp, dst)
        prefix = f'{tag}.'
        snaps = sorted(
            f for f in os.listdir(BACKUPS_DIR)
            if f.startswith(prefix) and f.endswith('.bak')
        )
        while len(snaps) > keep:
            old = snaps.pop(0)
            try:
                os.remove(os.path.join(BACKUPS_DIR, old))
            except OSError:
                pass
        return True
    except OSError:
        return False


def maybe_rotate_backups():
    global _last_backup_at
    now = time.monotonic()
    if now - _last_backup_at < 300.0:
        return
    _last_backup_at = now
    threading.Thread(target=rotate_backup, args=(USERS_FILE, 'users.json'), daemon=True).start()


def _hash_password(password, salt_hex):
    return hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), bytes.fromhex(salt_hex), 120000).hex()


def load_users(quiet=False):
    global users_db, _users_mtime
    with users_lock:
        try:
            _users_mtime = os.path.getmtime(USERS_FILE)
            with open(USERS_FILE, 'r', encoding='utf-8') as f:
                raw = json.load(f)
            users_db = raw if isinstance(raw, dict) else {}
        except FileNotFoundError:
            _users_mtime = 0.0
            users_db = {}
        except (ValueError, OSError):
            pass
    if not quiet:
        if users_db:
            print(f'[RBAC] Loaded {len(users_db)} server account(s) from data/users.json.')
        else:
            print('[RBAC] No accounts yet — the first registered account automatically becomes admin.')


def maybe_reload_users():
    try:
        mtime = os.path.getmtime(USERS_FILE) if os.path.isfile(USERS_FILE) else 0.0
    except OSError:
        return
    if mtime != _users_mtime:
        load_users(quiet=True)


def save_users():
    global _users_mtime
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = USERS_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(users_db, f, indent=2)
    os.replace(tmp, USERS_FILE)
    try:
        _users_mtime = os.path.getmtime(USERS_FILE)
    except OSError:
        pass


def get_user_role(username):
    key = str(username or '').lower()
    with users_lock:
        u = users_db.get(key)
        return u.get('role', 'player') if u else 'player'


def _load_sessions():
    global sessions
    now = time.time()
    try:
        with open(SESSIONS_FILE, 'r', encoding='utf-8') as f:
            raw = json.load(f)
        if isinstance(raw, dict):
            cleaned = {}
            for tok, entry in raw.items():
                if isinstance(entry, str):
                    cleaned[str(tok)] = {'user': entry.lower(), 'ts': now}
                elif isinstance(entry, dict) and entry.get('user'):
                    ts = float(entry.get('ts') or now)
                    if now - ts < SESSION_MAX_AGE_SEC:
                        cleaned[str(tok)] = {'user': str(entry['user']).lower(), 'ts': ts}
            with sessions_lock:
                sessions = cleaned
    except (FileNotFoundError, ValueError, OSError):
        pass


def _save_sessions():
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = SESSIONS_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(sessions, f, separators=(',', ':'))
    os.replace(tmp, SESSIONS_FILE)


def create_session(username):
    tok = secrets.token_urlsafe(32)
    with sessions_lock:
        sessions[tok] = {'user': username.lower(), 'ts': time.time()}
        try:
            _save_sessions()
        except OSError:
            pass
    return tok


def lookup_session(tok):
    if not tok:
        return None
    with sessions_lock:
        entry = sessions.get(str(tok))
        if not entry:
            return None
        if isinstance(entry, dict):
            key = entry.get('user')
            ts = float(entry.get('ts') or 0)
            if ts > 0 and (time.time() - ts) > SESSION_MAX_AGE_SEC:
                sessions.pop(str(tok), None)
                try:
                    _save_sessions()
                except OSError:
                    pass
                return None
        else:
            key = entry
    if not key:
        return None
    with users_lock:
        u = users_db.get(key)
        return dict(u) if u else None


def revoke_session(tok):
    if not tok:
        return
    with sessions_lock:
        removed = sessions.pop(str(tok), None)
        if removed is not None:
            try:
                _save_sessions()
            except OSError:
                pass


def apply_role_to_client(c, username, role, session_token=None):
    c.account = username
    c.role = role if role in VALID_ROLES else 'player'
    c.is_admin = ROLE_LEVEL.get(c.role, 0) >= ROLE_LEVEL['mod']
    if session_token is not None:
        c.session_token = session_token


def _safe_user_key(username):
    """Strict whitelist key for per-account save files (blocks traversal)."""
    raw = str(username or '').strip().lower()
    if not SAFE_USER_KEY_RE.match(raw):
        return None
    return raw


def _safe_slot_key(slot):
    raw = str(slot or 'global').strip().lower()
    if not SAFE_SLOT_RE.match(raw):
        return None
    return raw


def _save_path_for(username):
    key = _safe_user_key(username)
    if not key:
        return None
    base = os.path.realpath(SAVES_DIR)
    target = os.path.realpath(os.path.join(SAVES_DIR, f'{key}.json'))
    if not target.startswith(base + os.sep):
        return None
    return target


def _read_account_save_doc(path):
    try:
        with open(path, 'r', encoding='utf-8') as f:
            raw = json.load(f)
        if not isinstance(raw, dict):
            return {'slots': {}}
        slots = raw.get('slots')
        if not isinstance(slots, dict):
            # Migrate single-save shape cleanly if encountered
            if 'player' in raw:
                return {'slots': {'global': {'data': raw, 'updatedAt': str(raw.get('savedAt') or ''), 'updatedMs': 0}}}
            return {'slots': {}}
        return {'slots': slots}
    except FileNotFoundError:
        return {'slots': {}}
    except (ValueError, OSError):
        return {'slots': {}}


def _write_account_save_doc(path, doc):
    os.makedirs(SAVES_DIR, exist_ok=True)
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(doc, f, separators=(',', ':'))
    os.replace(tmp, path)


def _require_save_user(c, msg):
    tok = c.session_token or (msg.get('sessionToken') if isinstance(msg, dict) else None)
    u = lookup_session(tok)
    if not u:
        return None
    # Extra defense: reject any session whose username fails the save-key whitelist
    if not _safe_user_key(u.get('name')):
        return None
    if not c.session_token and tok:
        apply_role_to_client(c, u['name'], u.get('role', 'player'), str(tok))
    return u


def _utc_now_iso():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


load_users()
_load_sessions()


class Client:
    def __init__(self, conn, addr):
        self.conn = conn
        self.addr = addr
        self.ip = addr[0] if isinstance(addr, tuple) and addr else 'unknown'
        self.id = uuid.uuid4().hex[:10]
        self.room = None
        self.name = ''
        self.hero = 'ranger'
        self.account = ''
        self.role = 'player'
        self.session_token = None
        self.state = {}
        self.alive = True
        self.is_admin = False
        self.muted = False
        self.connected_at = time.time()
        self.last_build_at = 0.0
        self.last_boss_hit_at = 0.0
        self.send_lock = threading.Lock()

    def send(self, obj):
        payload = json.dumps(obj, separators=(',', ':')).encode('utf-8')
        try:
            with self.send_lock:
                self._frame(payload, 0x1)
        except OSError:
            self.alive = False

    def send_close(self, code=1000, reason=''):
        payload = struct.pack('!H', code) + reason.encode('utf-8')[:120]
        try:
            with self.send_lock:
                self._frame(payload, 0x8)
        except OSError:
            pass

    def _frame(self, payload, opcode):
        header = bytearray([0x80 | opcode])
        n = len(payload)
        if n < 126:
            header.append(n)
        elif n < 65536:
            header.append(126)
            header += struct.pack('!H', n)
        else:
            header.append(127)
            header += struct.pack('!Q', n)
        self.conn.sendall(bytes(header) + payload)

    def recv_exact(self, n):
        data = bytearray()
        while len(data) < n:
            try:
                chunk = self.conn.recv(n - len(data))
            except (ConnectionResetError, BrokenPipeError, TimeoutError, OSError):
                return None
            if not chunk:
                return None
            data.extend(chunk)
        return bytes(data)

    def recv_frame(self):
        head = self.recv_exact(2)
        if not head:
            return None, None
        opcode = head[0] & 0x0F
        masked = (head[1] & 0x80) != 0
        n = head[1] & 0x7F
        if n == 126:
            ext = self.recv_exact(2)
            if not ext:
                return None, None
            n = struct.unpack('!H', ext)[0]
        elif n == 127:
            ext = self.recv_exact(8)
            if not ext:
                return None, None
            n = struct.unpack('!Q', ext)[0]
        if n > MAX_WS_FRAME_BYTES:
            self.send_close(1009, 'Message too big')
            return None, None
        mask = self.recv_exact(4) if masked else None
        if masked and mask is None:
            return None, None
        payload = self.recv_exact(n) if n else b''
        if payload is None:
            return None, None
        if masked and mask:
            payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        return opcode, payload


class Room:
    def __init__(self, key):
        self.key = key
        self.clients = set()
        self.lock = threading.RLock()
        self.boss = {'x': 17, 'z': -14, 'hp': 280, 'maxHp': 280, 'alive': True, 'tier': 0, 'respawnTimer': 0}
        self.boss_hitters = set()  # client ids who dealt valid damage this spawn
        self.builds = {}  # "gx,gz,layer" -> {id, gx, gz, rot, layer?, open?, owner?}


rooms = {}
rooms_lock = threading.Lock()
all_clients = set()
all_clients_lock = threading.Lock()
_last_admin_push = 0.0
_shutdown_event = threading.Event()


def get_room(key):
    with rooms_lock:
        if key not in rooms:
            rooms[key] = Room(key)
        return rooms[key]


def broadcast(room, obj, exclude=None):
    dead = []
    with room.lock:
        clients = list(room.clients)
    for c in clients:
        if c is exclude:
            continue
        if not c.alive:
            dead.append(c)
            continue
        c.send(obj)
    for c in dead:
        leave_room(c)


def player_list(room):
    with room.lock:
        clients = list(room.clients)
    return [{'id': c.id, 'name': c.name, 'hero': c.hero, 'level': c.state.get('level', 1),
             'x': c.state.get('x', 0), 'z': c.state.get('z', 3.4), 'rotY': c.state.get('rotY', 0),
             'mount': c.state.get('mount', '')}
            for c in clients if c.alive and c.room]


def health_snapshot():
    with rooms_lock:
        room_objs = list(rooms.values())
    total_players = 0
    for r in room_objs:
        with r.lock:
            total_players += sum(1 for cl in r.clients if cl.alive and cl.room)
    return {
        'status': 'ok',
        'rooms': len(room_objs),
        'players': total_players,
        'uptimeSec': max(0, int(time.time() - START_TIME)),
    }


def admin_snapshot():
    now = time.time()
    with rooms_lock:
        room_objs = list(rooms.values())
    room_summaries = []
    players = []
    for room in room_objs:
        with room.lock:
            clients = [cl for cl in room.clients if cl.alive and cl.room]
            boss = dict(room.boss)
        room_summaries.append({
            'key': room.key,
            'count': len(clients),
            'bossAlive': bool(boss.get('alive')),
            'bossTier': int(boss.get('tier', 0)),
        })
        for cl in clients:
            players.append({
                'id': cl.id,
                'name': cl.name,
                'account': cl.account,
                'role': cl.role,
                'room': room.key,
                'level': int(cl.state.get('level', 1)),
                'mount': str(cl.state.get('mount', '') or ''),
                'muted': bool(cl.muted),
                'connectedSec': max(0, int(now - cl.connected_at)),
            })
    online_accounts = {p['account'].lower() for p in players if p.get('account')}
    with users_lock:
        users = sorted(
            [{
                'name': u.get('name', k),
                'role': u.get('role', 'player'),
                'online': k in online_accounts,
                'createdAt': u.get('createdAt', ''),
            } for k, u in users_db.items()],
            key=lambda u: (-ROLE_LEVEL.get(u['role'], 0), u['name'].lower())
        )
    return {'rooms': room_summaries, 'players': players, 'users': users}


def push_admin_snapshot():
    snap = admin_snapshot()
    with all_clients_lock:
        targets = [c for c in all_clients if c.is_admin and c.alive]
    for c in targets:
        c.send({'type': 'admin_status', **snap})


def maybe_push_admin_snapshot(min_interval=1.0):
    global _last_admin_push
    now = time.monotonic()
    if now - _last_admin_push < min_interval:
        return
    _last_admin_push = now
    push_admin_snapshot()


def find_client_by_id(target_id):
    with rooms_lock:
        room_objs = list(rooms.values())
    for room in room_objs:
        with room.lock:
            for cl in room.clients:
                if cl.id == target_id and cl.alive:
                    return cl
    return None


def leave_room(c):
    was_room = c.room
    room = rooms.get(c.room) if c.room else None
    if room:
        with room.lock:
            room.clients.discard(c)
        broadcast(room, {'type': 'leave', 'id': c.id})
        if not room.clients:
            with rooms_lock:
                if room.key in rooms and not rooms[room.key].clients:
                    del rooms[room.key]
    c.room = None
    c.alive = False
    try:
        c.conn.close()
    except OSError:
        pass
    if was_room:
        push_admin_snapshot()


def handle_ws(c):
    with all_clients_lock:
        all_clients.add(c)
    try:
        while c.alive and not _shutdown_event.is_set():
            opcode, payload = c.recv_frame()
            if opcode is None:
                break
            if opcode == 0x8:  # close
                break
            if opcode == 0x9:  # ping -> pong
                try:
                    with c.send_lock:
                        c._frame(payload, 0xA)
                except OSError:
                    break
                continue
            if opcode != 0x1:
                continue
            try:
                msg = json.loads(payload.decode('utf-8'))
            except (ValueError, UnicodeDecodeError):
                continue
            if not isinstance(msg, dict):
                continue
            t = msg.get('type')

            if t == 'join':
                if c.room:
                    continue
                key = msg.get('server', 'global')
                if key != 'global' and str(key).startswith('private:'):
                    code = str(key)[8:].lower().strip().replace(' ', '-')[:20]
                    key = 'private:' + (code or 'wildbound-1')
                else:
                    key = 'global'
                # Optional session token attach on join so cloud saves & RBAC share one socket
                join_tok = msg.get('sessionToken')
                if join_tok:
                    u = lookup_session(join_tok)
                    if u:
                        apply_role_to_client(c, u['name'], u.get('role', 'player'), str(join_tok))
                room = get_room(key)
                c.room = key
                c.name = str(msg.get('name') or 'Survivor')[:16]
                c.hero = 'scout' if msg.get('hero') == 'scout' else 'ranger'
                if not c.account:
                    c.account = str(msg.get('account') or '')[:32]
                c.state = {'x': 0, 'z': 3.4, 'rotY': 0, 'level': 1, 'stance': 'stand', 'mount': ''}
                with room.lock:
                    room.clients.add(c)
                    room_builds = list(room.builds.values())
                c.send({'type': 'welcome', 'id': c.id, 'room': room.key,
                        'players': player_list(room), 'boss': room.boss, 'builds': room_builds})
                broadcast(room, {'type': 'join', 'player': {
                    'id': c.id, 'name': c.name, 'hero': c.hero, 'level': 1,
                    'x': 0, 'z': 3.4, 'rotY': 0, 'mount': ''}}, exclude=c)
                push_admin_snapshot()

            elif t == 'state' and c.room:
                room = get_room(c.room)
                try:
                    x, z, rot_y = (float(msg.get(k, c.state.get(k, default))) for k, default in (('x', 0), ('z', 3.4), ('rotY', 0)))
                    level = max(1, min(100, int(msg.get('level', c.state.get('level', 1)))))
                    if not all(map(lambda v: abs(v) < 10000, (x, z, rot_y))):
                        continue
                    mount_raw = str(msg.get('mount', '') or '')
                    mount = mount_raw if mount_raw in ('bike', 'horse', 'wolf', 'dragon') else ''
                    c.state = {'x': x, 'z': z, 'rotY': rot_y, 'level': level,
                               'stance': str(msg.get('stance', 'stand'))[:12], 'mount': mount}
                except (TypeError, ValueError, OverflowError):
                    continue
                broadcast(room, {'type': 'state', 'id': c.id, 'state': c.state}, exclude=c)
                maybe_push_admin_snapshot()

            elif t == 'profile_update' and c.room:
                new_name = str(msg.get('name') or '').strip()[:16]
                if new_name:
                    c.name = new_name
                if msg.get('hero') in ('ranger', 'scout'):
                    c.hero = msg['hero']
                broadcast(get_room(c.room), {'type': 'peer_profile', 'id': c.id, 'name': c.name, 'hero': c.hero}, exclude=c)
                push_admin_snapshot()

            elif t == 'chat' and c.room:
                if c.muted:
                    c.send({'type': 'muted_notice', 'muted': True})
                    continue
                text = str(msg.get('text') or '').strip()[:140]
                if text:
                    broadcast(get_room(c.room), {'type': 'chat', 'id': c.id, 'name': c.name, 'text': text})

            elif t == 'auth_register':
                maybe_reload_users()
                username = str(msg.get('username') or '').strip()
                password = str(msg.get('password') or '')
                wait_sec = _check_auth_lockout(c.ip, username)
                if wait_sec:
                    c.send({'type': 'auth_error', 'error': f'Too many attempts. Try again in {wait_sec}s.'})
                    continue
                if not USERNAME_RE.match(username):
                    _record_auth_fail(c.ip, username)
                    c.send({'type': 'auth_error', 'error': 'Username must be 3–16 chars (letters, numbers, _).'})
                    continue
                if len(password) < 4 or len(password) > 64:
                    _record_auth_fail(c.ip, username)
                    c.send({'type': 'auth_error', 'error': 'Password must be 4–64 characters.'})
                    continue
                key = username.lower()
                with users_lock:
                    if key in users_db:
                        _record_auth_fail(c.ip, username)
                        c.send({'type': 'auth_error', 'error': 'Unable to create account with that username.'})
                        continue
                    role = 'admin' if len(users_db) == 0 else 'player'
                    salt = secrets.token_hex(16)
                    users_db[key] = {
                        'name': username,
                        'salt': salt,
                        'passHash': _hash_password(password, salt),
                        'role': role,
                        'createdAt': _utc_now_iso(),
                    }
                    save_users()
                maybe_rotate_backups()
                _clear_auth_fail(c.ip, username)
                tok = create_session(username)
                apply_role_to_client(c, username, role, tok)
                audit_log('auth_register', f'user={username} role={role} ip={c.ip}')
                c.send({'type': 'auth_ok', 'username': username, 'role': role, 'sessionToken': tok})
                if c.is_admin:
                    c.send({'type': 'admin_auth_ok', 'username': username, 'role': role, **admin_snapshot()})
                push_admin_snapshot()

            elif t == 'auth_login':
                maybe_reload_users()
                username = str(msg.get('username') or '').strip()
                password = str(msg.get('password') or '')
                wait_sec = _check_auth_lockout(c.ip, username)
                if wait_sec:
                    c.send({'type': 'auth_error', 'error': f'Too many attempts. Try again in {wait_sec}s.'})
                    continue
                key = username.lower()
                with users_lock:
                    u = users_db.get(key)
                if not u:
                    _record_auth_fail(c.ip, username)
                    c.send({'type': 'auth_error', 'error': 'Wrong username or password.'})
                    continue
                computed = _hash_password(password, u['salt'])
                if not hmac.compare_digest(computed, u['passHash']):
                    _record_auth_fail(c.ip, username)
                    c.send({'type': 'auth_error', 'error': 'Wrong username or password.'})
                    continue
                _clear_auth_fail(c.ip, username)
                role = u.get('role', 'player')
                tok = create_session(u['name'])
                apply_role_to_client(c, u['name'], role, tok)
                c.send({'type': 'auth_ok', 'username': u['name'], 'role': role, 'sessionToken': tok})
                if c.is_admin:
                    c.send({'type': 'admin_auth_ok', 'username': u['name'], 'role': role, **admin_snapshot()})
                push_admin_snapshot()

            elif t == 'auth_resume':
                tok = str(msg.get('sessionToken') or '')
                u = lookup_session(tok)
                if not u:
                    c.send({'type': 'auth_error', 'error': 'Session expired — please sign in again.', 'expired': True})
                    continue
                role = u.get('role', 'player')
                apply_role_to_client(c, u['name'], role, tok)
                c.send({'type': 'auth_ok', 'username': u['name'], 'role': role, 'sessionToken': tok})
                if c.is_admin:
                    c.send({'type': 'admin_auth_ok', 'username': u['name'], 'role': role, **admin_snapshot()})

            elif t == 'auth_logout':
                revoke_session(msg.get('sessionToken') or c.session_token)
                apply_role_to_client(c, '', 'player', None)
                c.send({'type': 'auth_logged_out'})

            # ---------- Per-account Cloud Saves (strictly session-authenticated) ----------
            elif t == 'save_load':
                u = _require_save_user(c, msg)
                if not u:
                    c.send({'type': 'save_error', 'op': 'load', 'code': 'unauthorized', 'error': 'Sign in to load cloud saves.'})
                    continue
                slot = _safe_slot_key(msg.get('slot', 'global'))
                if not slot:
                    c.send({'type': 'save_error', 'op': 'load', 'code': 'bad_slot', 'error': 'Invalid save slot.'})
                    continue
                path = _save_path_for(u['name'])
                if not path:
                    c.send({'type': 'save_error', 'op': 'load', 'code': 'bad_user', 'error': 'Invalid account name.'})
                    continue
                with saves_lock:
                    doc = _read_account_save_doc(path)
                entry = doc['slots'].get(slot)
                if isinstance(entry, dict) and isinstance(entry.get('data'), dict):
                    c.send({
                        'type': 'save_data',
                        'slot': slot,
                        'data': entry['data'],
                        'updatedAt': str(entry.get('updatedAt') or ''),
                        'updatedMs': int(entry.get('updatedMs') or 0),
                    })
                else:
                    c.send({'type': 'save_data', 'slot': slot, 'data': None, 'updatedAt': '', 'updatedMs': 0})

            elif t == 'save_put':
                u = _require_save_user(c, msg)
                if not u:
                    c.send({'type': 'save_error', 'op': 'put', 'code': 'unauthorized', 'error': 'Sign in to sync cloud saves.'})
                    continue
                slot = _safe_slot_key(msg.get('slot', 'global'))
                if not slot:
                    c.send({'type': 'save_error', 'op': 'put', 'code': 'bad_slot', 'error': 'Invalid save slot.'})
                    continue
                save_obj = msg.get('data')
                if not isinstance(save_obj, dict) or not isinstance(save_obj.get('player'), dict):
                    c.send({'type': 'save_error', 'op': 'put', 'code': 'invalid', 'error': 'Malformed save payload.'})
                    continue
                try:
                    encoded = json.dumps(save_obj, separators=(',', ':')).encode('utf-8')
                except (TypeError, ValueError):
                    c.send({'type': 'save_error', 'op': 'put', 'code': 'invalid', 'error': 'Unserializable save payload.'})
                    continue
                if len(encoded) > MAX_SAVE_BYTES:
                    c.send({'type': 'save_error', 'op': 'put', 'code': 'too_large', 'error': 'Save exceeds 256 KB limit.'})
                    continue
                path = _save_path_for(u['name'])
                if not path:
                    c.send({'type': 'save_error', 'op': 'put', 'code': 'bad_user', 'error': 'Invalid account name.'})
                    continue
                user_key = _safe_user_key(u['name'])
                force = bool(msg.get('force', False))
                now_mono = time.monotonic()
                with saves_lock:
                    last_t = _save_last_write.get(user_key, 0.0)
                    min_gap = SAVE_FORCE_FLOOR if force else SAVE_MIN_INTERVAL
                    if now_mono - last_t < min_gap:
                        c.send({'type': 'save_error', 'op': 'put', 'code': 'rate_limited', 'error': 'Save throttled — please wait a moment.'})
                        continue
                    doc = _read_account_save_doc(path)
                    updated_at = _utc_now_iso()
                    updated_ms = int(time.time() * 1000)
                    normalized = dict(save_obj)
                    normalized['savedAt'] = updated_at
                    doc['slots'][slot] = {'data': normalized, 'updatedAt': updated_at, 'updatedMs': updated_ms}
                    try:
                        # Double-check full account file stays bounded too
                        total_bytes = len(json.dumps(doc, separators=(',', ':')).encode('utf-8'))
                        if total_bytes > MAX_SAVE_BYTES * 4:
                            c.send({'type': 'save_error', 'op': 'put', 'code': 'too_large', 'error': 'Account cloud storage limit reached.'})
                            continue
                        _write_account_save_doc(path, doc)
                        _save_last_write[user_key] = now_mono
                    except OSError:
                        c.send({'type': 'save_error', 'op': 'put', 'code': 'io_error', 'error': 'Server failed to store cloud save.'})
                        continue
                c.send({'type': 'save_ack', 'slot': slot, 'updatedAt': updated_at, 'updatedMs': updated_ms})

            elif t == 'save_delete':
                u = _require_save_user(c, msg)
                if not u:
                    c.send({'type': 'save_error', 'op': 'delete', 'code': 'unauthorized', 'error': 'Sign in to delete cloud saves.'})
                    continue
                slot = _safe_slot_key(msg.get('slot', 'global'))
                if not slot:
                    c.send({'type': 'save_error', 'op': 'delete', 'code': 'bad_slot', 'error': 'Invalid save slot.'})
                    continue
                path = _save_path_for(u['name'])
                if not path:
                    c.send({'type': 'save_error', 'op': 'delete', 'code': 'bad_user', 'error': 'Invalid account name.'})
                    continue
                with saves_lock:
                    doc = _read_account_save_doc(path)
                    existed = slot in doc['slots']
                    if existed:
                        doc['slots'].pop(slot, None)
                        try:
                            if doc['slots']:
                                _write_account_save_doc(path, doc)
                            elif os.path.isfile(path):
                                os.remove(path)
                        except OSError:
                            c.send({'type': 'save_error', 'op': 'delete', 'code': 'io_error', 'error': 'Server failed to delete cloud save.'})
                            continue
                c.send({'type': 'save_deleted', 'slot': slot, 'deleted': existed})

            elif str(t or '').startswith('admin_'):
                if not c.is_admin:
                    c.send({'type': 'admin_error', 'error': 'Sign in with a Moderator or Admin account first.'})
                    continue
                if t == 'admin_status':
                    c.send({'type': 'admin_status', **admin_snapshot()})
                elif t == 'admin_broadcast':
                    text = str(msg.get('text') or '').strip()[:160]
                    scope = str(msg.get('scope') or 'all').strip()
                    if not text:
                        c.send({'type': 'admin_error', 'error': 'Announcement text cannot be empty.'})
                        continue
                    with rooms_lock:
                        targets = list(rooms.values()) if scope == 'all' else ([rooms[scope]] if scope in rooms else [])
                    for room in targets:
                        broadcast(room, {'type': 'announcement', 'text': text, 'scope': scope})
                    c.send({'type': 'admin_ack', 'message': f'Announcement sent to {len(targets)} room(s).'})
                    push_admin_snapshot()
                elif t == 'admin_kick':
                    target_id = str(msg.get('targetId') or '').strip()
                    reason = str(msg.get('reason') or 'Removed by server staff').strip()[:100]
                    target = find_client_by_id(target_id)
                    if not target:
                        c.send({'type': 'admin_error', 'error': 'Player not found.'})
                        continue
                    audit_log('admin_kick', f'by={c.account or c.name} target={target.name} room={target.room} reason={reason}')
                    target.send({'type': 'kicked', 'reason': reason})
                    leave_room(target)
                    c.send({'type': 'admin_ack', 'message': f'Kicked {target.name}.'})
                    push_admin_snapshot()
                elif t == 'admin_mute':
                    target_id = str(msg.get('targetId') or '').strip()
                    muted = bool(msg.get('muted', True))
                    target = find_client_by_id(target_id)
                    if not target:
                        c.send({'type': 'admin_error', 'error': 'Player not found.'})
                        continue
                    target.muted = muted
                    target.send({'type': 'muted_notice', 'muted': muted})
                    c.send({'type': 'admin_ack', 'message': f'{"Muted" if muted else "Unmuted"} {target.name}.'})
                    push_admin_snapshot()
                elif t == 'admin_set_role':
                    if c.role != 'admin':
                        c.send({'type': 'admin_error', 'error': 'Admin role required to change user roles.'})
                        continue
                    target_name = str(msg.get('username') or '').strip()
                    new_role = str(msg.get('role') or '').strip().lower()
                    if new_role not in VALID_ROLES:
                        c.send({'type': 'admin_error', 'error': 'Invalid role.'})
                        continue
                    key = target_name.lower()
                    with users_lock:
                        u = users_db.get(key)
                        if not u:
                            c.send({'type': 'admin_error', 'error': f'User "{target_name}" not found.'})
                            continue
                        if u.get('role') == 'admin' and new_role != 'admin':
                            admin_count = sum(1 for x in users_db.values() if x.get('role') == 'admin')
                            if admin_count <= 1:
                                c.send({'type': 'admin_error', 'error': 'Cannot demote the last admin account.'})
                                continue
                        u['role'] = new_role
                        display_name = u.get('name', target_name)
                        save_users()
                    audit_log('role_change', f'by={c.account or c.name} target={display_name} role={new_role}')
                    with all_clients_lock:
                        affected = [cl for cl in all_clients if cl.alive and cl.account.lower() == key]
                    for cl in affected:
                        apply_role_to_client(cl, display_name, new_role)
                        cl.send({'type': 'role_changed', 'username': display_name, 'role': new_role})
                    c.send({'type': 'admin_ack', 'message': f'Set {display_name} to {new_role}.'})
                    push_admin_snapshot()
                elif t == 'admin_event':
                    if c.role != 'admin':
                        c.send({'type': 'admin_error', 'error': 'Admin role required to trigger server events.'})
                        continue
                    ev = str(msg.get('event') or '').strip()
                    scope = str(msg.get('room') or 'global').strip()
                    with rooms_lock:
                        targets = list(rooms.values()) if scope == 'all' else ([rooms[scope]] if scope in rooms else [])
                    if not targets and (scope == 'global' or scope.startswith('private:')):
                        targets = [get_room(scope)]
                    if not targets:
                        c.send({'type': 'admin_error', 'error': f'Room "{scope}" not found.'})
                        continue
                    if ev == 'respawn_boar':
                        tier_raw = msg.get('tier', None)
                        for room in targets:
                            with room.lock:
                                if tier_raw is not None and str(tier_raw).strip() != '':
                                    try:
                                        room.boss['tier'] = max(0, min(999, int(tier_raw)))
                                    except (TypeError, ValueError):
                                        pass
                                room.boss['maxHp'] = 280 + int(room.boss['tier']) * 140
                                room.boss['hp'] = room.boss['maxHp']
                                room.boss['alive'] = True
                                room.boss['respawnTimer'] = 0
                                snap_boss = dict(room.boss)
                            broadcast(room, {'type': 'boss', 'boss': snap_boss, 'respawned': True})
                        c.send({'type': 'admin_ack', 'message': f'Respawned Alpha Boar in {len(targets)} room(s).'})
                        push_admin_snapshot()
                    elif ev == 'blood_moon':
                        for room in targets:
                            broadcast(room, {'type': 'blood_moon_event'})
                        c.send({'type': 'admin_ack', 'message': f'Triggered Blood Moon in {len(targets)} room(s).'})
                        push_admin_snapshot()
                    else:
                        c.send({'type': 'admin_error', 'error': f'Unknown event "{ev}".'})

            elif t == 'build_place' and c.room:
                now_b = time.monotonic()
                if now_b - c.last_build_at < BUILD_MIN_INTERVAL:
                    continue
                pid = str(msg.get('id') or '')
                if pid not in VALID_BUILD_IDS:
                    continue
                try:
                    gx = int(msg.get('gx'))
                    gz = int(msg.get('gz'))
                    rot = int(msg.get('rot', 0)) % 4
                    layer = max(0, min(2, int(msg.get('layer', 0))))
                except (TypeError, ValueError, OverflowError):
                    continue
                if abs(gx) > MAX_BUILD_COORD or abs(gz) > MAX_BUILD_COORD:
                    continue
                room = get_room(c.room)
                cell = f'{gx},{gz},{layer}'
                owner_key = (c.account.lower() if c.session_token and c.account else f'sid:{c.id}')
                piece = {'id': pid, 'gx': gx, 'gz': gz, 'rot': rot, 'owner': owner_key}
                if layer > 0:
                    piece['layer'] = layer
                if pid == 'door' and msg.get('open'):
                    piece['open'] = True
                with room.lock:
                    existing = room.builds.get(cell)
                    if existing:
                        ex_owner = existing.get('owner')
                        if ex_owner and ex_owner != owner_key and not c.is_admin:
                            c.send({'type': 'build_error', 'op': 'place', 'error': 'Another survivor owns this tile.'})
                            continue
                    elif len(room.builds) >= MAX_ROOM_BUILDS:
                        continue
                    room.builds[cell] = piece
                c.last_build_at = now_b
                broadcast(room, {'type': 'build_place', 'piece': piece, 'by': c.id}, exclude=c)

            elif t == 'build_remove' and c.room:
                now_b = time.monotonic()
                if now_b - c.last_build_at < BUILD_MIN_INTERVAL:
                    continue
                try:
                    gx = int(msg.get('gx'))
                    gz = int(msg.get('gz'))
                    layer = max(0, min(2, int(msg.get('layer', 0))))
                except (TypeError, ValueError, OverflowError):
                    continue
                if abs(gx) > MAX_BUILD_COORD or abs(gz) > MAX_BUILD_COORD:
                    continue
                room = get_room(c.room)
                cell = f'{gx},{gz},{layer}'
                owner_key = (c.account.lower() if c.session_token and c.account else f'sid:{c.id}')
                denied_owner = None
                with room.lock:
                    existing = room.builds.get(cell)
                    if existing is None:
                        continue
                    ex_owner = existing.get('owner')
                    # Allow owner, mod/admin, or legacy unowned pieces
                    if ex_owner and ex_owner != owner_key and not c.is_admin:
                        denied_owner = ex_owner
                        removed = None
                    else:
                        removed = room.builds.pop(cell, None)
                if denied_owner is not None:
                    audit_log('build_remove_denied', f'actor={owner_key} owner={denied_owner} cell={cell} room={c.room}')
                    c.send({'type': 'build_error', 'op': 'remove', 'error': 'Only the builder or staff can remove this piece.'})
                    continue
                if removed is not None:
                    c.last_build_at = now_b
                    broadcast(room, {'type': 'build_remove', 'gx': gx, 'gz': gz, 'layer': layer, 'by': c.id}, exclude=c)

            elif t == 'build_toggle' and c.room:
                try:
                    gx = int(msg.get('gx'))
                    gz = int(msg.get('gz'))
                    layer = max(0, min(2, int(msg.get('layer', 0))))
                except (TypeError, ValueError, OverflowError):
                    continue
                room = get_room(c.room)
                cell = f'{gx},{gz},{layer}'
                with room.lock:
                    piece = room.builds.get(cell)
                    if not piece or piece.get('id') != 'door':
                        continue
                    piece['open'] = bool(msg.get('open', not piece.get('open')))
                    new_open = piece['open']
                broadcast(room, {'type': 'build_toggle', 'gx': gx, 'gz': gz, 'layer': layer, 'open': new_open, 'by': c.id}, exclude=c)

            elif t == 'boss_damage' and c.room:
                now_h = time.monotonic()
                if now_h - c.last_boss_hit_at < BOSS_HIT_COOLDOWN:
                    continue
                room = get_room(c.room)
                try:
                    dmg = max(1, min(BOSS_MAX_HIT_DMG, int(msg.get('dmg', 0))))
                except (TypeError, ValueError, OverflowError):
                    continue
                px = float(c.state.get('x', 0))
                pz = float(c.state.get('z', 3.4))
                reward_targets = []
                defeated_tier = 0
                with room.lock:
                    b = room.boss
                    if not b['alive']:
                        continue
                    # Generous distance sanity clamp so Sprint/Dragon/Tonic always work
                    if ((px - b['x']) ** 2 + (pz - b['z']) ** 2) > (BOSS_MAX_HIT_DIST ** 2):
                        continue
                    c.last_boss_hit_at = now_h
                    room.boss_hitters.add(c.id)
                    b['hp'] = max(0, b['hp'] - dmg)
                    killer = None
                    if b['hp'] <= 0:
                        defeated_tier = int(b['tier'])
                        b['alive'] = False
                        b['respawnTimer'] = 25
                        b['tier'] += 1
                        killer = c.id
                        reward_targets = [cl for cl in room.clients if cl.alive and cl.id in room.boss_hitters]
                        room.boss_hitters.clear()
                    snapshot = dict(b)
                broadcast(room, {'type': 'boss', 'boss': snapshot, 'killer': killer,
                                 'by': c.id, 'dmg': dmg})
                if reward_targets:
                    reward_xp = int(round(150 * (1.35 ** min(defeated_tier, 20))))
                    reward_embers = 12 + defeated_tier * 4
                    reward_fangs = 2
                    for cl in reward_targets:
                        cl.send({
                            'type': 'boss_reward',
                            'tier': defeated_tier,
                            'xp': reward_xp,
                            'embers': reward_embers,
                            'fangs': reward_fangs,
                            'participants': len(reward_targets),
                        })
                if not snapshot.get('alive'):
                    push_admin_snapshot()
    except (ConnectionResetError, BrokenPipeError, TimeoutError, OSError, struct.error, ValueError) as exc:
        if 'WS' in os.environ.get('WILDBOUND_DEBUG', ''):
            print('ws error:', exc)
    finally:
        leave_room(c)
        with all_clients_lock:
            all_clients.discard(c)


def tick_bosses():
    while not _shutdown_event.is_set():
        time.sleep(0.5)
        with rooms_lock:
            active = list(rooms.values())
        for room in active:
            snapshot = None
            with room.lock:
                b = room.boss
                if not b['alive'] and b['respawnTimer'] > 0:
                    b['respawnTimer'] = max(0, b['respawnTimer'] - 0.5)
                    if b['respawnTimer'] <= 0:
                        b['alive'] = True
                        b['maxHp'] = 280 + b['tier'] * 140
                        b['hp'] = b['maxHp']
                        b['x'] = 17
                        b['z'] = -14
                        snapshot = dict(b)
            if snapshot:
                broadcast(room, {'type': 'boss', 'boss': snapshot, 'respawned': True})
                push_admin_snapshot()


class WildboundHandler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB_ROOT, **kwargs)

    def log_message(self, fmt, *args):
        if 'WS' in os.environ.get('WILDBOUND_DEBUG', ''):
            super().log_message(fmt, *args)

    def end_headers(self):
        # Security headers on all HTTP responses
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'strict-origin-when-cross-origin')
        self.send_header('X-Frame-Options', 'SAMEORIGIN')
        if ENABLE_HSTS:
            self.send_header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
        path = self.path.split('?')[0]
        if path == '/health':
            self.send_header('Cache-Control', 'no-store')
        elif path.startswith('/assets/'):
            self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
        elif path.startswith('/lib/'):
            self.send_header('Cache-Control', 'public, max-age=86400')
        elif path == '/' or path.endswith('.html'):
            self.send_header('Content-Security-Policy', CSP_HEADER)
            self.send_header('Cache-Control', 'no-cache, must-revalidate')
        super().end_headers()

    def do_GET(self):
        path = self.path.split('?')[0]

        # Lightweight container/host health probe
        if path == '/health':
            body = json.dumps(health_snapshot(), separators=(',', ':')).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        # Never expose backend source or persistent data directory over HTTP
        low = path.lower()
        if low.startswith('/data/') or low == '/data' or low.endswith('.py') or low.startswith('/.git'):
            self.send_error(403, 'Forbidden')
            return

        upgrade = (self.headers.get('Upgrade', '').lower() == 'websocket'
                   and self.headers.get('Connection', '').lower().find('upgrade') != -1)
        if path != '/ws' or not upgrade:
            super().do_GET()
            return

        # WebSocket Origin validation (CSWSH protection, supports reverse-proxy X-Forwarded-Host)
        origin = self.headers.get('Origin')
        host_hdr = self.headers.get('X-Forwarded-Host') or self.headers.get('Host')
        if origin and not _is_origin_allowed(origin, host_hdr):
            audit_log('ws_origin_rejected', f'origin={origin[:80]} host={host_hdr or "-"}')
            self.send_error(403, 'Disallowed WebSocket Origin')
            return

        # Basic per-IP WebSocket connection limit
        client_ip = self.client_address[0] if self.client_address else 'unknown'
        with ip_counts_lock:
            cur = ip_counts.get(client_ip, 0)
            if cur >= MAX_CONN_PER_IP:
                self.send_error(429, 'Too many WebSocket connections from this IP')
                return
            ip_counts[client_ip] = cur + 1

        try:
            key = self.headers.get('Sec-WebSocket-Key')
            if not key:
                self.send_error(400, 'Missing Sec-WebSocket-Key')
                return
            accept = base64.b64encode(hashlib.sha1(
                (key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode('utf-8')).digest()).decode('ascii')
            # Write clean HTTP/1.1 101 handshake directly so stdlib never injects Connection: close
            handshake = (
                'HTTP/1.1 101 Switching Protocols\r\n'
                'Upgrade: websocket\r\n'
                'Connection: Upgrade\r\n'
                f'Sec-WebSocket-Accept: {accept}\r\n'
                '\r\n'
            ).encode('ascii')
            self.wfile.write(handshake)
            self.wfile.flush()
            c = Client(self.connection, self.client_address)
            handle_ws(c)
        finally:
            with ip_counts_lock:
                nxt = ip_counts.get(client_ip, 1) - 1
                if nxt <= 0:
                    ip_counts.pop(client_ip, None)
                else:
                    ip_counts[client_ip] = nxt


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == '__main__':
    srv = Server((HOST, PORT), WildboundHandler)

    def _handle_signal(_sig, _frame):
        if _shutdown_event.is_set():
            return
        _shutdown_event.set()
        with all_clients_lock:
            active_clients = list(all_clients)
        for cl in active_clients:
            cl.send_close(1001, 'Server shutting down')
            cl.alive = False
        threading.Thread(target=srv.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, _handle_signal)
    signal.signal(signal.SIGINT, _handle_signal)
    threading.Thread(target=tick_bosses, daemon=True).start()
    print(f'WILDBOUND server + multiplayer + cloud saves on http://{HOST}:{PORT}  (ws://{HOST}:{PORT}/ws)')
    if WEB_ROOT == ROOT:
        print('Build the Vite app first with: npm install && npm run build')
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        _handle_signal(signal.SIGINT, None)
    finally:
        srv.server_close()
