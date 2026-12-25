import Match from "../models/Match.js";
import {
  DEFAULT_BATTERS,
  DEFAULT_BOWLER
} from "../simulator/inningsManager.js";

const demoMatch = {
  matchId: "demo",
  title: "Krikbuzz Live Demo",
  teamA: "Demo XI A",
  teamB: "Demo XI B",
  venue: "Krikbuzz Demo Ground",
  format: "T20",
  metadata: {},
  status: "scheduled",
  currentInnings: 1,
  runs: 0,
  wickets: 0,
  legalBalls: 0,
  lastBallSeq: 0,
  simulationState: {
    striker: DEFAULT_BATTERS[0],
    nonStriker: DEFAULT_BATTERS[1],
    nextBatterIndex: 2,
    currentBowler: DEFAULT_BOWLER,
    oversLimit: 20,
    inningsLimit: 2,
    inningsStatus: "not_started"
  }
};

export const initializeDemoMatch = async () => {
  const timestamp = new Date();

  try {
    await Match.updateOne(
      { matchId: demoMatch.matchId },
      {
        $setOnInsert: {
          ...demoMatch,
          createdAt: timestamp,
          updatedAt: timestamp
        }
      },
      {
        upsert: true,
        setDefaultsOnInsert: true,
        timestamps: false
      }
    );
  } catch (error) {
    if (error.code !== 11000) {
      throw error;
    }

    const existingDemoMatch = await Match.exists({
      matchId: demoMatch.matchId
    });

    if (!existingDemoMatch) {
      throw error;
    }
  }
};
