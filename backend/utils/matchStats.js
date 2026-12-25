import {
  formatOvers,
  isLegalDelivery,
  isTeamWicket
} from "../simulator/scoreCalculator.js";

const NON_BOWLER_WICKET_TYPES = new Set([
  "run out",
  "obstructing the field",
  "handled the ball",
  "hit the ball twice",
  "timed out",
  "retired out",
  "retired hurt",
  "retired ill",
  "absent hurt",
  "absent ill"
]);

const deliveryTotalRuns = (delivery) => {
  if (Number.isSafeInteger(delivery?.totalRuns) && delivery.totalRuns >= 0) {
    return delivery.totalRuns;
  }
  const runs = Number.isSafeInteger(delivery?.runs) ? delivery.runs : 0;
  const extras = Number.isSafeInteger(delivery?.extras) ? delivery.extras : 0;
  return runs + extras;
};

const bowlerConcededRuns = (delivery) => {
  if (delivery?.extrasType === "bye" || delivery?.extrasType === "leg-bye") {
    return 0;
  }
  return deliveryTotalRuns(delivery);
};

export const isBowlerCreditedWicket = (delivery) => {
  if (!delivery?.isWicket) {
    return false;
  }
  const wicketType = delivery.wicketType?.trim().toLowerCase();
  if (!wicketType) {
    return true;
  }
  return !NON_BOWLER_WICKET_TYPES.has(wicketType);
};

export const computeInningsSummaries = (balls = []) => {
  const byInnings = new Map();

  for (const ball of balls) {
    const innings = Number.isSafeInteger(ball?.innings) && ball.innings >= 1
      ? ball.innings
      : 1;
    let entry = byInnings.get(innings);
    if (!entry) {
      entry = {
        innings,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        extras: 0
      };
      byInnings.set(innings, entry);
    }

    entry.runs += deliveryTotalRuns(ball);
    entry.extras += Number.isSafeInteger(ball?.extras) ? ball.extras : 0;
    if (isTeamWicket(ball)) {
      entry.wickets = Math.min(10, entry.wickets + 1);
    }
    if (isLegalDelivery(ball)) {
      entry.legalBalls += 1;
    }
  }

  return [...byInnings.values()]
    .sort((a, b) => a.innings - b.innings)
    .map((entry) => ({
      ...entry,
      overs: formatOvers(entry.legalBalls),
      runRate:
        entry.legalBalls === 0
          ? 0
          : Number((entry.runs / (entry.legalBalls / 6)).toFixed(2))
    }));
};

export const computeBattingFiguresByInnings = (balls = []) => {
  const inningsMap = new Map();

  for (const ball of balls) {
    const batterName =
      typeof ball?.batsman === "string" && ball.batsman.trim()
        ? ball.batsman.trim()
        : null;
    if (!batterName) {
      continue;
    }

    const innings = Number.isSafeInteger(ball?.innings) && ball.innings >= 1
      ? ball.innings
      : 1;
    if (!inningsMap.has(innings)) {
      inningsMap.set(innings, new Map());
    }

    const batters = inningsMap.get(innings);
    let stats = batters.get(batterName);
    if (!stats) {
      stats = {
        name: batterName,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0
      };
      batters.set(batterName, stats);
    }

    const batterRuns = Number.isSafeInteger(ball?.runs) && ball.runs >= 0
      ? ball.runs
      : 0;
    const isWide = ball?.extrasType === "wide";
    const allowsBatterBoundary = !ball?.extrasType || ball.extrasType === "no-ball";

    stats.runs += batterRuns;
    if (!isWide) {
      stats.balls += 1;
    }
    if (batterRuns === 4 && allowsBatterBoundary) {
      stats.fours += 1;
    }
    if (batterRuns === 6 && allowsBatterBoundary) {
      stats.sixes += 1;
    }
  }

  const result = {};
  for (const [innings, batters] of [...inningsMap.entries()].sort((a, b) => a[0] - b[0])) {
    const ordered = [...batters.values()].map((stats, index) => ({
      ...stats,
      order: index + 1,
      strikeRate:
        stats.balls === 0
          ? 0
          : Number(((stats.runs / stats.balls) * 100).toFixed(1))
    }));
    result[innings] = ordered.sort(
      (a, b) => b.runs - a.runs || a.name.localeCompare(b.name)
    );
  }

  return result;
};

