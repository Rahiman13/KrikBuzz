import { connectionManager } from "./connectionManager.js";

const RECENT_BALL_SEQUENCE_LIMIT = 2048;
const MAX_TRACKED_MATCHES = 256;
const validMatchId = (matchId) =>
  typeof matchId === "string" &&
  /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(matchId);
const isNonNegativeInteger = (value) =>
  Number.isSafeInteger(value) && value >= 0;
const isDateOrString = (value) =>
  value instanceof Date ||
  (typeof value === "string" && Number.isFinite(Date.parse(value)));

const safeTimestamp = (value) =>
  isDateOrString(value) ? value : undefined;

export const createBallEvent = (ball) => {
  const matchId = ball?.matchId;
  const seq = ball?.seq;
  const data = {
    innings: ball?.innings,
    over: ball?.over,
    ball: ball?.ball,
    batsman: ball?.batsman,
    bowler: ball?.bowler,
    runs: ball?.runs,
    extras: ball?.extras,
    extrasType: ball?.extrasType ?? null,
    totalRuns: ball?.totalRuns,
    isWicket: ball?.isWicket,
    wicketType: ball?.wicketType ?? null,
    isLegalDelivery: ball?.isLegalDelivery
  };
  const integerFields = [
    data.innings,
    data.over,
    data.ball,
    data.runs,
    data.extras,
    data.totalRuns
  ];

  if (
    !validMatchId(matchId) ||
    !Number.isSafeInteger(seq) ||
    seq < 1 ||
    !integerFields.every(isNonNegativeInteger) ||
    data.innings < 1 ||
    data.ball < 1 ||
    typeof data.batsman !== "string" ||
    typeof data.bowler !== "string" ||
    typeof data.isWicket !== "boolean" ||
    typeof data.isLegalDelivery !== "boolean" ||
    (data.extrasType !== null &&
      !["wide", "no-ball", "bye", "leg-bye"].includes(data.extrasType)) ||
    (data.wicketType !== null && typeof data.wicketType !== "string")
  ) {
    throw new TypeError("Invalid persisted ball event");
  }

  const createdAt = safeTimestamp(ball.createdAt);
  if (createdAt !== undefined) {
    data.createdAt = createdAt;
  }
  return { type: "ball", seq, matchId, data };
};

const validateChatMessage = (message) => {
  if (
    !validMatchId(message?.matchId) ||
    typeof message.id !== "string" ||
    !message.id ||
    typeof message.user?.name !== "string" ||
    !message.user.name.trim() ||
    typeof message.text !== "string" ||
    !message.text.trim() ||
    message.text.length > 500 ||
    !isDateOrString(message.createdAt)
  ) {
    throw new TypeError("Invalid approved chat message event");
  }
  return {
    type: "chat",
    matchId: message.matchId,
    data: {
      messageId: message.id,
      user: { name: message.user.name },
      text: message.text,
      createdAt: message.createdAt
    }
  };
};

const validateLeaderboard = (matchId, leaderboard) => {
  if (
    !validMatchId(matchId) ||
    !Array.isArray(leaderboard) ||
    leaderboard.some(
      (entry) =>
        !Number.isSafeInteger(entry?.rank) ||
        entry.rank < 1 ||
        typeof entry.user?.name !== "string" ||
        !Number.isSafeInteger(entry.totalPoints) ||
        !Number.isSafeInteger(entry.predictionsCount) ||
        entry.predictionsCount < 0
    )
  ) {
    throw new TypeError("Invalid leaderboard event");
  }
  return { type: "leaderboard", matchId, data: leaderboard };
};

const validateCommentary = (commentary) => {
  if (
    !validMatchId(commentary?.matchId) ||
    !Number.isSafeInteger(commentary.ballSeq) ||
    commentary.ballSeq < 1 ||
    !Number.isSafeInteger(commentary.innings) ||
    commentary.innings < 1 ||
    !Number.isSafeInteger(commentary.over) ||
    commentary.over < 1 ||
    !Number.isSafeInteger(commentary.ball) ||
    commentary.ball < 1 ||
    typeof commentary.text !== "string" ||
    !commentary.text.trim() ||
    commentary.text.length > 280
  ) {
    throw new TypeError("Invalid persisted commentary event");
  }
  const data = {
    ballSeq: commentary.ballSeq,
    innings: commentary.innings,
    over: commentary.over,
    ball: commentary.ball,
    text: commentary.text
  };
  const createdAt = safeTimestamp(commentary.createdAt);
  if (createdAt !== undefined) {
    data.createdAt = createdAt;
  }
  return {
    type: "commentary",
    matchId: commentary.matchId,
    ballSeq: commentary.ballSeq,
    data
  };
};

const MATCH_STATE_EVENTS = new Set([
  "over_completed",
  "innings_completed",
  "innings_declared",
  "innings_break",
  "follow_on_available",
  "follow_on_decided",
  "innings_started",
  "target_updated",
  "status_changed",
  "match_completed",
  "result_available"
]);

