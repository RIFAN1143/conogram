export type WsEventHandler = (data: unknown) => void;

class ConogramSocketClient {
  private ws: WebSocket | null = null;
  private listeners = new Map<string, Set<WsEventHandler>>();
  private token: string | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private intentionallyClosed = false;

  connect(token: string | null) {
    this.token = token;
    this.intentionallyClosed = false;
    this.openSocket();
  }

  disconnect() {
    this.intentionallyClosed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private openSocket() {
    if (this.intentionallyClosed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const qs = this.token ? `?token=${encodeURIComponent(this.token)}` : '';
    const url = `${protocol}//${window.location.host}/ws${qs}`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        const wasReconnect = this.reconnectAttempts > 0;
        this.reconnectAttempts = 0;
        if (wasReconnect) {
          this.dispatch('ws:reconnected', {});
        }
      };

      ws.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(String(evt.data)) as { event?: string; data?: unknown };
          if (parsed.event) {
            this.dispatch(parsed.event, parsed.data);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        this.ws = null;
        if (!this.intentionallyClosed) {
          const delay = Math.min(10000, 1000 * Math.pow(1.6, this.reconnectAttempts));
          this.reconnectAttempts += 1;
          this.reconnectTimer = window.setTimeout(() => this.openSocket(), delay);
        }
      };

      ws.onerror = () => {
        // close event triggers reconnect
      };
    } catch {
      // retry
    }
  }

  send(event: string, data: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ event, data }));
    }
  }

  on(event: string, handler: WsEventHandler): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  private dispatch(event: string, data: unknown) {
    const handlers = this.listeners.get(event);
    if (!handlers) return;
    for (const handler of handlers) {
      handler(data);
    }
  }
}

export const wsClient = new ConogramSocketClient();