export const computeBowlingFiguresByInnings = (balls = []) => {
  const inningsMap = new Map();

  for (const ball of balls) {
    const bowlerName =
      typeof ball?.bowler === "string" && ball.bowler.trim()
        ? ball.bowler.trim()
        : null;
    if (!bowlerName) {
      continue;
    }

    const innings = Number.isSafeInteger(ball?.innings) && ball.innings >= 1
      ? ball.innings
      : 1;
    if (!inningsMap.has(innings)) {
      inningsMap.set(innings, {
        bowlers: new Map(),
        oversByBowler: new Map()
      });
    }

    const innEntry = inningsMap.get(innings);
    let stats = innEntry.bowlers.get(bowlerName);
    if (!stats) {
      stats = {
        name: bowlerName,
        legalBalls: 0,
        maidens: 0,
        runs: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        dotBalls: 0
      };
      innEntry.bowlers.set(bowlerName, stats);
    }

    const legal = isLegalDelivery(ball);
    const conceded = bowlerConcededRuns(ball);

    if (legal) {
      stats.legalBalls += 1;
      if (conceded === 0) {
        stats.dotBalls += 1;
      }
    }
    stats.runs += conceded;
    if (ball.extrasType === "wide") {
      stats.wides += Number.isSafeInteger(ball.extras) && ball.extras > 0 ? ball.extras : 1;
    }
    if (ball.extrasType === "no-ball") {
      stats.noBalls += Number.isSafeInteger(ball.extras) && ball.extras > 0 ? ball.extras : 1;
    }
    if (isBowlerCreditedWicket(ball)) {
      stats.wickets += 1;
    }

    if (Number.isSafeInteger(ball?.over) && ball.over >= 0) {
      const overKey = `${bowlerName}::${ball.over}`;
      let overEntry = innEntry.oversByBowler.get(overKey);
      if (!overEntry) {
        overEntry = { bowler: bowlerName, legalBalls: 0, runsConceded: 0 };
        innEntry.oversByBowler.set(overKey, overEntry);
      }
      if (legal) {
        overEntry.legalBalls += 1;
      }
      overEntry.runsConceded += conceded;
    }
  }

  const result = {};
  for (const [innings, entry] of [...inningsMap.entries()].sort((a, b) => a[0] - b[0])) {
    for (const overEntry of entry.oversByBowler.values()) {
      if (overEntry.legalBalls === 6 && overEntry.runsConceded === 0) {
        const stats = entry.bowlers.get(overEntry.bowler);
        if (stats) {
          stats.maidens += 1;
        }
      }
    }

    result[innings] = [...entry.bowlers.values()].map((stats) => ({
      ...stats,
      extras: stats.wides + stats.noBalls,
      overs: formatOvers(stats.legalBalls),
      economy:
        stats.legalBalls === 0
          ? 0
          : Number((stats.runs / (stats.legalBalls / 6)).toFixed(2)),
      average:
        stats.wickets === 0
          ? null
          : Number((stats.runs / stats.wickets).toFixed(2)),
      strikeRate:
        stats.wickets === 0
          ? null
          : Number((stats.legalBalls / stats.wickets).toFixed(1))
    }));
  }

  return result;
};

export const resolveBattingFirstFromToss = ({ teamA, teamB, winner, decision } = {}) => {
  const cleanA = typeof teamA === "string" && teamA.trim() ? teamA.trim() : null;
  const cleanB = typeof teamB === "string" && teamB.trim() ? teamB.trim() : null;
  const cleanWinner = typeof winner === "string" && winner.trim() ? winner.trim() : null;
  const cleanDecision =
    typeof decision === "string" ? decision.trim().toLowerCase() : null;

  if (!cleanA || !cleanB || !cleanWinner || !["bat", "bowl"].includes(cleanDecision)) {
    return null;
  }

  let canonicalWinner = null;
  if (cleanWinner.toLowerCase() === cleanA.toLowerCase()) canonicalWinner = cleanA;
  else if (cleanWinner.toLowerCase() === cleanB.toLowerCase()) canonicalWinner = cleanB;
  else return null;

  if (cleanDecision === "bat") {
    return canonicalWinner;
  }
  return canonicalWinner === cleanA ? cleanB : cleanA;
};

export const DEFAULT_TEST_OVERS_PER_DAY = 90;
export const DEFAULT_TEST_MAX_DAYS = 5;
export const DEFAULT_TEST_FOLLOW_ON_THRESHOLD = 200;

