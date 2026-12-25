import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { WebSocketServer } from "ws";
import { env } from "../config/env.js";
import Match from "../models/Match.js";
import User from "../models/User.js";
import { connectionManager } from "./connectionManager.js";
import { createReplayService } from "./replayService.js";

const WS_PATH = "/ws";
const SUPPORTED_PROTOCOL = "krikbuzz.v1";
const DEFAULT_HEARTBEAT_INTERVAL_MS = 30000;
const MAX_TOKEN_LENGTH = 4096;

let activeWebSocketServer;

const respondToUpgrade = (socket, status, message) => {
  if (socket.destroyed) {
    return;
  }
  const body = JSON.stringify({ error: message });
  socket.end(
    `HTTP/1.1 ${status} ${message}\r\n` +
      "Connection: close\r\n" +
      "Content-Type: application/json\r\n" +
      `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n` +
      body
  );
};

const readSubscriptionRequest = (request) => {
  let url;
  try {
    url = new URL(request.url, "http://localhost");
  } catch {
    return { error: "Malformed WebSocket URL", status: 400 };
  }
  if (url.pathname !== WS_PATH) {
    return { error: "WebSocket endpoint not found", status: 404 };
  }

  const allowedParameters = new Set(["matchId", "since"]);
  for (const key of url.searchParams.keys()) {
    if (!allowedParameters.has(key)) {
      return { error: "Unsupported WebSocket query parameter", status: 400 };
    }
  }
  const matchIds = url.searchParams.getAll("matchId");
  const sinceValues = url.searchParams.getAll("since");
  if (matchIds.length !== 1 || sinceValues.length > 1) {
    return { error: "Invalid WebSocket subscription parameters", status: 400 };
  }

  const matchId = matchIds[0];
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(matchId)) {
    return { error: "Invalid matchId", status: 400 };
  }
  const sinceText = sinceValues[0] ?? "0";
  if (!/^\d+$/.test(sinceText)) {
    return { error: "since must be a non-negative integer", status: 400 };
  }
  const since = Number(sinceText);
  if (!Number.isSafeInteger(since)) {
    return { error: "since must be a non-negative safe integer", status: 400 };
  }

  return { matchId: matchId.toLowerCase(), since };
};

const readBearerToken = (request) => {
  const candidates = [];
  const authorization = request.headers.authorization;
  if (authorization !== undefined) {
    const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);
    if (!match) {
      return { error: true };
    }
    candidates.push(match[1]);
  }

  const protocols = String(
    request.headers["sec-websocket-protocol"] || ""
  )
    .split(",")
    .map((protocol) => protocol.trim())
    .filter(Boolean);
  const tokenProtocols = protocols.filter((protocol) =>
    protocol.startsWith("bearer.")
  );
  if (tokenProtocols.length > 1) {
    return { error: true };
  }
  if (tokenProtocols.length === 1) {
    candidates.push(tokenProtocols[0].slice("bearer.".length));
  }

  if (
    candidates.some(
      (token) =>
        !token ||
        token.length > MAX_TOKEN_LENGTH ||
        !/^[\x21-\x7e]+$/.test(token)
    ) ||
    (candidates.length > 1 && candidates[0] !== candidates[1])
  ) {
    return { error: true };
  }
  return { token: candidates[0] };
};

export const heartbeatTick = (clients) => {
  for (const socket of clients) {
    if (socket.isAlive === false) {
      socket.terminate();
      continue;
    }
    socket.isAlive = false;
    try {
      socket.ping((error) => {
        if (error) {
          socket.terminate();
        }
      });
    } catch {
      socket.terminate();
    }
  }
};

