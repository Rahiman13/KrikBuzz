import { getMatchBalls } from "../services/matchService.js";
import { createBallEvent } from "./eventBroadcaster.js";
import { connectionManager } from "./connectionManager.js";

export const createReplayService = ({
  loadBalls = getMatchBalls,
  manager = connectionManager
} = {}) => ({
  async subscribe(socket, { matchId, since, user }) {
    const subscription = manager.addConnection(socket, {
      matchId,
      since,
      user
    });

    try {
      const balls = await loadBalls(matchId, String(since));
      const uniqueBalls = new Map();
      for (const ball of balls) {
        if (
          Number.isSafeInteger(ball.seq) &&
          ball.seq > since &&
          ball.matchId === matchId
        ) {
          uniqueBalls.set(ball.seq, ball);
        }
      }

      const orderedBalls = [...uniqueBalls.values()].sort(
        (first, second) => first.seq - second.seq
      );
      for (const ball of orderedBalls) {
        manager.sendReplayBall(subscription, createBallEvent(ball));
      }
      manager.finishReplay(subscription);
      return subscription;
    } catch (error) {
      manager.removeConnection(socket);
      throw error;
    }
  }
});

const replayService = createReplayService();

export const subscribeWithReplay = replayService.subscribe;