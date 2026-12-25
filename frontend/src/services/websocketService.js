const WS_BASE_URL = import.meta.env.VITE_WS_URL || "ws://localhost:5000/ws";
const SUPPORTED_PROTOCOL = "krikbuzz.v1";
const MAX_RECONNECT_ATTEMPTS = 8;
const BASE_RETRY_DELAY_MS = 1200;
const MAX_RETRY_DELAY_MS = 15000;

const buildWebSocketUrl = (matchId, since) => {
  const safeSince =
    Number.isSafeInteger(since) && since >= 0 ? since : 0;
  const url = new URL(WS_BASE_URL);
  url.searchParams.set("matchId", matchId.toLowerCase());
  url.searchParams.set("since", String(safeSince));
  return url.toString();
};

/**
 * Creates a match-scoped WebSocket subscription adhering to the KrikBuzz backend contract:
 * - Authenticates via Sec-WebSocket-Protocol: ["krikbuzz.v1", "bearer.<jwt>"] (no token in URL query).
 * - Tracks contiguous ball sequence numbers for replay on reconnect and duplicate prevention.
 * - Handles ball, chat, leaderboard, and commentary events.
 */
export const createMatchWebSocketClient = ({
  matchId,
  getToken,
  initialSince = 0,
  onStatusChange,
  onBall,
  onMatchState,
  onChat,
  onLeaderboard,
  onCommentary,
  onGapDetected,
}) => {
  let socket = null;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let consecutiveHandshakeFailures = 0;
  let openedInCurrentAttempt = false;
  let disposed = false;
  let lastSeq = Number.isSafeInteger(initialSince) && initialSince >= 0 ? initialSince : 0;
  const seenSeqs = new Set();

  const emitStatus = (status, detail = null) => {
    if (typeof onStatusChange === "function") {
      onStatusChange(status, detail);
    }
  };

  const clearReconnectTimer = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const updateInitialSeq = (seq) => {
    if (Number.isSafeInteger(seq) && seq > lastSeq) {
      lastSeq = seq;
    }
  };

  const scheduleReconnect = (delayOverride = null) => {
    if (disposed) return;
    clearReconnectTimer();

    if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      emitStatus("error", "Unable to restore live updates. Refresh to retry.");
      return;
    }

    const delay =
      delayOverride !== null
        ? delayOverride
        : Math.min(
            BASE_RETRY_DELAY_MS * Math.pow(1.6, reconnectAttempts),
            MAX_RETRY_DELAY_MS
          );
    reconnectAttempts += 1;
    emitStatus("reconnecting", `Reconnecting (attempt ${reconnectAttempts})...`);

    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  };

  const handleEvent = (payload) => {
    if (!payload || typeof payload !== "object") return;
    if (payload.matchId && payload.matchId.toLowerCase() !== matchId.toLowerCase()) {
      return;
    }

    switch (payload.type) {
      case "ball": {
        const seq = payload.seq;
        if (!Number.isSafeInteger(seq) || seq < 1) return;
        if (seenSeqs.has(seq) || seq <= lastSeq) return;

        // Detect sequence gap (including missing seq 1 on fresh connection)
        if (seq > lastSeq + 1) {
          if (typeof onGapDetected === "function") {
            onGapDetected(lastSeq);
          }
          socket?.close(4001, "Client sequence gap");
          return;
        }

        seenSeqs.add(seq);
        if (seq > lastSeq) lastSeq = seq;

        if (typeof onBall === "function") {
          onBall({
            matchId: payload.matchId,
            seq,
            ...payload.data,
          });
        }
        break;
      }

      case "match_state": {
        if (payload.data && typeof onMatchState === "function") {
          onMatchState({
            matchId: payload.matchId,
            ...payload.data,
          });
        }
        break;
      }

      case "chat": {
        if (payload.data && typeof onChat === "function") {
          onChat({
            id: payload.data.messageId,
            matchId: payload.matchId,
            user: payload.data.user,
            text: payload.data.text,
            createdAt: payload.data.createdAt,
          });
        }
        break;
      }

      case "leaderboard": {
        if (Array.isArray(payload.data) && typeof onLeaderboard === "function") {
          onLeaderboard(payload.data);
        }
        break;
      }

      case "commentary": {
        if (payload.data && typeof onCommentary === "function") {
          onCommentary({
            ballSeq: payload.data.ballSeq ?? payload.ballSeq,
            innings: payload.data.innings,
            over: payload.data.over,
            ball: payload.data.ball,
            text: payload.data.text,
            createdAt: payload.data.createdAt,
          });
        }
        break;
      }

      default:
        break;
    }
  };

  const connect = () => {
    if (disposed || !matchId) return;

    const token = typeof getToken === "function" ? getToken() : null;
    if (!token) {
      emitStatus("auth_required", "Sign in to enable live WebSocket updates.");
      return;
    }

    clearReconnectTimer();
    emitStatus(reconnectAttempts > 0 ? "reconnecting" : "connecting");

    let wsUrl;
    try {
      wsUrl = buildWebSocketUrl(matchId, lastSeq);
    } catch {
      emitStatus("error", "Invalid WebSocket URL configuration.");
      return;
    }

    openedInCurrentAttempt = false;

    try {
      // Authenticate via Sec-WebSocket-Protocol subprotocol (never put JWT in query params)
      socket = new WebSocket(wsUrl, [SUPPORTED_PROTOCOL, `bearer.${token}`]);
    } catch {
      scheduleReconnect();
      return;
    }

    socket.onopen = () => {
      if (disposed) {
        socket?.close();
        return;
      }
      openedInCurrentAttempt = true;
      consecutiveHandshakeFailures = 0;
      reconnectAttempts = 0;
      emitStatus("connected");
    };

    socket.onmessage = (event) => {
      if (disposed || typeof event.data !== "string") return;
      try {
        const parsed = JSON.parse(event.data);
        handleEvent(parsed);
      } catch {
        // Ignore malformed messages
      }
    };

    socket.onerror = () => {
      // Error details aren't exposed by browser WS API; onclose handles reconnect.
    };

    socket.onclose = (event) => {
      socket = null;
      if (disposed) return;

      // 1000 normal closure by server/client
      if (event.code === 1000) {
        emitStatus("disconnected");
        return;
      }

      // 1012 = Backend ball sequence gap, reconnect quickly to replay from lastSeq
      if (event.code === 1012 || event.code === 4001) {
        scheduleReconnect(400);
        return;
      }

      // If token vanished/expired stop reconnecting
      const currentToken = typeof getToken === "function" ? getToken() : null;
      if (!currentToken) {
        emitStatus("auth_required", "Session expired. Sign in for live updates.");
        return;
      }

      // Cap repeated handshake failures (e.g. rejected 401/403 upgrade or server down)
      if (!openedInCurrentAttempt) {
        consecutiveHandshakeFailures += 1;
        if (consecutiveHandshakeFailures >= 3) {
          emitStatus(
            "error",
            "Live stream unavailable or session rejected. Refresh or sign in again."
          );
          return;
        }
      }

      scheduleReconnect();
    };
  };

  const disconnect = () => {
    disposed = true;
    clearReconnectTimer();
    if (socket) {
      const currentSocket = socket;
      socket = null;
      try {
        currentSocket.close(1000, "Component unmounted");
      } catch {
        // Ignore close errors
      }
    }
    emitStatus("disconnected");
  };

  const reconnectNow = () => {
    if (disposed) return;
    reconnectAttempts = 0;
    consecutiveHandshakeFailures = 0;
    clearReconnectTimer();
    if (socket) {
      const oldSocket = socket;
      socket = null;
      try {
        oldSocket.close(1000, "Manual reconnect");
      } catch {
        // Ignore
      }
    }
    connect();
  };

  return {
    connect,
    disconnect,
    reconnectNow,
    updateInitialSeq,
    getLastSeq: () => lastSeq,
  };
};