export const getTestMatchConfig = (match = null) => {
  const meta = match?.metadata && typeof match.metadata === "object" ? match.metadata : {};
  const maxDays =
    Number.isSafeInteger(meta.maxDays) && meta.maxDays >= 1 && meta.maxDays <= 6
      ? meta.maxDays
      : DEFAULT_TEST_MAX_DAYS;
  const oversPerDay =
    Number.isSafeInteger(meta.oversPerDay) && meta.oversPerDay >= 1 && meta.oversPerDay <= 150
      ? meta.oversPerDay
      : DEFAULT_TEST_OVERS_PER_DAY;
  const maxTotalOvers =
    Number.isSafeInteger(match?.testState?.maxDurationOvers) && match.testState.maxDurationOvers >= 1
      ? match.testState.maxDurationOvers
      : Number.isSafeInteger(meta.maxTotalOvers) && meta.maxTotalOvers >= 1
      ? meta.maxTotalOvers
      : maxDays * oversPerDay;
  const followOnThreshold =
    Number.isSafeInteger(match?.testState?.followOnThreshold) && match.testState.followOnThreshold >= 1
      ? match.testState.followOnThreshold
      : Number.isSafeInteger(meta.followOnThreshold) && meta.followOnThreshold >= 1
      ? meta.followOnThreshold
      : maxDays <= 4
      ? 150
      : DEFAULT_TEST_FOLLOW_ON_THRESHOLD;

  return {
    maxDays,
    oversPerDay,
    maxTotalOvers,
    followOnThreshold
  };
};

export const isInningsDeclared = (match, innings) => {
  const declarations = match?.testState?.declarations;
  if (!Array.isArray(declarations) || !Number.isSafeInteger(innings)) {
    return false;
  }
  return declarations.some((d) => d && d.innings === innings);
};

export const getTeamsForInnings = (match, innings = 1) => {
  const teamA = typeof match?.teamA === "string" && match.teamA.trim() ? match.teamA.trim() : null;
  const teamB = typeof match?.teamB === "string" && match.teamB.trim() ? match.teamB.trim() : null;
  if (!teamA || !teamB || !Number.isSafeInteger(innings) || innings < 1) {
    return { battingTeam: null, bowlingTeam: null };
  }

  const tossFirst = match?.toss
    ? resolveBattingFirstFromToss({
        teamA,
        teamB,
        winner: match.toss.winner,
        decision: match.toss.decision
      })
    : null;
  const configuredFirst =
    typeof match?.metadata?.battingFirst === "string"
      ? match.metadata.battingFirst.trim().toLowerCase()
      : null;
  const firstTeam =
    tossFirst ||
    (configuredFirst && configuredFirst === teamB.toLowerCase() ? teamB : teamA);
  const secondTeam = firstTeam === teamA ? teamB : teamA;

  // Test match follow-on: when enforced, the team batting second bats again in innings 3
  // and the team batting first bats in innings 4.
  const followOnEnforced =
    match?.format === "Test" && match?.testState?.followOn?.enforced === true;
  if (followOnEnforced) {
    if (innings === 1 || innings === 4) {
      return { battingTeam: firstTeam, bowlingTeam: secondTeam };
    }
    if (innings === 2 || innings === 3) {
      return { battingTeam: secondTeam, bowlingTeam: firstTeam };
    }
  }

  const isOdd = innings % 2 === 1;
  return {
    battingTeam: isOdd ? firstTeam : secondTeam,
    bowlingTeam: isOdd ? secondTeam : firstTeam
  };
};

export const evaluateFollowOnEligibility = ({ match, inningsSummaries = [] } = {}) => {
  if (!match || match.format !== "Test") {
    return {
      eligible: false,
      lead: 0,
      threshold: DEFAULT_TEST_FOLLOW_ON_THRESHOLD,
      offeredTo: null,
      battingSecondTeam: null
    };
  }
  const { followOnThreshold: threshold } = getTestMatchConfig(match);
  const inn1 = Array.isArray(inningsSummaries)
    ? inningsSummaries.find((inn) => inn && inn.innings === 1)
    : null;
  const inn2 = Array.isArray(inningsSummaries)
    ? inningsSummaries.find((inn) => inn && inn.innings === 2)
    : null;
  const { battingTeam: firstTeam, bowlingTeam: secondTeam } = getTeamsForInnings(
    { ...match, testState: undefined },
    1
  );

  if (!inn1 || !inn2 || !Number.isSafeInteger(inn1.runs) || !Number.isSafeInteger(inn2.runs)) {
    return {
      eligible: false,
      lead: 0,
      threshold,
      offeredTo: firstTeam,
      battingSecondTeam: secondTeam
    };
  }

  const lead = inn1.runs - inn2.runs;
  return {
    eligible: lead >= threshold,
    lead,
    threshold,
    offeredTo: firstTeam,
    battingSecondTeam: secondTeam
  };
};

