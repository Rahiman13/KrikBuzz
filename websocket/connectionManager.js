const OPEN = 1;
const MAX_BUFFERED_BYTES = 1024 * 1024;
const MAX_EVENT_BYTES = 256 * 1024;
const MAX_REPLAY_BUFFERED_EVENTS = 10000;

const isValidSequence = (sequence) =>
  Number.isSafeInteger(sequence) && sequence >= 0;

export const createConnectionManager = ({
  maxBufferedBytes = MAX_BUFFERED_BYTES,
  maxEventBytes = MAX_EVENT_BYTES,
  maxReplayBufferedEvents = MAX_REPLAY_BUFFERED_EVENTS
} = {}) => {
  if (
    !Number.isSafeInteger(maxBufferedBytes) ||
    maxBufferedBytes < 1 ||
    !Number.isSafeInteger(maxEventBytes) ||
    maxEventBytes < 1 ||
    !Number.isSafeInteger(maxReplayBufferedEvents) ||
    maxReplayBufferedEvents < 1
  ) {
    throw new RangeError("WebSocket buffer limits must be positive integers");
  }

  const subscriptionsByMatch = new Map();
  const subscriptionsBySocket = new Map();

  const removeConnection = (socket) => {
    const subscription = subscriptionsBySocket.get(socket);
    if (!subscription) {
      return false;
    }

    subscriptionsBySocket.delete(socket);
    const matchSubscriptions = subscriptionsByMatch.get(
      subscription.matchId
    );
    matchSubscriptions?.delete(socket);
    if (matchSubscriptions?.size === 0) {
      subscriptionsByMatch.delete(subscription.matchId);
    }
    return true;
  };

  const sendEvent = (subscription, event, serialized) => {
    const { socket } = subscription;
    if (
      subscription.closing ||
      socket.readyState !== OPEN ||
      socket.bufferedAmount > maxBufferedBytes
    ) {
      if (!subscription.closing && socket.readyState === OPEN) {
        subscription.closing = true;
        socket.close(1013, "Connection cannot keep up");
      }
      return false;
    }
    if (Buffer.byteLength(serialized, "utf8") > maxEventBytes) {
      subscription.closing = true;
      socket.close(1009, "Event is too large");
      return false;
    }

    try {
      socket.send(serialized, (error) => {
        if (error) {
          socket.terminate();
        }
      });
    } catch {
      socket.terminate();
      return false;
    }

    if (event.type === "ball") {
      subscription.lastSentSeq = event.seq;
    }
    return true;
  };

  const send = (subscription, event) => {
    let serialized;
    try {
      serialized = JSON.stringify(event);
    } catch {
      return false;
    }
    if (serialized === undefined) {
      return false;
    }
    return sendEvent(subscription, event, serialized);
  };

  const sendBall = (subscription, event) => {
    if (subscription.closing || event.seq <= subscription.lastSentSeq) {
      return false;
    }
    if (event.seq !== subscription.lastSentSeq + 1) {
      subscription.closing = true;
      try {
        subscription.socket.close(
          1012,
          "Ball sequence gap; reconnect to replay match events"
        );
      } catch {
        subscription.socket.terminate();
      }
      return false;
    }
    return send(subscription, event);
  };

  const addConnection = (socket, { matchId, since, user }) => {
    if (typeof matchId !== "string" || !matchId) {
      throw new TypeError("A matchId is required for a subscription");
    }
    if (!isValidSequence(since)) {
      throw new TypeError("since must be a non-negative safe integer");
    }

    const subscription = {
      socket,
      matchId,
      user,
      lastSentSeq: since,
      replaying: true,
      closing: false,
      bufferedBalls: new Map(),
      bufferedEvents: []
    };
    let matchSubscriptions = subscriptionsByMatch.get(matchId);
    if (!matchSubscriptions) {
      matchSubscriptions = new Map();
      subscriptionsByMatch.set(matchId, matchSubscriptions);
    }
    matchSubscriptions.set(socket, subscription);
    subscriptionsBySocket.set(socket, subscription);
    return subscription;
  };

  const sendReplayBall = (subscription, event) => {
    if (
      !subscriptionsBySocket.has(subscription.socket) ||
      event?.type !== "ball" ||
      !isValidSequence(event.seq)
    ) {
      return false;
    }
    return sendBall(subscription, event);
  };

  const finishReplay = (subscription) => {
    if (!subscriptionsBySocket.has(subscription.socket)) {
      return;
    }

    subscription.replaying = false;
    const balls = [...subscription.bufferedBalls.values()].sort(
      (first, second) => first.seq - second.seq
    );
    const otherEvents = subscription.bufferedEvents;
    subscription.bufferedBalls.clear();
    subscription.bufferedEvents = [];

    for (const event of balls) {
      if (event.seq > subscription.lastSentSeq) {
        sendBall(subscription, event);
      }
    }
    for (const event of otherEvents) {
      send(subscription, event);
    }
  };

  const broadcast = (event) => {
    const matchSubscriptions = subscriptionsByMatch.get(event.matchId);
    if (!matchSubscriptions) {
      return 0;
    }

    let delivered = 0;
    for (const subscription of matchSubscriptions.values()) {
      if (subscription.replaying) {
        if (subscription.closing) {
          continue;
        }
        if (event.type === "ball") {
          if (event.seq > subscription.lastSentSeq) {
            if (
              !subscription.bufferedBalls.has(event.seq) &&
              subscription.bufferedBalls.size +
                subscription.bufferedEvents.length >=
                maxReplayBufferedEvents
            ) {
              subscription.closing = true;
              subscription.socket.close(1013, "Replay buffer exceeded");
              continue;
            }
            subscription.bufferedBalls.set(event.seq, event);
          }
        } else {
          if (
            subscription.bufferedBalls.size +
              subscription.bufferedEvents.length >=
            maxReplayBufferedEvents
          ) {
            subscription.closing = true;
            subscription.socket.close(1013, "Replay buffer exceeded");
            continue;
          }
          subscription.bufferedEvents.push(event);
        }
        continue;
      }

      if (event.type === "ball") {
        if (!isValidSequence(event.seq) || event.seq <= subscription.lastSentSeq) {
          continue;
        }
        if (sendBall(subscription, event)) {
          delivered += 1;
        }
        continue;
      }

      if (send(subscription, event)) {
        delivered += 1;
      }
    }
    return delivered;
  };

  const closeAll = (code = 1001, reason = "Server shutting down") => {
    for (const socket of subscriptionsBySocket.keys()) {
      try {
        socket.close(code, reason);
      } catch {
        socket.terminate();
      }
      removeConnection(socket);
    }
  };

  return {
    addConnection,
    broadcast,
    closeAll,
    finishReplay,
    getConnectionCount: (matchId) =>
      subscriptionsByMatch.get(matchId)?.size || 0,
    getSubscription: (socket) => subscriptionsBySocket.get(socket),
    removeConnection,
    sendReplayBall
  };
};

export const connectionManager = createConnectionManager();