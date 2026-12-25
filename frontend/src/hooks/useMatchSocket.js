import { useCallback, useEffect, useRef, useState } from "react";
import { createMatchWebSocketClient } from "../services/websocketService";
import { getStoredToken } from "../utils/storage";
import { isTokenExpired } from "../utils/formatters";

export function useMatchSocket({
  matchId,
  enabled,
  initialSince = 0,
  onBall,
  onMatchState,
  onChat,
  onLeaderboard,
  onCommentary,
  onGapDetected,
}) {
  const [wsStatus, setWsStatus] = useState("idle");
  const [wsDetail, setWsDetail] = useState(null);
  const clientRef = useRef(null);
  const latestSeqRef = useRef(initialSince);
  const callbacksRef = useRef({
    onBall,
    onMatchState,
    onChat,
    onLeaderboard,
    onCommentary,
    onGapDetected,
  });

  useEffect(() => {
    if (Number.isSafeInteger(initialSince) && initialSince > latestSeqRef.current) {
      latestSeqRef.current = initialSince;
      clientRef.current?.updateInitialSeq(initialSince);
    }
  }, [initialSince]);

  useEffect(() => {
    callbacksRef.current = {
      onBall,
      onMatchState,
      onChat,
      onLeaderboard,
      onCommentary,
      onGapDetected,
    };
  }, [onBall, onMatchState, onChat, onLeaderboard, onCommentary, onGapDetected]);

  useEffect(() => {
    if (!enabled || !matchId) {
      return undefined;
    }

    const client = createMatchWebSocketClient({
      matchId,
      initialSince: latestSeqRef.current,
      getToken: () => {
        const token = getStoredToken();
        if (!token || isTokenExpired(token)) return null;
        return token;
      },
      onStatusChange: (status, detail) => {
        setWsStatus(status);
        setWsDetail(detail || null);
      },
      onBall: (ball) => {
        if (Number.isSafeInteger(ball?.seq) && ball.seq > latestSeqRef.current) {
          latestSeqRef.current = ball.seq;
        }
        callbacksRef.current.onBall?.(ball);
      },
      onMatchState: (state) => callbacksRef.current.onMatchState?.(state),
      onChat: (msg) => callbacksRef.current.onChat?.(msg),
      onLeaderboard: (board) => callbacksRef.current.onLeaderboard?.(board),
      onCommentary: (entry) => callbacksRef.current.onCommentary?.(entry),
      onGapDetected: (seq) => callbacksRef.current.onGapDetected?.(seq),
    });

    clientRef.current = client;
    client.connect();

    return () => {
      client.disconnect();
      clientRef.current = null;
    };
  }, [matchId, enabled]);

  const reconnectNow = useCallback(() => {
    clientRef.current?.reconnectNow();
  }, []);

  const syncSeq = useCallback((seq) => {
    if (Number.isSafeInteger(seq) && seq > latestSeqRef.current) {
      latestSeqRef.current = seq;
      clientRef.current?.updateInitialSeq(seq);
    }
  }, []);

  if (!enabled || !matchId) {
    return {
      wsStatus: enabled ? "idle" : "auth_required",
      wsDetail: enabled ? null : "Sign in to stream live WebSocket updates.",
      reconnectNow,
      syncSeq,
    };
  }

  return { wsStatus, wsDetail, reconnectNow, syncSeq };
}