export const createWebSocketServer = (
  server,
  {
    matchModel = Match,
    userModel = User,
    jwtSecret = env.JWT_SECRET,
    manager = connectionManager,
    loadBalls,
    canAcceptConnections = () => true,
    heartbeatIntervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS,
    logError = (error) =>
      console.error(`WebSocket connection failed (${error.name || "Error"})`)
  } = {}
) => {
  if (!server || typeof server.on !== "function") {
    throw new TypeError("An existing HTTP server is required");
  }
  if (!Number.isSafeInteger(heartbeatIntervalMs) || heartbeatIntervalMs < 1) {
    throw new RangeError("heartbeatIntervalMs must be a positive integer");
  }
  if (typeof canAcceptConnections !== "function") {
    throw new TypeError("canAcceptConnections must be a function");
  }

  const replayService = createReplayService({
    ...(loadBalls ? { loadBalls } : {}),
    manager
  });
  const webSocketServer = new WebSocketServer({
    noServer: true,
    maxPayload: 1024,
    perMessageDeflate: false,
    handleProtocols(protocols) {
      return protocols.has(SUPPORTED_PROTOCOL) ? SUPPORTED_PROTOCOL : false;
    }
  });
  let closed = false;

  const reject = (socket, status, message) =>
    respondToUpgrade(socket, status, message);

  const handleUpgrade = async (request, socket, head) => {
    const subscriptionRequest = readSubscriptionRequest(request);
    if (subscriptionRequest.error) {
      reject(socket, subscriptionRequest.status, subscriptionRequest.error);
      return;
    }
    if (!canAcceptConnections()) {
      reject(socket, 503, "WebSocket service temporarily unavailable");
      return;
    }

    const credentials = readBearerToken(request);
    if (credentials.error || !credentials.token) {
      reject(socket, 401, "Authentication required");
      return;
    }

    let payload;
    try {
      payload = jwt.verify(credentials.token, jwtSecret, { algorithms: ["HS256"] });
    } catch {
      reject(socket, 401, "Invalid authentication token");
      return;
    }
    if (
      !payload ||
      typeof payload === "string" ||
      typeof payload.sub !== "string" ||
      !mongoose.isObjectIdOrHexString(payload.sub)
    ) {
      reject(socket, 401, "Invalid authentication token");
      return;
    }

    try {
      const user = await userModel
        .findById(payload.sub)
        .select("_id name role");
      if (!user) {
        reject(socket, 401, "Invalid authentication token");
        return;
      }
      if (!["fan", "admin"].includes(user.role)) {
        reject(socket, 403, "WebSocket access is not allowed");
        return;
      }

      const match = await matchModel
        .findOne({ matchId: subscriptionRequest.matchId })
        .select("lastBallSeq")
        .lean();
      if (!match) {
        reject(socket, 404, "Match not found");
        return;
      }
      if (subscriptionRequest.since > (match.lastBallSeq || 0)) {
        reject(socket, 400, "since cannot exceed the latest ball sequence");
        return;
      }

      webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
        webSocket.user = {
          id: user.id || user._id.toString(),
          name: user.name,
          role: user.role
        };
        webSocket.isAlive = true;
        webSocket.on("pong", () => {
          webSocket.isAlive = true;
        });
        webSocket.on("message", () => {
          webSocket.close(1008, "Use the authenticated HTTP API to send data");
        });
        webSocket.on("close", () => manager.removeConnection(webSocket));
        webSocket.on("error", (error) => {
          manager.removeConnection(webSocket);
          logError(error);
        });
        webSocketServer.emit("connection", webSocket, request);
        replayService
          .subscribe(webSocket, {
            ...subscriptionRequest,
            user: webSocket.user
          })
          .catch((error) => {
            logError(error);
            webSocket.close(1011, "Could not load match history");
          });
      });
    } catch (error) {
      logError(error);
      reject(socket, 503, "WebSocket service temporarily unavailable");
    }
  };

  const onUpgrade = (request, socket, head) => {
    handleUpgrade(request, socket, head).catch((error) => {
      logError(error);
      reject(socket, 500, "WebSocket connection failed");
    });
  };
  server.on("upgrade", onUpgrade);

  const heartbeatTimer = setInterval(
    () => heartbeatTick(webSocketServer.clients),
    heartbeatIntervalMs
  );
  heartbeatTimer.unref?.();

  const close = async () => {
    if (closed) {
      return;
    }
    closed = true;
    clearInterval(heartbeatTimer);
    server.off("upgrade", onUpgrade);
    for (const socket of webSocketServer.clients) {
      manager.removeConnection(socket);
      socket.terminate();
    }
    await new Promise((resolve) => webSocketServer.close(resolve));
  };

  return { close, webSocketServer };
};

export const initializeWebSocketServer = (server, options) => {
  if (activeWebSocketServer) {
    throw new Error("WebSocket server is already initialized");
  }
  activeWebSocketServer = createWebSocketServer(server, options);
  return activeWebSocketServer;
};

export const closeWebSocketServer = async () => {
  const active = activeWebSocketServer;
  activeWebSocketServer = undefined;
  if (active) {
    await active.close();
  }
};