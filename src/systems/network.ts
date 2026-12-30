/** Strictly typed WebSocket client helper with stale-socket guard and reconnect backoff. */

export interface NetworkClientOptions {
  resolveUrl: () => string;
  onOpen: () => void;
  onMessage: (msg: Record<string, unknown>) => void;
  onClose: () => void;
  onOffline?: () => void;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
}

export function resolveWebSocketUrl(
  envUrl: string | undefined,
  locationProtocol: string,
  locationHost: string,
): string {
  if (envUrl && envUrl.trim()) return envUrl.trim();
  const proto = locationProtocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${locationHost}/ws`;
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private backoffMs: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly opts: NetworkClientOptions;
  public connected = false;
  public offline = false;

  constructor(opts: NetworkClientOptions) {
    this.opts = opts;
    this.baseBackoffMs = opts.baseBackoffMs ?? 5000;
    this.maxBackoffMs = opts.maxBackoffMs ?? 30000;
    this.backoffMs = this.baseBackoffMs;
  }

  public connect(): void {
    this.clearReconnect();
    const old = this.ws;
    if (old && (old.readyState === WebSocket.OPEN || old.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (typeof WebSocket === 'undefined') {
      this.offline = true;
      this.opts.onOffline?.();
      return;
    }
    let sock: WebSocket;
    try {
      sock = new WebSocket(this.opts.resolveUrl());
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = sock;

    sock.addEventListener('open', () => {
      if (this.ws !== sock) return; // stale socket guard
      this.connected = true;
      this.offline = false;
      this.backoffMs = this.baseBackoffMs;
      this.opts.onOpen();
    });

    sock.addEventListener('message', (ev) => {
      if (this.ws !== sock) return;
      try {
        const parsed: unknown = JSON.parse(String(ev.data));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          this.opts.onMessage(parsed as Record<string, unknown>);
        }
      } catch {
        // Ignore malformed JSON frames cleanly
      }
    });

    sock.addEventListener('close', () => {
      if (this.ws !== sock) return;
      this.ws = null;
      this.connected = false;
      this.opts.onClose();
      this.scheduleReconnect();
    });

    sock.addEventListener('error', () => {
      if (this.ws !== sock) return;
      this.offline = true;
    });
  }

  public send(type: string, payload: Record<string, unknown> = {}): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify({ type, ...payload }));
      return true;
    } catch {
      return false;
    }
  }

  public close(): void {
    this.clearReconnect();
    const sock = this.ws;
    this.ws = null;
    this.connected = false;
    if (sock) {
      try {
        sock.close();
      } catch {
        // ignore close errors
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const wait = this.backoffMs;
    this.backoffMs = Math.min(this.maxBackoffMs, this.backoffMs * 2);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, wait);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