const validateMatchState = (payload) => {
  const matchId = payload?.matchId;
  const eventName = payload?.event;
  if (!validMatchId(matchId) || !MATCH_STATE_EVENTS.has(eventName)) {
    throw new TypeError("Invalid match_state event");
  }
  const data = {
    event: eventName,
    ...(typeof payload.status === "string" ? { status: payload.status } : {}),
    ...(Number.isSafeInteger(payload.currentInnings) ? { currentInnings: payload.currentInnings } : {}),
    ...(isNonNegativeInteger(payload.runs) ? { runs: payload.runs } : {}),
    ...(isNonNegativeInteger(payload.wickets) ? { wickets: payload.wickets } : {}),
    ...(isNonNegativeInteger(payload.legalBalls) ? { legalBalls: payload.legalBalls } : {}),
    ...(typeof payload.overs === "string" ? { overs: payload.overs } : {}),
    ...(Number.isSafeInteger(payload.target) && payload.target >= 1 ? { target: payload.target } : {}),
    ...(payload.result && typeof payload.result === "object" ? { result: payload.result } : {}),
    ...(payload.declaration && typeof payload.declaration === "object"
      ? { declaration: payload.declaration }
      : {}),
    ...(payload.followOn && typeof payload.followOn === "object"
      ? { followOn: payload.followOn }
      : {}),
    ...(payload.simulationState && typeof payload.simulationState === "object"
      ? { simulationState: payload.simulationState }
      : {}),
    timestamp: safeTimestamp(payload.timestamp) || new Date().toISOString()
  };
  return { type: "match_state", matchId, data };
};

export const createEventBroadcaster = ({
  manager = connectionManager,
  schedule = (callback) => setImmediate(callback),
  logError = (error) =>
    console.error(`WebSocket broadcast failed (${error.name || "Error"})`)
} = {}) => {
  const queue = [];
  const seenBallSequences = new Map();
  const idleWaiters = new Set();
  let drainScheduled = false;
  let draining = false;
  let publishEvent = (event) => manager.broadcast(event);

  const resolveIdleWaiters = () => {
    if (drainScheduled || draining || queue.length > 0) {
      return;
    }
    for (const resolve of idleWaiters) {
      resolve();
    }
    idleWaiters.clear();
  };

  const rememberBallSequence = (matchId, seq) => {
    let remembered = seenBallSequences.get(matchId);
    if (!remembered) {
      if (seenBallSequences.size >= MAX_TRACKED_MATCHES) {
        seenBallSequences.delete(seenBallSequences.keys().next().value);
      }
      remembered = { values: new Set(), order: [] };
      seenBallSequences.set(matchId, remembered);
    }
    if (remembered.values.has(seq)) {
      return false;
    }
    remembered.values.add(seq);
    remembered.order.push(seq);
    while (remembered.order.length > RECENT_BALL_SEQUENCE_LIMIT) {
      remembered.values.delete(remembered.order.shift());
    }
    return true;
  };

  const drain = () => {
    drainScheduled = false;
    draining = true;
    while (queue.length > 0) {
      const event = queue.shift();
      if (
        event.type === "ball" &&
        !rememberBallSequence(event.matchId, event.seq)
      ) {
        continue;
      }
      try {
        publishEvent(event);
      } catch (error) {
        logError(error);
      }
    }
    draining = false;
    resolveIdleWaiters();
  };

  const enqueue = (event) => {
    queue.push(event);
    if (!drainScheduled) {
      drainScheduled = true;
      schedule(drain);
    }
  };

  return {
    publishBall: (ball) => enqueue(createBallEvent(ball)),
    publishMatchState: (payload) => enqueue(validateMatchState(payload)),
    publishChat: (message) => enqueue(validateChatMessage(message)),
    publishCommentary: (commentary) =>
      enqueue(validateCommentary(commentary)),
    publishLeaderboard: (matchId, leaderboard) =>
      enqueue(validateLeaderboard(matchId, leaderboard)),
    broadcastLocal: (event) => manager.broadcast(event),
    flush: () =>
      drainScheduled || draining || queue.length > 0
        ? new Promise((resolve) => idleWaiters.add(resolve))
        : Promise.resolve(),
    setTransport: (transport) => {
      if (transport === null || transport === undefined) {
        publishEvent = (event) => manager.broadcast(event);
        return;
      }
      if (typeof transport.publish !== "function") {
        throw new TypeError("Event transport must provide a publish function");
      }
      publishEvent = (event) => transport.publish(event);
    }
  };
};

const eventBroadcaster = createEventBroadcaster();

export const publishBallEvent = eventBroadcaster.publishBall;
export const publishMatchStateEvent = eventBroadcaster.publishMatchState;
export const publishChatMessageEvent = eventBroadcaster.publishChat;
export const publishCommentaryEvent = eventBroadcaster.publishCommentary;
export const publishLeaderboardEvent = eventBroadcaster.publishLeaderboard;
export const broadcastLocalEvent = eventBroadcaster.broadcastLocal;
export const flushEventBroadcaster = eventBroadcaster.flush;
export const setEventTransport = eventBroadcaster.setTransport;