export const computeOverBreakdownByInnings = (balls = []) => {
  const inningsMap = new Map();

  for (const ball of balls) {
    const innings = Number.isSafeInteger(ball?.innings) && ball.innings >= 1
      ? ball.innings
      : 1;
    if (!Number.isSafeInteger(ball?.over) || ball.over < 0) {
      continue;
    }
    const overNum = ball.over + 1;
    if (!inningsMap.has(innings)) {
      inningsMap.set(innings, new Map());
    }
    const overs = inningsMap.get(innings);
    let entry = overs.get(overNum);
    if (!entry) {
      entry = {
        over: overNum,
        runs: 0,
        batterRuns: 0,
        wickets: 0,
        legalBalls: 0,
        extras: 0,
        wides: 0,
        noBalls: 0,
        byes: 0,
        legByes: 0,
        fours: 0,
        sixes: 0,
        boundaries: 0,
        bowlers: [],
        bowlerMap: new Map(),
        batterMap: new Map(),
        deliveries: []
      };
      overs.set(overNum, entry);
    }

    const total = deliveryTotalRuns(ball);
    const batRuns = Number.isSafeInteger(ball?.runs) && ball.runs >= 0 ? ball.runs : 0;
    const extras = Number.isSafeInteger(ball?.extras) && ball.extras >= 0 ? ball.extras : 0;
    const legal = isLegalDelivery(ball);
    const wicket = isTeamWicket(ball);
    const bowlerWicket = isBowlerCreditedWicket(ball);
    const conceded = bowlerConcededRuns(ball);

    entry.runs += total;
    entry.batterRuns += batRuns;
    entry.extras += extras;
    if (ball?.extrasType === "wide") entry.wides += extras;
    else if (ball?.extrasType === "no-ball") entry.noBalls += extras;
    else if (ball?.extrasType === "bye") entry.byes += extras;
    else if (ball?.extrasType === "leg-bye") entry.legByes += extras;

    if (wicket) {
      entry.wickets += 1;
    }
    if (legal) {
      entry.legalBalls += 1;
    }
    const allowsBatterBoundary = !ball?.extrasType || ball.extrasType === "no-ball";
    if (allowsBatterBoundary && batRuns === 4) {
      entry.fours += 1;
      entry.boundaries += 1;
    }
    if (allowsBatterBoundary && batRuns === 6) {
      entry.sixes += 1;
      entry.boundaries += 1;
    }

    const bowlerName = typeof ball?.bowler === "string" && ball.bowler.trim() ? ball.bowler.trim() : null;
    if (bowlerName) {
      if (!entry.bowlers.includes(bowlerName)) {
        entry.bowlers.push(bowlerName);
      }
      let bStats = entry.bowlerMap.get(bowlerName);
      if (!bStats) {
        bStats = { name: bowlerName, legalBalls: 0, runsConceded: 0, wickets: 0, wides: 0, noBalls: 0 };
        entry.bowlerMap.set(bowlerName, bStats);
      }
      if (legal) bStats.legalBalls += 1;
      bStats.runsConceded += conceded;
      if (bowlerWicket) bStats.wickets += 1;
      if (ball?.extrasType === "wide") bStats.wides += extras;
      if (ball?.extrasType === "no-ball") bStats.noBalls += extras;
    }

    const batterName = typeof ball?.batsman === "string" && ball.batsman.trim() ? ball.batsman.trim() : null;
    if (batterName) {
      let batStats = entry.batterMap.get(batterName);
      if (!batStats) {
        batStats = { name: batterName, runs: 0, balls: 0, fours: 0, sixes: 0 };
        entry.batterMap.set(batterName, batStats);
      }
      batStats.runs += batRuns;
      if (ball?.extrasType !== "wide") batStats.balls += 1;
      if (allowsBatterBoundary && batRuns === 4) batStats.fours += 1;
      if (allowsBatterBoundary && batRuns === 6) batStats.sixes += 1;
    }

    entry.deliveries.push({
      seq: ball?.seq ?? null,
      ball: ball?.ball ?? null,
      batsman: batterName,
      bowler: bowlerName,
      runs: batRuns,
      extras,
      extrasType: ball?.extrasType || null,
      totalRuns: total,
      isWicket: ball?.isWicket === true,
      wicketType: ball?.wicketType || null,
      isLegalDelivery: legal
    });
  }

  const result = {};
  for (const [innings, overs] of [...inningsMap.entries()].sort((a, b) => a[0] - b[0])) {
    result[innings] = [...overs.values()]
      .sort((a, b) => a.over - b.over)
      .map(({ bowlerMap, batterMap, deliveries, ...entry }) => ({
        ...entry,
        isComplete: entry.legalBalls >= 6,
        runRate:
          entry.legalBalls === 0
            ? 0
            : Number((entry.runs / (entry.legalBalls / 6)).toFixed(2)),
        bowlerFigures: [...bowlerMap.values()].map((b) => ({
          ...b,
          overs: formatOvers(b.legalBalls),
          economy:
            b.legalBalls === 0 ? 0 : Number((b.runsConceded / (b.legalBalls / 6)).toFixed(2))
        })),
        batterContributions: [...batterMap.values()].sort(
          (a, b) => b.runs - a.runs || a.name.localeCompare(b.name)
        ),
        deliveries: [...deliveries].sort(
          (a, b) => (a.seq ?? 0) - (b.seq ?? 0) || (a.ball ?? 0) - (b.ball ?? 0)
        )
      }));
  }
  return result;
};

