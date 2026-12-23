import {
  formatOvers,
  isLegalDelivery,
  isTeamWicket
} from "./scoreCalculator.js";

export const DEFAULT_BATTERS = Object.freeze(
  Array.from({ length: 11 }, (_, index) => `Demo Batter ${index + 1}`)
);

export const DEFAULT_BOWLER = "Demo Bowler";

const calculateCompletedRuns = (delivery) => {
  const completedExtras =
    delivery.extrasType === "bye" || delivery.extrasType === "leg-bye"
      ? delivery.extras || 0
      : 0;

  return (delivery.runs || 0) + completedExtras;
};

export class InningsManager {
  constructor({
    innings = 1,
    runs = 0,
    wickets = 0,
    legalBalls = 0,
    oversLimit = 20,
    batters = DEFAULT_BATTERS,
    striker,
    nonStriker,
    nextBatterIndex,
    bowler = DEFAULT_BOWLER
  } = {}) {
    if (!Number.isSafeInteger(oversLimit) || oversLimit < 1) {
      throw new RangeError("oversLimit must be a positive integer");
    }
    if (!Array.isArray(batters) || batters.length < 2) {
      throw new TypeError("At least two batters are required");
    }

    this.oversLimit = oversLimit;
    this.batters = [...batters];
    this.state = {
      innings,
      runs,
      wickets,
      legalBalls,
      striker: striker || this.batters[0],
      nonStriker: nonStriker || this.batters[1],
      nextBatterIndex: nextBatterIndex ?? 2,
      bowler
    };
  }

  getState() {
    const { runs, wickets, legalBalls } = this.state;
    const runRate =
      legalBalls === 0
        ? 0
        : Number((runs / (legalBalls / 6)).toFixed(2));

    return {
      ...this.state,
      overs: formatOvers(legalBalls),
      runRate,
      inningsComplete: this.isInningsComplete(this.state)
    };
  }

  getDeliveryContext() {
    return {
      innings: this.state.innings,
      over: Math.floor(this.state.legalBalls / 6),
      ball: (this.state.legalBalls % 6) + 1,
      batsman: this.state.striker,
      bowler: this.state.bowler
    };
  }

  isInningsComplete(state = this.state) {
    return (
      state.wickets >= 10 ||
      state.legalBalls >= this.oversLimit * 6
    );
  }

  createNextInningsState(innings = this.state.innings + 1) {
    return {
      innings,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      striker: this.batters[0],
      nonStriker: this.batters[1],
      nextBatterIndex: 2,
      bowler: DEFAULT_BOWLER
    };
  }

  calculateNextState(delivery) {
    const nextState = { ...this.state };
    const totalRuns =
      delivery.totalRuns ?? (delivery.runs || 0) + (delivery.extras || 0);

    nextState.runs += totalRuns;
    if (isTeamWicket(delivery)) {
      nextState.wickets = Math.min(10, nextState.wickets + 1);
    }

    const completedRuns = calculateCompletedRuns(delivery);
    if (completedRuns % 2 === 1) {
      [nextState.striker, nextState.nonStriker] = [
        nextState.nonStriker,
        nextState.striker
      ];
    }

    if (isTeamWicket(delivery)) {
      if (nextState.wickets < 10) {
        nextState.striker =
          this.batters[nextState.nextBatterIndex] || null;
        nextState.nextBatterIndex += 1;
      } else {
        nextState.striker = null;
      }
    }

    const overCompleted =
      isLegalDelivery(delivery) &&
      (nextState.legalBalls + 1) % 6 === 0;
    if (isLegalDelivery(delivery)) {
      nextState.legalBalls += 1;
    }
    if (overCompleted) {
      [nextState.striker, nextState.nonStriker] = [
        nextState.nonStriker,
        nextState.striker
      ];
    }

    return {
      state: nextState,
      overCompleted,
      inningsComplete: this.isInningsComplete(nextState)
    };
  }

  applyDelivery(delivery) {
    const result = this.calculateNextState(delivery);
    this.state = result.state;
    return {
      ...result,
      state: this.getState()
    };
  }

  startNextInnings(innings = this.state.innings + 1) {
    this.state = this.createNextInningsState(innings);
    return this.getState();
  }

  restoreState(state) {
    this.state = { ...state };
    return this.getState();
  }
}