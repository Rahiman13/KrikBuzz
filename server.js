import { createServer } from "node:http";
import mongoose from "mongoose";
import app from "./app.js";
import connectDB from "./config/db.js";
import { env, validateEnv } from "./config/env.js";
import { initializeDemoMatch } from "./services/demoMatchInitializer.js";
import {
  startCommentaryProcessing,
  stopCommentaryProcessing,
  waitForCommentaryQueue
} from "./services/ai/commentaryService.js";
import {
  startSimulation,
  stopSimulation
} from "./simulator/simulationManager.js";
import {
  closeWebSocketServer,
  initializeWebSocketServer
} from "./websocket/websocketServer.js";
import {
  broadcastLocalEvent,
  flushEventBroadcaster,
  setEventTransport
} from "./websocket/eventBroadcaster.js";
import { createRedisEventTransport } from "./websocket/redisEventTransport.js";
import { configureDistributedRateLimitStore } from "./services/distributedRateLimitService.js";

let server;
let shutdownPromise;
let redisEventTransport;

const closeHttpServer = () =>
  new Promise((resolve, reject) => {
    if (!server?.listening) {
      resolve();
      return;
    }

    server.close((error) => (error ? reject(error) : resolve()));
  });

const shutdown = async (signal) => {
  if (shutdownPromise) {
    return shutdownPromise;
  }

  shutdownPromise = (async () => {
    console.log(`Shutting down Krikbuzz backend (${signal})`);
    await closeWebSocketServer();
    await stopSimulation();
    await closeHttpServer();
    await stopCommentaryProcessing();
    await waitForCommentaryQueue();
    await flushEventBroadcaster();
    if (redisEventTransport) {
      await redisEventTransport.close();
      redisEventTransport = undefined;
      setEventTransport(null);
      configureDistributedRateLimitStore(null);
    }
    await mongoose.disconnect();
  })();

  return shutdownPromise;
};

const handleShutdownSignal = (signal) => {
  shutdown(signal).catch((error) => {
    console.error(`Graceful shutdown failed: ${error.name}`);
    process.exitCode = 1;
  });
};

process.once("SIGINT", () => handleShutdownSignal("SIGINT"));
process.once("SIGTERM", () => handleShutdownSignal("SIGTERM"));

const startServer = async () => {
  try {
    validateEnv();
    await connectDB();
    await initializeDemoMatch();
    if (env.REDIS_URL) {
      redisEventTransport = createRedisEventTransport({
        redisUrl: env.REDIS_URL,
        onEvent: broadcastLocalEvent
      });
      await redisEventTransport.start();
      setEventTransport(redisEventTransport);
      configureDistributedRateLimitStore(redisEventTransport);
    }
    startCommentaryProcessing();
    await startSimulation();

    server = createServer(app);
    server.on("error", (error) => {
      console.error(`Server failed to start: ${error.message}`);
      process.exitCode = 1;
      handleShutdownSignal("server error");
    });
    server.on("close", () => {
      stopSimulation().catch((error) => {
        console.error(`Simulation shutdown failed: ${error.name}`);
        process.exitCode = 1;
      });
    });
    initializeWebSocketServer(server, {
      canAcceptConnections: () =>
        !redisEventTransport || redisEventTransport.isReady
    });
    server.listen(env.PORT, () => {
      console.log(`Krikbuzz backend running on port ${env.PORT}`);
    });
  } catch (error) {
    console.error(
      error.name === "RedisEventTransportError"
        ? error.message
        : `Server startup failed: ${error.name}`
    );
    process.exitCode = 1;
    await closeWebSocketServer();
    await stopSimulation();
    await stopCommentaryProcessing();
    await waitForCommentaryQueue();
    await flushEventBroadcaster();
    if (redisEventTransport) {
      await redisEventTransport.close();
      redisEventTransport = undefined;
      setEventTransport(null);
      configureDistributedRateLimitStore(null);
    }
    await mongoose.disconnect();
  }
};

startServer();