export const getOverStats = (balls = [], innings = 1, overNumber) => {
  if (
    !Number.isSafeInteger(innings) ||
    innings < 1 ||
    !Number.isSafeInteger(overNumber) ||
    overNumber < 1
  ) {
    return null;
  }
  const ballOver = overNumber - 1;
  const scoped = balls.filter(
    (b) => b && b.innings === innings && b.over === ballOver
  );
  if (scoped.length === 0) {
    return null;
  }
  const breakdown = computeOverBreakdownByInnings(scoped);
  return breakdown[innings]?.[0] || null;
};

export const getOverRangeStats = (balls = [], innings = 1, startOver, endOver) => {
  if (
    !Number.isSafeInteger(innings) ||
    innings < 1 ||
    !Number.isSafeInteger(startOver) ||
    !Number.isSafeInteger(endOver) ||
    startOver < 1 ||
    endOver < startOver
  ) {
    return [];
  }
  const startBallOver = startOver - 1;
  const endBallOver = endOver - 1;
  const scoped = balls.filter(
    (b) =>
      b &&
      b.innings === innings &&
      Number.isSafeInteger(b.over) &&
      b.over >= startBallOver &&
      b.over <= endBallOver
  );
  if (scoped.length === 0) {
    return [];
  }
  const breakdown = computeOverBreakdownByInnings(scoped);
  return breakdown[innings] || [];
};

const getPhaseDefinitions = (format) => {
  if (format === "ODI") {
    return [
      { key: "powerplay", label: "Powerplay", startOver: 1, endOver: 10 },
      { key: "middle", label: "Middle overs", startOver: 11, endOver: 40 },
      { key: "death", label: "Death overs", startOver: 41, endOver: 50 }
    ];
  }
  return [
    { key: "powerplay", label: "Powerplay", startOver: 1, endOver: 6 },
    { key: "middle", label: "Middle overs", startOver: 7, endOver: 15 },
    { key: "death", label: "Death overs", startOver: 16, endOver: 20 }
  ];
};

export const computePhaseStatsByInnings = (balls = [], format = "T20") => {
  if (format === "Test") {
    return {};
  }
  const overBreakdown = computeOverBreakdownByInnings(balls);
  const phases = getPhaseDefinitions(format);
  const result = {};

  for (const [innings, overs] of Object.entries(overBreakdown)) {
    const phaseMap = {};
    for (const def of phases) {
      const matched = overs.filter(
        (ov) => ov.over >= def.startOver && ov.over <= def.endOver
      );
      const runs = matched.reduce((sum, ov) => sum + ov.runs, 0);
      const wickets = matched.reduce((sum, ov) => sum + ov.wickets, 0);
      const legalBalls = matched.reduce((sum, ov) => sum + ov.legalBalls, 0);
      const boundaries = matched.reduce((sum, ov) => sum + ov.boundaries, 0);
      phaseMap[def.key] = {
        key: def.key,
        label: def.label,
        startOver: def.startOver,
        endOver: def.endOver,
        available: matched.length > 0,
        runs,
        wickets,
        legalBalls,
        overs: formatOvers(legalBalls),
        boundaries,
        runRate:
          legalBalls === 0
            ? 0
            : Number((runs / (legalBalls / 6)).toFixed(2))
      };
    }
    result[innings] = phaseMap;
  }

  return result;
};

