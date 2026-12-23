const deliveryEvents = [
  ["wide", 0.025],
  ["no-ball", 0.015],
  ["bye", 0.015],
  ["leg-bye", 0.015],
  ["legal", 0.93]
];

const battingOutcomes = [
  [0, 0.4],
  [1, 0.32],
  [2, 0.08],
  [3, 0.01],
  [4, 0.12],
  [6, 0.045],
  ["wicket", 0.025]
];

const noBallBattingOutcomes = [
  [0, 0.38],
  [1, 0.33],
  [2, 0.09],
  [3, 0.01],
  [4, 0.14],
  [6, 0.05]
];

const extraRunOutcomes = [
  [1, 0.78],
  [2, 0.17],
  [3, 0.04],
  [4, 0.01]
];

const wicketTypes = [
  ["bowled", 0.35],
  ["caught", 0.35],
  ["lbw", 0.17],
  ["stumped", 0.13]
];

const chooseWeighted = (random, outcomes) => {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError("random must return a value between 0 and 1");
  }

  let threshold = 0;
  for (const [outcome, probability] of outcomes) {
    threshold += probability;
    if (value < threshold) {
      return outcome;
    }
  }

  return outcomes[outcomes.length - 1][0];
};

const validateDeliveryContext = ({ matchId, seq, innings, over, ball }) => {
  if (typeof matchId !== "string" || !matchId.trim()) {
    throw new TypeError("matchId is required");
  }

  if (!Number.isSafeInteger(seq) || seq < 1) {
    throw new RangeError("seq must be a positive safe integer");
  }

  if (!Number.isSafeInteger(innings) || innings < 1) {
    throw new RangeError("innings must be a positive safe integer");
  }

  if (!Number.isSafeInteger(over) || over < 0) {
    throw new RangeError("over must be a non-negative safe integer");
  }

  if (!Number.isSafeInteger(ball) || ball < 1) {
    throw new RangeError("ball must be a positive safe integer");
  }
};

export const generateDelivery = ({
  matchId = "demo",
  seq = 1,
  innings = 1,
  over = 0,
  ball = 1,
  batsman = "Demo Batter 1",
  bowler = "Demo Bowler",
  random = Math.random,
  createdAt = new Date()
} = {}) => {
  validateDeliveryContext({ matchId, seq, innings, over, ball });
  if (typeof random !== "function") {
    throw new TypeError("random must be a function");
  }

  const event = chooseWeighted(random, deliveryEvents);
  let runs = 0;
  let extras = 0;
  let extrasType = null;
  let isLegalDelivery = true;
  let isWicket = false;
  let wicketType = null;

  if (event === "wide") {
    extras = 1;
    extrasType = "wide";
    isLegalDelivery = false;
  } else if (event === "no-ball") {
    runs = chooseWeighted(random, noBallBattingOutcomes);
    extras = 1;
    extrasType = "no-ball";
    isLegalDelivery = false;
  } else if (event === "bye" || event === "leg-bye") {
    extras = chooseWeighted(random, extraRunOutcomes);
    extrasType = event;
  } else {
    const outcome = chooseWeighted(random, battingOutcomes);
    if (outcome === "wicket") {
      isWicket = true;
      wicketType = chooseWeighted(random, wicketTypes);
    } else {
      runs = outcome;
    }
  }

  return {
    matchId: matchId.trim().toLowerCase(),
    seq,
    innings,
    over,
    ball,
    batsman,
    bowler,
    runs,
    extras,
    extrasType,
    totalRuns: runs + extras,
    isWicket,
    wicketType,
    isLegalDelivery,
    createdAt
  };
};