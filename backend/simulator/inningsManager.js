import {
  formatOvers,
  isLegalDelivery,
  isTeamWicket
} from "./scoreCalculator.js";

export const DEFAULT_BATTERS = Object.freeze(
  Array.from({ length: 11 }, (_, index) => `Demo Batter ${index + 1}`)
);

export const DEFAULT_BOWLER = "Demo Bowler";

export const DEFAULT_BOWLERS_INNINGS_1 = Object.freeze([
  DEFAULT_BOWLER,
  "Demo Bowler 2",
  "Demo Bowler 3",
  "Demo Bowler 4",
  "Demo Bowler 5"
]);

export const DEFAULT_BOWLERS_INNINGS_2 = Object.freeze([
  "Demo Bowler 6",
  "Demo Bowler 7",
  "Demo Bowler 8",
  "Demo Bowler 9",
  "Demo Bowler 10"
]);

export const getDefaultBowlersForInnings = (innings = 1) =>
  innings % 2 === 1 ? DEFAULT_BOWLERS_INNINGS_1 : DEFAULT_BOWLERS_INNINGS_2;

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
    bowler = DEFAULT_BOWLER,
    bowlers = null,
    target = null
  } = {}) {
    if (!Number.isSafeInteger(oversLimit) || oversLimit < 1) {
      throw new RangeError("oversLimit must be a positive integer");
    }
    if (!Array.isArray(batters) || batters.length < 2) {
      throw new TypeError("At least two batters are required");
    }

    this.oversLimit = oversLimit;
    this.batters = [...batters];
    this.bowlers =
      Array.isArray(bowlers) && bowlers.length > 0 ? [...bowlers] : null;
    this.initialInningsParity = innings % 2;
    this.target = Number.isSafeInteger(target) && target >= 1 ? target : null;
    this.declared = false;
    this.state = {
      innings,
      runs,
      wickets,
      legalBalls,
      striker: striker || this.batters[0],
      nonStriker: nonStriker || this.batters[1],
      nextBatterIndex: nextBatterIndex ?? 2,
      bowler: bowler || (this.bowlers ? this.bowlers[0] : DEFAULT_BOWLER)
    };
  }

  getBowlerPoolForInnings(innings) {
    if (!this.bowlers) {
      return null;
    }
    const isInitialParity = innings % 2 === this.initialInningsParity;
    return isInitialParity ? this.bowlers : getDefaultBowlersForInnings(innings);
  }

  pickNextBowler(currentBowler, innings = this.state.innings) {
    const pool = this.getBowlerPoolForInnings(innings);
    if (!pool || pool.length <= 1) {
      return currentBowler;
    }
    const currentIndex = pool.indexOf(currentBowler);
    return pool[(currentIndex + 1) % pool.length];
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
      this.declared === true ||
      state.wickets >= 10 ||
      state.legalBalls >= this.oversLimit * 6 ||
      (this.target !== null && state.runs >= this.target)
    );
  }

  declareInnings() {
    this.declared = true;
    return this.getState();
  }

  setTarget(target) {
    this.target = Number.isSafeInteger(target) && target >= 1 ? target : null;
  }

  createNextInningsState(innings = this.state.innings + 1, { nextBowlers = null } = {}) {
    const nextPool =
      Array.isArray(nextBowlers) && nextBowlers.length > 0
        ? nextBowlers
        : this.getBowlerPoolForInnings(innings);
    return {
      innings,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      striker: this.batters[0],
      nonStriker: this.batters[1],
      nextBatterIndex: 2,
      bowler: nextPool ? nextPool[0] : DEFAULT_BOWLER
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
      nextState.bowler = this.pickNextBowler(
        nextState.bowler,
        nextState.innings
      );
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

  startNextInnings(innings = this.state.innings + 1, options = {}) {
    this.declared = false;
    this.state = this.createNextInningsState(innings, options);
    return this.getState();
  }

  restoreState(state) {
    this.state = { ...state };
    return this.getState();
  }
}