export const computeExtrasByInnings = (balls = []) => {
  const map = new Map();
  for (const ball of balls) {
    const innings = Number.isSafeInteger(ball?.innings) && ball.innings >= 1
      ? ball.innings
      : 1;
    let entry = map.get(innings);
    if (!entry) {
      entry = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };
      map.set(innings, entry);
    }
    const extras = Number.isSafeInteger(ball?.extras) && ball.extras >= 0 ? ball.extras : 0;
    entry.total += extras;
    if (ball?.extrasType === "wide") entry.wides += extras;
    else if (ball?.extrasType === "no-ball") entry.noBalls += extras;
    else if (ball?.extrasType === "bye") entry.byes += extras;
    else if (ball?.extrasType === "leg-bye") entry.legByes += extras;
  }
  const result = {};
  for (const [innings, entry] of [...map.entries()].sort((a, b) => a[0] - b[0])) {
    result[innings] = entry;
  }
  return result;
};

export const computePartnershipsByInnings = (balls = [], simulationState = null, currentInnings = null) => {
  const byInnings = new Map();
  for (const ball of balls) {
    const innings = Number.isSafeInteger(ball?.innings) && ball.innings >= 1
      ? ball.innings
      : 1;
    if (!byInnings.has(innings)) {
      byInnings.set(innings, []);
    }
    byInnings.get(innings).push(ball);
  }

  const result = {};
  for (const [innings, innBalls] of [...byInnings.entries()].sort((a, b) => a[0] - b[0])) {
    const sorted = [...innBalls].sort((a, b) => (a.seq || 0) - (b.seq || 0));
    const partnerships = [];
    let current = {
      runs: 0,
      balls: 0,
      batters: new Set(),
      isCurrent: true
    };

    for (const ball of sorted) {
      if (typeof ball?.batsman === "string" && ball.batsman.trim()) {
        current.batters.add(ball.batsman.trim());
      }
      current.runs += deliveryTotalRuns(ball);
      if (isLegalDelivery(ball)) {
        current.balls += 1;
      }
      if (isTeamWicket(ball)) {
        partnerships.push({
          wicketNumber: partnerships.length + 1,
          batters: [...current.batters],
          runs: current.runs,
          balls: current.balls,
          isCurrent: false
        });
        current = {
          runs: 0,
          balls: 0,
          batters: new Set(),
          isCurrent: true
        };
      }
    }

    if (current.runs > 0 || current.balls > 0 || (innings === currentInnings && simulationState)) {
      if (innings === currentInnings && simulationState) {
        if (typeof simulationState.striker === "string" && simulationState.striker.trim()) {
          current.batters.add(simulationState.striker.trim());
        }
        if (typeof simulationState.nonStriker === "string" && simulationState.nonStriker.trim()) {
          current.batters.add(simulationState.nonStriker.trim());
        }
      }
      partnerships.push({
        wicketNumber: partnerships.length + 1,
        batters: [...current.batters].slice(0, 2),
        runs: current.runs,
        balls: current.balls,
        isCurrent: innings === currentInnings
      });
    }

    const active = partnerships.find((p) => p.isCurrent) || partnerships[partnerships.length - 1] || null;
    const highest =
      partnerships.length > 0
        ? [...partnerships].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0]
        : null;

    result[innings] = {
      current: active,
      highest,
      all: partnerships
    };
  }

  return result;
};

