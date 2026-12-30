"""Lightweight stdlib smoke test for WILDBOUND server.py security & resilience."""
import base64
import json
import os
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)


def _find_free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def _ws_connect(port, origin=None, expect_reject=False):
    s = socket.create_connection(('127.0.0.1', port), timeout=4)
    key = base64.b64encode(os.urandom(16)).decode('ascii')
    lines = [
        'GET /ws HTTP/1.1',
        f'Host: 127.0.0.1:{port}',
        'Upgrade: websocket',
        'Connection: Upgrade',
        f'Sec-WebSocket-Key: {key}',
        'Sec-WebSocket-Version: 13',
    ]
    if origin:
        lines.append(f'Origin: {origin}')
    req = ('\r\n'.join(lines) + '\r\n\r\n').encode('ascii')
    s.sendall(req)
    resp = b''
    while b'\r\n\r\n' not in resp:
        chunk = s.recv(4096)
        if not chunk:
            break
        resp += chunk
    head = resp.split(b'\r\n\r\n', 1)[0].decode('ascii', errors='replace')
    if expect_reject:
        s.close()
        return head
    assert '101 Switching Protocols' in head, f'Expected 101, got: {head}'
    return s


def _ws_send_text(s, obj):
    payload = json.dumps(obj, separators=(',', ':')).encode('utf-8')
    mask = os.urandom(4)
    hdr = bytearray([0x81])
    n = len(payload)
    if n < 126:
        hdr.append(0x80 | n)
    elif n < 65536:
        hdr.append(0x80 | 126)
        hdr.extend(struct.pack('!H', n))
    else:
        hdr.append(0x80 | 127)
        hdr.extend(struct.pack('!Q', n))
    hdr.extend(mask)
    masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
    s.sendall(bytes(hdr) + masked)


def _ws_recv_exact(s, n):
    buf = b''
    while len(buf) < n:
        chunk = s.recv(n - len(buf))
        if not chunk:
            return None
        buf += chunk
    return buf


def _ws_recv_json(s, timeout=2.0):
    s.settimeout(timeout)
    try:
        hdr = _ws_recv_exact(s, 2)
        if not hdr:
            return None
        opcode = hdr[0] & 0x0F
        n = hdr[1] & 0x7F
        if n == 126:
            ext = _ws_recv_exact(s, 2)
            n = struct.unpack('!H', ext)[0]
        elif n == 127:
            ext = _ws_recv_exact(s, 8)
            n = struct.unpack('!Q', ext)[0]
        payload = _ws_recv_exact(s, n) if n else b''
        if opcode == 0x8:
            return {'_close': True, 'code': struct.unpack('!H', payload[:2])[0] if len(payload) >= 2 else 0}
        if opcode != 0x1 or payload is None:
            return None
        return json.loads(payload.decode('utf-8'))
    except (socket.timeout, OSError, ValueError):
        return None


def _ws_drain(s, target_type, timeout=2.0):
    deadline = time.time() + timeout
    seen = []
    while time.time() < deadline:
        msg = _ws_recv_json(s, timeout=max(0.1, deadline - time.time()))
        if msg is None:
            break
        seen.append(msg)
        if msg.get('type') == target_type:
            return msg, seen
    return None, seen


def test_backup_rotation_unit():
    import server
    tmp_dir = tempfile.mkdtemp(prefix='wb_bak_')
    prev_dir = server.BACKUPS_DIR
    try:
        server.BACKUPS_DIR = os.path.join(tmp_dir, 'backups')
        src = os.path.join(tmp_dir, 'users.json')
        for i in range(6):
            with open(src, 'w', encoding='utf-8') as f:
                json.dump({'v': i}, f)
            assert server.rotate_backup(src, 'users.json', keep=3)
            time.sleep(0.01)
        snaps = [f for f in os.listdir(server.BACKUPS_DIR) if f.endswith('.bak')]
        assert len(snaps) == 3, f'Expected 3 rotating backups, got {len(snaps)}'
    finally:
        server.BACKUPS_DIR = prev_dir
        shutil.rmtree(tmp_dir, ignore_errors=True)
    print('PASS  rotating backup snapshots cap cleanly')


