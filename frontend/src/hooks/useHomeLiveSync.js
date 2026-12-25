import { useEffect, useMemo, useRef } from "react";
import { createMatchWebSocketClient } from "../services/websocketService";
import { getStoredToken } from "../utils/storage";
import { getTeamsForInnings, isTokenExpired } from "../utils/formatters";

const MAX_CONCURRENT_HOME_SOCKETS = 6;

const NON_TEAM_WICKET_TYPES = new Set([
  "retired hurt",
  "retired ill",
  "absent hurt",
  "absent ill",
]);

const isCountedWicket = (ball) => {
  if (!ball?.isWicket) return false;
  const wType = ball.wicketType?.trim().toLowerCase();
  return !wType || !NON_TEAM_WICKET_TYPES.has(wType);
};

const isLegal = (ball) =>
  ball?.isLegalDelivery !== false &&
  ball?.extrasType !== "wide" &&
  ball?.extrasType !== "no-ball";

export const applyBallToMatchSummary = (match, ball) => {
  if (!match || !ball) return match;
  if (match.status === "completed" || match.status === "archived") {
    return match;
  }

  const prevSeq = match.lastBallSeq ?? 0;
  if (Number.isSafeInteger(ball.seq) && ball.seq <= prevSeq) {
    return match;
  }

  const ballInnings = Number.isSafeInteger(ball.innings) && ball.innings >= 1 ? ball.innings : match.currentInnings || 1;
  const inningsChanged = ballInnings > (match.currentInnings || 1);
  const deltaRuns = Number.isFinite(ball.totalRuns)
    ? ball.totalRuns
    : (ball.runs || 0) + (ball.extras || 0);
  const deltaWkts = isCountedWicket(ball) ? 1 : 0;
  const deltaLegal = isLegal(ball) ? 1 : 0;

  const baseRuns = inningsChanged ? 0 : match.runs || 0;
  const baseWkts = inningsChanged ? 0 : match.wickets || 0;
  const baseLegal = inningsChanged ? 0 : match.legalBalls || 0;

  const nextMatchBase = {
    ...match,
    currentInnings: ballInnings,
    // Clear stale batting/bowling team labels when innings rolls forward so getTeamsForInnings computes fresh ones
    battingTeam: inningsChanged ? null : match.battingTeam,
    bowlingTeam: inningsChanged ? null : match.bowlingTeam,
  };
  const { battingTeam, bowlingTeam } = getTeamsForInnings(nextMatchBase, ballInnings);

  return {
    ...nextMatchBase,
    status:
      match.status === "scheduled" || match.status === "paused"
        ? "live"
        : match.status,
    battingTeam,
    bowlingTeam,
    runs: baseRuns + deltaRuns,
    wickets: Math.min(10, baseWkts + deltaWkts),
    legalBalls: baseLegal + deltaLegal,
    lastBallSeq: Number.isSafeInteger(ball.seq) ? ball.seq : prevSeq,
    updatedAt: ball.createdAt || new Date().toISOString(),
  };
};

export const applyMatchStateToSummary = (match, stateEvent) => {
  if (!match || !stateEvent?.event) return match;
  const nextInnings = Number.isSafeInteger(stateEvent.currentInnings)
    ? stateEvent.currentInnings
    : match.currentInnings || 1;
  const inningsChanged = nextInnings !== (match.currentInnings || 1);

  const nextBase = {
    ...match,
    ...(typeof stateEvent.status === "string" ? { status: stateEvent.status } : {}),
    currentInnings: nextInnings,
    battingTeam: inningsChanged ? null : match.battingTeam,
    bowlingTeam: inningsChanged ? null : match.bowlingTeam,
    ...(Number.isSafeInteger(stateEvent.runs) ? { runs: stateEvent.runs } : {}),
    ...(Number.isSafeInteger(stateEvent.wickets) ? { wickets: stateEvent.wickets } : {}),
    ...(Number.isSafeInteger(stateEvent.legalBalls) ? { legalBalls: stateEvent.legalBalls } : {}),
    ...(Number.isSafeInteger(stateEvent.target) ? { target: stateEvent.target } : {}),
    ...(stateEvent.result ? { result: stateEvent.result } : {}),
    ...(stateEvent.followOn
      ? {
          testState: {
            ...(match.testState || {}),
            followOn: stateEvent.followOn,
          },
        }
      : {}),
    ...(stateEvent.declaration
      ? {
          testState: {
            ...(match.testState || {}),
            declarations: [
              ...(Array.isArray(match.testState?.declarations)
                ? match.testState.declarations.filter(
                    (d) => d.innings !== stateEvent.declaration.innings
                  )
                : []),
              stateEvent.declaration,
            ],
          },
        }
      : {}),
  };
  const { battingTeam, bowlingTeam } = getTeamsForInnings(nextBase, nextInnings);
  return {
    ...nextBase,
    battingTeam,
    bowlingTeam,
    updatedAt: stateEvent.timestamp || new Date().toISOString(),
  };
};