export const computeMatchResult = ({ match, inningsSummaries = [] } = {}) => {
  if (!match || (match.status !== "completed" && match.status !== "abandoned")) {
    return null;
  }

  if (
    match.status === "abandoned" ||
    match.testState?.completionReason === "abandoned"
  ) {
    return {
      outcome: "no_result",
      winner: null,
      marginType: null,
      marginValue: 0,
      summary: "No result"
    };
  }

  const teamA = typeof match.teamA === "string" && match.teamA.trim() ? match.teamA.trim() : null;
  const teamB = typeof match.teamB === "string" && match.teamB.trim() ? match.teamB.trim() : null;
  if (!teamA || !teamB) {
    return null;
  }

  const validInnings = Array.isArray(inningsSummaries)
    ? inningsSummaries
        .filter(
          (inn) =>
            inn &&
            Number.isSafeInteger(inn.innings) &&
            inn.innings >= 1 &&
            Number.isSafeInteger(inn.runs) &&
            inn.runs >= 0
        )
        .sort((a, b) => a.innings - b.innings)
    : [];

  const isDurationExpired = match.testState?.completionReason === "duration_expired";

  // Test match: 4-innings rules, innings victories, draws vs ties
  if (match.format === "Test") {
    let teamARuns = 0;
    let teamBRuns = 0;
    let teamAInnings = 0;
    let teamBInnings = 0;
    let totalLegalBalls = 0;

    for (const inn of validInnings) {
      const { battingTeam } = getTeamsForInnings(match, inn.innings);
      if (battingTeam === teamB) {
        teamBRuns += inn.runs;
        teamBInnings += 1;
      } else {
        teamARuns += inn.runs;
        teamAInnings += 1;
      }
      totalLegalBalls += Number.isSafeInteger(inn.legalBalls) && inn.legalBalls > 0 ? inn.legalBalls : 0;
    }

    const { maxTotalOvers } = getTestMatchConfig(match);
    const expiredByOvers = totalLegalBalls >= maxTotalOvers * 6;

    // Check innings victory after 3 innings (team batting twice still trails single innings total)
    if (validInnings.length === 3) {
      const inn3 = validInnings[2];
      const inn3Wickets = Number.isSafeInteger(inn3.wickets) ? Math.min(10, inn3.wickets) : 0;
      const inn3Finished =
        inn3Wickets >= 10 ||
        isInningsDeclared(match, 3) ||
        (!isDurationExpired && !expiredByOvers);

      if (inn3Finished && teamBInnings === 2 && teamAInnings === 1 && teamARuns > teamBRuns) {
        const margin = teamARuns - teamBRuns;
        return {
          outcome: "win",
          winner: teamA,
          marginType: "innings_and_runs",
          marginValue: margin,
          summary: `${teamA} won by an innings and ${margin} ${margin === 1 ? "run" : "runs"}`
        };
      }
      if (inn3Finished && teamAInnings === 2 && teamBInnings === 1 && teamBRuns > teamARuns) {
        const margin = teamBRuns - teamARuns;
        return {
          outcome: "win",
          winner: teamB,
          marginType: "innings_and_runs",
          marginValue: margin,
          summary: `${teamB} won by an innings and ${margin} ${margin === 1 ? "run" : "runs"}`
        };
      }
    }

    // Fewer than 4 innings without an innings victory
    if (validInnings.length < 4) {
      if (isDurationExpired || expiredByOvers) {
        return {
          outcome: "draw",
          winner: null,
          marginType: null,
          marginValue: 0,
          summary: "Match drawn"
        };
      }
      return null;
    }

    // 4 innings recorded
    const lastInnings = validInnings[validInnings.length - 1];
    const lastInningsWickets =
      Number.isSafeInteger(lastInnings.wickets) && lastInnings.wickets >= 0
        ? Math.min(10, lastInnings.wickets)
        : 0;
    const lastInningsDeclared = isInningsDeclared(match, lastInnings.innings);
    const { battingTeam: lastBattingTeam } = getTeamsForInnings(match, lastInnings.innings);
    const lastTeamWon =
      (lastBattingTeam === teamB && teamBRuns > teamARuns) ||
      (lastBattingTeam === teamA && teamARuns > teamBRuns);

    if (lastTeamWon) {
      const winner = lastBattingTeam;
      const wicketsRemaining = Math.max(0, 10 - lastInningsWickets);
      return {
        outcome: "win",
        winner,
        marginType: "wickets",
        marginValue: wicketsRemaining,
        summary:
          wicketsRemaining > 0
            ? `${winner} won by ${wicketsRemaining} ${wicketsRemaining === 1 ? "wicket" : "wickets"}`
            : `${winner} won`
      };
    }

    if (teamARuns === teamBRuns) {
      // In Test cricket, scores level with time expired and wickets remaining is a DRAW, not a tie
      if ((isDurationExpired || expiredByOvers) && lastInningsWickets < 10 && !lastInningsDeclared) {
        return {
          outcome: "draw",
          winner: null,
          marginType: null,
          marginValue: 0,
          summary: "Match drawn"
        };
      }
      return {
        outcome: "tie",
        winner: null,
        marginType: null,
        marginValue: 0,
        summary: "Match tied"
      };
    }

    // Chasing team trails: win by runs only if 4th innings completed (all out / declared / explicit result)
    if ((isDurationExpired || expiredByOvers) && lastInningsWickets < 10 && !lastInningsDeclared) {
      return {
        outcome: "draw",
        winner: null,
        marginType: null,
        marginValue: 0,
        summary: "Match drawn"
      };
    }

    const winner = teamARuns > teamBRuns ? teamA : teamB;
    const runMargin = Math.abs(teamARuns - teamBRuns);
    return {
      outcome: "win",
      winner,
      marginType: "runs",
      marginValue: runMargin,
      summary: `${winner} won by ${runMargin} ${runMargin === 1 ? "run" : "runs"}`
    };
  }

  // Limited-overs (T20, ODI, or legacy formats without explicit Test rules)
  if (validInnings.length < 2) {
    return null;
  }

  let teamARuns = 0;
  let teamBRuns = 0;
  for (const inn of validInnings) {
    const { battingTeam } = getTeamsForInnings(match, inn.innings);
    if (battingTeam === teamB) {
      teamBRuns += inn.runs;
    } else {
      teamARuns += inn.runs;
    }
  }

  if (teamARuns === teamBRuns) {
    return {
      outcome: "tie",
      winner: null,
      marginType: null,
      marginValue: 0,
      summary: "Match tied"
    };
  }

  const lastInnings = validInnings[validInnings.length - 1];
  const lastInningsWickets =
    Number.isSafeInteger(lastInnings.wickets) && lastInnings.wickets >= 0
      ? Math.min(10, lastInnings.wickets)
      : 0;
  const { battingTeam: lastBattingTeam } = getTeamsForInnings(match, lastInnings.innings);
  const lastTeamWon =
    (lastBattingTeam === teamB && teamBRuns > teamARuns) ||
    (lastBattingTeam === teamA && teamARuns > teamBRuns);

  if (lastTeamWon) {
    const winner = lastBattingTeam;
    const wicketsRemaining = Math.max(0, 10 - lastInningsWickets);
    return {
      outcome: "win",
      winner,
      marginType: "wickets",
      marginValue: wicketsRemaining,
      summary:
        wicketsRemaining > 0
          ? `${winner} won by ${wicketsRemaining} ${wicketsRemaining === 1 ? "wicket" : "wickets"}`
          : `${winner} won`
    };
  }

  const winner = teamARuns > teamBRuns ? teamA : teamB;
  const runMargin = Math.abs(teamARuns - teamBRuns);
  return {
    outcome: "win",
    winner,
    marginType: "runs",
    marginValue: runMargin,
    summary: `${winner} won by ${runMargin} ${runMargin === 1 ? "run" : "runs"}`
  };
};