def run_live_tests():
    port = _find_free_port()
    env = dict(os.environ)
    env['PORT'] = str(port)
    env['HOST'] = '127.0.0.1'
    env['WILDBOUND_ALLOWED_ORIGINS'] = 'https://wildbound-adventure.vercel.app'
    env['WILDBOUND_ENABLE_HSTS'] = '1'
    # Isolate data directory so tests never touch local data/users.json
    tmp_data = tempfile.mkdtemp(prefix='wb_sec_')
    proc = subprocess.Popen(
        [
            sys.executable,
            '-c',
            (
                'import server, os, threading, time\n'
                f'server.DATA_DIR = {tmp_data!r}\n'
                f'server.BACKUPS_DIR = os.path.join({tmp_data!r}, "backups")\n'
                f'server.USERS_FILE = os.path.join({tmp_data!r}, "users.json")\n'
                f'server.SESSIONS_FILE = os.path.join({tmp_data!r}, "sessions.json")\n'
                f'server.SAVES_DIR = os.path.join({tmp_data!r}, "saves")\n'
                'server.users_db.clear()\n'
                'server.sessions.clear()\n'
                f'srv = server.Server(("127.0.0.1", {port}), server.WildboundHandler)\n'
                'threading.Thread(target=server.tick_bosses, daemon=True).start()\n'
                'srv.serve_forever()\n'
            ),
        ],
        cwd=ROOT,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        # Wait for health endpoint
        health = None
        for _ in range(30):
            try:
                with urllib.request.urlopen(f'http://127.0.0.1:{port}/health', timeout=2) as r:
                    assert r.status == 200
                    health = json.loads(r.read().decode('utf-8'))
                    break
            except Exception:
                time.sleep(0.1)
        assert health and health.get('status') == 'ok', 'Health check failed'
        print('PASS  GET /health returns 200 OK JSON')

        # HTML security + CSP + HSTS headers
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/index.html', timeout=2) as r:
            assert r.status == 200
            csp = r.headers.get('Content-Security-Policy', '')
            hsts = r.headers.get('Strict-Transport-Security', '')
            assert "default-src 'self'" in csp, f'Missing CSP: {csp}'
            assert r.headers.get('X-Content-Type-Options') == 'nosniff'
            assert 'max-age=' in hsts, f'Missing HSTS: {hsts}'
        print('PASS  HTML includes CSP, nosniff, and HSTS headers')

        # Disallowed WS Origin rejected with 403
        rej = _ws_connect(port, origin='https://evil.example', expect_reject=True)
        assert '403' in rej, f'Expected 403 for disallowed origin, got: {rej}'
        print('PASS  disallowed WS Origin rejected with 403')

        # Allowed WS Origin succeeds
        s_admin = _ws_connect(port, origin='https://wildbound-adventure.vercel.app')
        # First registered account becomes admin
        _ws_send_text(s_admin, {'type': 'auth_register', 'username': 'StaffOne', 'password': 'Password123'})
        ok_a, _ = _ws_drain(s_admin, 'auth_ok')
        assert ok_a and ok_a.get('role') == 'admin', f'Expected admin auth_ok, got {ok_a}'
        _ws_send_text(s_admin, {'type': 'join', 'name': 'StaffOne', 'server': 'private:sec1'})
        _ws_drain(s_admin, 'welcome')

        # Second account is normal player
        s_p1 = _ws_connect(port, origin='https://wildbound-adventure.vercel.app')
        _ws_send_text(s_p1, {'type': 'auth_register', 'username': 'OwnerOne', 'password': 'Password123'})
        ok_p1, _ = _ws_drain(s_p1, 'auth_ok')
        assert ok_p1 and ok_p1.get('role') == 'player'
        _ws_send_text(s_p1, {'type': 'join', 'name': 'OwnerOne', 'server': 'private:sec1'})
        _ws_drain(s_p1, 'welcome')

        # Third account is normal player (attacker / griefer)
        s_p2 = _ws_connect(port, origin='https://wildbound-adventure.vercel.app')
        _ws_send_text(s_p2, {'type': 'auth_register', 'username': 'OtherTwo', 'password': 'Password123'})
        ok_p2, _ = _ws_drain(s_p2, 'auth_ok')
        assert ok_p2 and ok_p2.get('role') == 'player'
        _ws_send_text(s_p2, {'type': 'join', 'name': 'OtherTwo', 'server': 'private:sec1'})
        _ws_drain(s_p2, 'welcome')

        # Build ownership: OwnerOne places wall, OtherTwo cannot remove, Admin can
        _ws_send_text(s_p1, {'type': 'build_place', 'id': 'wall_wood', 'gx': 4, 'gz': 5, 'rot': 0})
        _ws_drain(s_p2, 'build_place')
        _ws_send_text(s_p2, {'type': 'build_remove', 'gx': 4, 'gz': 5})
        err_msg, _ = _ws_drain(s_p2, 'build_error')
        assert err_msg and err_msg.get('op') == 'remove', f'Expected build_error for non-owner, got {err_msg}'
        _ws_send_text(s_admin, {'type': 'build_remove', 'gx': 4, 'gz': 5})
        rem_msg, _ = _ws_drain(s_p1, 'build_remove')
        assert rem_msg is not None, 'Expected admin build_remove broadcast'
        print('PASS  build ownership blocks non-owner and allows staff/owner')

        # Boss distance clamp: distant player cannot damage boss at (17, -14)
        _ws_send_text(s_p1, {'type': 'state', 'x': -100, 'z': -100, 'rotY': 0, 'level': 5})
        time.sleep(0.08)
        _ws_send_text(s_p1, {'type': 'boss_damage', 'dmg': 250})
        b_none, _ = _ws_drain(s_p1, 'boss', timeout=0.35)
        assert b_none is None, f'Expected distant boss_damage to be ignored, got {b_none}'
        # Move both players next to boss and verify shared boss_reward
        _ws_send_text(s_p1, {'type': 'state', 'x': 16, 'z': -13, 'rotY': 0, 'level': 10})
        _ws_send_text(s_p2, {'type': 'state', 'x': 18, 'z': -14, 'rotY': 0, 'level': 10})
        time.sleep(0.1)
        _ws_send_text(s_p1, {'type': 'boss_damage', 'dmg': 150})
        time.sleep(0.22)
        _ws_send_text(s_p2, {'type': 'boss_damage', 'dmg': 200})
        rew1, _ = _ws_drain(s_p1, 'boss_reward', timeout=1.2)
        rew2, _ = _ws_drain(s_p2, 'boss_reward', timeout=1.2)
        assert rew1 and rew2 and rew1.get('participants') == 2, f'Expected shared rewards: {rew1}, {rew2}'
        print('PASS  boss distance clamp & co-op shared boss_reward work')

        # Brute-force lockout on failed auth_login
        s_bf = _ws_connect(port, origin='https://wildbound-adventure.vercel.app')
        locked = False
        for _ in range(7):
            _ws_send_text(s_bf, {'type': 'auth_login', 'username': 'OwnerOne', 'password': 'wrong'})
            msg, _ = _ws_drain(s_bf, 'auth_error', timeout=1.2)
            if msg and 'Too many attempts' in msg.get('error', ''):
                locked = True
                break
        assert locked, 'Expected brute-force lockout error'
        print('PASS  auth brute-force lockout triggers cleanly')

        # Expired session token rejected cleanly
        _ws_send_text(s_bf, {'type': 'auth_resume', 'sessionToken': 'expired-bogus-token'})
        exp_msg, _ = _ws_drain(s_bf, 'auth_error', timeout=1.0)
        assert exp_msg and exp_msg.get('expired') is True
        print('PASS  invalid/expired session token rejected cleanly')

        # Malformed & oversized WS frame closes cleanly without crashing server
        s_bad = _ws_connect(port, origin='https://wildbound-adventure.vercel.app')
        s_bad.sendall(b'\x81\x83' + b'\x00\x00\x00\x00' + b'{x!')  # invalid JSON
        # Send oversized frame header (500 KB > 320 KB limit)
        s_bad.sendall(b'\x81\xff' + struct.pack('!Q', 500 * 1024) + b'\x00\x00\x00\x00')
        close_msg = _ws_recv_json(s_bad, timeout=1.5)
        assert close_msg and close_msg.get('_close') and close_msg.get('code') == 1009, f'Expected 1009 close, got {close_msg}'
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/health', timeout=2) as r:
            assert r.status == 200
        print('PASS  malformed & oversized WS frames close cleanly (1009)')

        for s in (s_admin, s_p1, s_p2, s_bf, s_bad):
            try:
                s.close()
            except OSError:
                pass
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(tmp_data, ignore_errors=True)


if __name__ == '__main__':
    test_backup_rotation_unit()
    run_live_tests()
    print('\nALL SERVER SECURITY TESTS PASSED')