/**
 * Maintains one lightweight WebSocket subscription per active (live/paused) match on Home
 * by reusing createMatchWebSocketClient. Falls back cleanly to REST sync when guests browse.
 */
export function useHomeLiveSync({
  matches,
  enabled = true,
  onBallUpdate,
  onMatchStateUpdate,
  onSyncNeeded,
}) {
  const clientsRef = useRef(new Map());
  const wasReconnectingRef = useRef(new Set());
  const callbacksRef = useRef({ onBallUpdate, onMatchStateUpdate, onSyncNeeded });

  useEffect(() => {
    callbacksRef.current = { onBallUpdate, onMatchStateUpdate, onSyncNeeded };
  }, [onBallUpdate, onMatchStateUpdate, onSyncNeeded]);

  const activeTargets = useMemo(() => {
    if (!enabled || !Array.isArray(matches)) return [];
    const active = matches
      .filter((m) => m && (m.status === "live" || m.status === "paused"))
      .slice(0, MAX_CONCURRENT_HOME_SOCKETS);
    return active.map((m) => ({
      matchId: m.matchId,
      lastBallSeq: Number.isSafeInteger(m.lastBallSeq) ? m.lastBallSeq : 0,
    }));
  }, [matches, enabled]);

  const activeKey = activeTargets.map((t) => t.matchId).join(",");

  useEffect(() => {
    const clients = clientsRef.current;
    const reconnecting = wasReconnectingRef.current;
    const token = getStoredToken();
    const hasValidAuth = Boolean(enabled && token && !isTokenExpired(token));

    if (!hasValidAuth) {
      for (const [, client] of clients) {
        client.disconnect();
      }
      clients.clear();
      reconnecting.clear();
      return undefined;
    }

    const desiredIds = new Set(activeTargets.map((t) => t.matchId));

    // Tear down sockets for matches that are no longer active
    for (const [id, client] of clients) {
      if (!desiredIds.has(id)) {
        client.disconnect();
        clients.delete(id);
        reconnecting.delete(id);
      }
    }

    // Create at most one socket per active match
    for (const target of activeTargets) {
      if (clients.has(target.matchId)) {
        clients.get(target.matchId).updateInitialSeq(target.lastBallSeq);
        continue;
      }

      const client = createMatchWebSocketClient({
        matchId: target.matchId,
        initialSince: target.lastBallSeq,
        getToken: () => {
          const current = getStoredToken();
          if (!current || isTokenExpired(current)) return null;
          return current;
        },
        onStatusChange: (status) => {
          if (status === "reconnecting") {
            reconnecting.add(target.matchId);
          } else if (status === "connected" && reconnecting.has(target.matchId)) {
            reconnecting.delete(target.matchId);
            callbacksRef.current.onSyncNeeded?.();
          }
        },
        onBall: (ball) => {
          callbacksRef.current.onBallUpdate?.(target.matchId, ball);
        },
        onMatchState: (stateEvent) => {
          callbacksRef.current.onMatchStateUpdate?.(target.matchId, stateEvent);
          if (
            stateEvent?.event === "innings_completed" ||
            stateEvent?.event === "innings_declared" ||
            stateEvent?.event === "follow_on_available" ||
            stateEvent?.event === "follow_on_decided" ||
            stateEvent?.event === "innings_started" ||
            stateEvent?.event === "match_completed" ||
            stateEvent?.event === "result_available" ||
            stateEvent?.event === "status_changed"
          ) {
            callbacksRef.current.onSyncNeeded?.();
          }
        },
        onGapDetected: () => {
          callbacksRef.current.onSyncNeeded?.();
        },
      });

      clients.set(target.matchId, client);
      client.connect();
    }

    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, enabled]);

  // Disconnect all sockets cleanly when Home unmounts
  useEffect(() => {
    const clients = clientsRef.current;
    const reconnecting = wasReconnectingRef.current;
    return () => {
      for (const [, client] of clients) {
        client.disconnect();
      }
      clients.clear();
      reconnecting.clear();
    };
  }, []);
}