export const computeScorecardReconciliation = (balls = []) => {
  const summaries = computeInningsSummaries(balls);
  const batting = computeBattingFiguresByInnings(balls);
  const bowling = computeBowlingFiguresByInnings(balls);
  const extras = computeExtrasByInnings(balls);

  return summaries.map((inn) => {
    const batters = batting[inn.innings] || [];
    const bowlers = bowling[inn.innings] || [];
    const ext = extras[inn.innings] || { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };
    const batterRunsSum = batters.reduce((sum, b) => sum + b.runs, 0);
    const bowlerLegalBallsSum = bowlers.reduce((sum, b) => sum + b.legalBalls, 0);
    const bowlerRunsSum = bowlers.reduce((sum, b) => sum + b.runs, 0);
    const expectedRunsFromBatting = batterRunsSum + ext.total;
    const expectedRunsFromBowling = bowlerRunsSum + ext.byes + ext.legByes;

    return {
      innings: inn.innings,
      totalRuns: inn.runs,
      wickets: inn.wickets,
      legalBalls: inn.legalBalls,
      overs: inn.overs,
      batterRunsSum,
      extrasTotal: ext.total,
      bowlerRunsSum,
      bowlerLegalBallsSum,
      runsMatchBatting: inn.runs === expectedRunsFromBatting,
      runsMatchBowling: inn.runs === expectedRunsFromBowling,
      legalBallsMatchBowling: inn.legalBalls === bowlerLegalBallsSum
    };
  });
};
