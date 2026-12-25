import { formatOvers } from "../simulator/scoreCalculator.js";

const FORMAT_OVERS = Object.freeze({
  T20: 20,
  ODI: 50,
  Test: 90
});

export const resolveOversLimit = ({ configuredOversLimit = null, format = "T20" } = {}) => {
  if (Number.isSafeInteger(configuredOversLimit) && configuredOversLimit > 0) {
    return { oversLimit: configuredOversLimit, isDefaulted: false };
  }
  const fallback = FORMAT_OVERS[format] || 20;
  return { oversLimit: fallback, isDefaulted: true };
};

const computeRecentRunRate = (recentOvers = [], fallbackRunRate = 0) => {
  const valid = Array.isArray(recentOvers)
    ? recentOvers.filter((ov) => ov && Number.isSafeInteger(ov.legalBalls) && ov.legalBalls > 0)
    : [];
  if (valid.length === 0) {
    return { rate: fallbackRunRate, oversUsed: 0 };
  }
  const windowOvers = valid.slice(-5);
  const runs = windowOvers.reduce((sum, ov) => sum + (ov.runs || 0), 0);
  const legalBalls = windowOvers.reduce((sum, ov) => sum + ov.legalBalls, 0);
  if (legalBalls === 0) {
    return { rate: fallbackRunRate, oversUsed: 0 };
  }
  return {
    rate: Number((runs / (legalBalls / 6)).toFixed(2)),
    oversUsed: Number((legalBalls / 6).toFixed(1))
  };
};

const computeWicketAdjustmentFactor = ({ wickets, ballsRemaining, oversLimit }) => {
  const wicketsRemaining = Math.max(0, 10 - wickets);
  const progress = oversLimit > 0 ? 1 - ballsRemaining / (oversLimit * 6) : 0.5;

  // Conservative heuristic: plenty of wickets in hand allows modest acceleration;
  // fewer than 4 wickets remaining dampens expected run rate because teams may get bowled out.
  if (wicketsRemaining >= 8) {
    return progress >= 0.65 ? 1.12 : 1.06;
  }
  if (wicketsRemaining >= 6) {
    return progress >= 0.7 ? 1.08 : 1.03;
  }
  if (wicketsRemaining >= 4) {
    return 0.96;
  }
  if (wicketsRemaining >= 2) {
    return 0.85;
  }
  return 0.7;
};

const estimateExpectedBallsToPlay = ({ wickets, legalBalls, ballsRemaining, oversLimit }) => {
  const wicketsRemaining = Math.max(0, 10 - wickets);
  if (wicketsRemaining === 0 || ballsRemaining === 0) {
    return 0;
  }
  if (legalBalls === 0) {
    return ballsRemaining;
  }
  const wicketRatePerBall = wickets / Math.max(1, legalBalls);
  if (wicketRatePerBall <= 0) {
    return ballsRemaining;
  }
  // If current fall-of-wicket rate projects all-out before overs expire, cap remaining balls gently
  const projectedRemainingAtRate = wicketsRemaining / wicketRatePerBall;
  const maxSafe = ballsRemaining;
  if (projectedRemainingAtRate < maxSafe) {
    const dampened = Math.round(projectedRemainingAtRate * 0.6 + maxSafe * 0.4);
    const minBalls = Math.min(maxSafe, oversLimit >= 20 ? 12 : 6);
    return Math.max(minBalls, Math.min(maxSafe, dampened));
  }
  return maxSafe;
};

const classifyConfidence = ({ legalBalls, oversLimit, isComplete = false }) => {
  if (isComplete) return "exact";
  const pct = oversLimit > 0 ? legalBalls / (oversLimit * 6) : 0;
  if (legalBalls < 12 || pct < 0.15) return "low";
  if (legalBalls < 36 || pct < 0.5) return "medium";
  return "high";
};

const clampRange = (projected, currentRuns, spread) => {
  const low = Math.max(currentRuns, Math.round(projected - spread));
  const high = Math.max(low, Math.round(projected + spread));
  return { low, high };
};

export const forecastInningsScore = ({
  summary = null,
  recentOvers = [],
  oversLimit = 20,
  oversLimitDefaulted = false,
  format = "T20",
  inningsComplete = false
} = {}) => {
  if (
    !summary ||
    !Number.isSafeInteger(summary.runs) ||
    !Number.isSafeInteger(summary.wickets) ||
    !Number.isSafeInteger(summary.legalBalls)
  ) {
    return {
      available: false,
      reason: "Insufficient score data (runs, wickets, or overs missing)."
    };
  }

  const runs = Math.max(0, summary.runs);
  const wickets = Math.min(10, Math.max(0, summary.wickets));
  const legalBalls = Math.max(0, summary.legalBalls);
  const totalBalls = oversLimit * 6;
  const ballsRemaining = Math.max(0, totalBalls - legalBalls);
  const oversBowled = formatOvers(legalBalls);
  const currentRunRate =
    legalBalls === 0 ? 0 : Number((runs / (legalBalls / 6)).toFixed(2));

  if (inningsComplete || wickets >= 10 || ballsRemaining === 0) {
    return {
      available: true,
      isEstimate: false,
      inningsComplete: true,
      currentRuns: runs,
      currentWickets: wickets,
      oversBowled,
      ballsRemaining: 0,
      currentRunRate,
      recentRunRate: currentRunRate,
      projectedScore: runs,
      rangeLow: runs,
      rangeHigh: runs,
      expectedRunRate: 0,
      projectedWickets: wickets,
      confidence: "exact",
      assumptions: ["This innings is already complete; final score is persisted in match records."],
      methodology: "Exact persisted total."
    };
  }

  if (legalBalls === 0) {
    return {
      available: false,
      reason: "No legal deliveries have been bowled in this innings yet, so a scoring-rate projection cannot be calculated reliably."
    };
  }

  const { rate: recentRunRate, oversUsed: recentOversUsed } = computeRecentRunRate(
    recentOvers,
    currentRunRate
  );
  // Weight recent scoring trend higher once enough overs exist
  const blendedRate =
    recentOversUsed >= 2
      ? currentRunRate * 0.6 + recentRunRate * 0.4
      : currentRunRate;
  const wicketFactor = computeWicketAdjustmentFactor({
    wickets,
    ballsRemaining,
    oversLimit
  });
  const expectedRunRate = Number(Math.max(0, blendedRate * wicketFactor).toFixed(2));
  const expectedRemainingBalls = estimateExpectedBallsToPlay({
    wickets,
    legalBalls,
    ballsRemaining,
    oversLimit
  });
  const projectedAdditional = (expectedRunRate * expectedRemainingBalls) / 6;
  const projectedScore = Math.max(runs, Math.round(runs + projectedAdditional));

  // Wider uncertainty band earlier in the innings
  const completionRatio = Math.min(1, legalBalls / totalBalls);
  const baseSpread = Math.max(
    6,
    Math.round(projectedAdditional * (0.28 - completionRatio * 0.14))
  );
  const { low: rangeLow, high: rangeHigh } = clampRange(
    projectedScore,
    runs,
    baseSpread
  );

  // Conservative wicket projection
  const projectedExtraWickets =
    legalBalls > 0
      ? Math.round((wickets / legalBalls) * expectedRemainingBalls * 0.75)
      : 0;
  const projectedWickets = Math.min(10, Math.max(wickets, wickets + projectedExtraWickets));

  const confidence = classifyConfidence({ legalBalls, oversLimit });
  const assumptions = [
    `Based on ${runs}/${wickets} after ${oversBowled} overs (CRR ${currentRunRate.toFixed(2)}).`
  ];
  if (recentOversUsed >= 2) {
    assumptions.push(
      `Blends overall CRR (60%) with recent ${recentOversUsed}-over scoring rate of ${recentRunRate.toFixed(2)} RPO (40%).`
    );
  }
  assumptions.push(
    `Applies a ${wicketFactor.toFixed(2)}x wickets-in-hand adjustment (${10 - wickets} wickets remaining).`
  );
  if (expectedRemainingBalls < ballsRemaining) {
    assumptions.push(
      `Accounts for possible all-out before ${oversLimit} overs (~${formatOvers(expectedRemainingBalls)} remaining expected).`
    );
  }
  if (oversLimitDefaulted) {
    assumptions.push(
      `Uses standard ${format} limit of ${oversLimit} overs because no custom oversLimit was stored.`
    );
  }

  return {
    available: true,
    isEstimate: true,
    inningsComplete: false,
    currentRuns: runs,
    currentWickets: wickets,
    oversBowled,
    ballsRemaining,
    oversRemaining: formatOvers(ballsRemaining),
    oversLimit,
    currentRunRate,
    recentRunRate,
    expectedRunRate,
    projectedScore,
    rangeLow,
    rangeHigh,
    projectedWickets,
    confidence,
    assumptions,
    methodology:
      "Heuristic projection from current/recent scoring rate and wickets remaining (not a guaranteed or statistically calibrated model)."
  };
};

export const forecastNextOvers = ({
  summary = null,
  recentOvers = [],
  oversLimit = 20,
  oversAhead = 5
} = {}) => {
  if (
    !summary ||
    !Number.isSafeInteger(summary.runs) ||
    !Number.isSafeInteger(summary.legalBalls) ||
    summary.legalBalls === 0
  ) {
    return {
      available: false,
      reason: "Not enough legal deliveries bowled yet to forecast the next overs."
    };
  }

  const runs = summary.runs;
  const wickets = Math.min(10, Math.max(0, summary.wickets || 0));
  const legalBalls = summary.legalBalls;
  const ballsRemaining = Math.max(0, oversLimit * 6 - legalBalls);
  if (ballsRemaining === 0 || wickets >= 10) {
    return {
      available: false,
      reason: "This innings is already complete; no overs remain to forecast."
    };
  }

  const windowBalls = Math.min(ballsRemaining, oversAhead * 6);
  const effectiveOvers = Number((windowBalls / 6).toFixed(1));
  const currentRunRate = runs / (legalBalls / 6);
  const { rate: recentRunRate, oversUsed } = computeRecentRunRate(recentOvers, currentRunRate);
  const blendedRate =
    oversUsed >= 2 ? currentRunRate * 0.45 + recentRunRate * 0.55 : currentRunRate;
  const factor = computeWicketAdjustmentFactor({ wickets, ballsRemaining, oversLimit });
  const expectedRate = Number((blendedRate * factor).toFixed(2));
  const projectedRuns = Math.max(0, Math.round((expectedRate * windowBalls) / 6));
  const spread = Math.max(4, Math.round(projectedRuns * 0.25));
  const lowRuns = Math.max(0, projectedRuns - spread);
  const highRuns = projectedRuns + spread;

  return {
    available: true,
    isEstimate: true,
    oversAhead: effectiveOvers,
    requestedOvers: oversAhead,
    expectedRunRate: expectedRate,
    projectedRuns,
    rangeLowRuns: lowRuns,
    rangeHighRuns: highRuns,
    projectedScoreAfter: runs + projectedRuns,
    rangeLowScore: runs + lowRuns,
    rangeHighScore: runs + highRuns,
    confidence: oversUsed >= 3 ? "medium" : "low",
    assumptions: [
      `Current score ${runs}/${wickets} (${formatOvers(legalBalls)} overs), CRR ${currentRunRate.toFixed(2)}.`,
      oversUsed >= 2
        ? `Weighted toward recent ${oversUsed}-over rate (${recentRunRate.toFixed(2)} RPO).`
        : "Limited recent over history; relies mostly on overall run rate.",
      `Wickets-in-hand adjustment: ${factor.toFixed(2)}x (${10 - wickets} wickets left).`
    ],
    methodology: "Heuristic rolling-rate estimate over the upcoming overs."
  };
};

export const forecastNextOver = ({
  summary = null,
  recentOvers = [],
  oversLimit = 20
} = {}) => {
  if (
    !summary ||
    !Number.isSafeInteger(summary.legalBalls) ||
    summary.legalBalls === 0
  ) {
    return {
      available: false,
      reason: "No completed scoring history is available to estimate the next over."
    };
  }

  const wickets = Math.min(10, Math.max(0, summary.wickets || 0));
  const ballsRemaining = Math.max(0, oversLimit * 6 - summary.legalBalls);
  if (ballsRemaining === 0 || wickets >= 10) {
    return {
      available: false,
      reason: "This innings is already complete; no next over remains."
    };
  }

  const completed = (Array.isArray(recentOvers) ? recentOvers : []).filter(
    (ov) => ov && ov.isComplete
  );
  const currentRunRate = summary.runs / (summary.legalBalls / 6);
  const avgOverRuns =
    completed.length > 0
      ? completed.reduce((sum, ov) => sum + (ov.runs || 0), 0) / completed.length
      : currentRunRate;
  const factor = computeWicketAdjustmentFactor({ wickets, ballsRemaining, oversLimit });
  const projectedRuns = Math.max(0, Math.round((currentRunRate * 0.4 + avgOverRuns * 0.6) * factor));
  const low = Math.max(0, projectedRuns - 3);
  const high = projectedRuns + 4;
  const bucket = projectedRuns <= 5 ? "0-5" : projectedRuns <= 10 ? "6-10" : "11+";

  return {
    available: true,
    isEstimate: true,
    projectedRuns,
    rangeLow: low,
    rangeHigh: high,
    suggestedBucket: bucket,
    confidence: completed.length >= 3 ? "medium" : "low",
    assumptions: [
      completed.length > 0
        ? `Based on last ${completed.length} completed over(s) (avg ${avgOverRuns.toFixed(1)} runs/over) and CRR ${currentRunRate.toFixed(2)}.`
        : `Based on CRR ${currentRunRate.toFixed(2)} (no completed over breakdown available).`,
      `Wickets-in-hand adjustment: ${factor.toFixed(2)}x.`
    ],
    methodology: "Heuristic single-over estimate (not a guaranteed outcome)."
  };
};

export const forecastSpecificOver = ({
  overNumber,
  summary = null,
  recentOvers = [],
  oversLimit = 20,
  format = "T20",
  currentOverData = null,
  inningsComplete = false
} = {}) => {
  if (!Number.isSafeInteger(overNumber) || overNumber < 1) {
    return {
      available: false,
      reason: "A valid positive over number is required to generate an over forecast."
    };
  }
  if (overNumber > oversLimit) {
    return {
      available: false,
      reason: `Over ${overNumber} exceeds the ${oversLimit}-over limit for this ${format} innings.`
    };
  }
  if (currentOverData && currentOverData.isComplete) {
    return {
      available: true,
      isEstimate: false,
      state: "completed",
      overNumber,
      actualRuns: currentOverData.runs,
      actualWickets: currentOverData.wickets,
      projectedRuns: currentOverData.runs,
      rangeLow: currentOverData.runs,
      rangeHigh: currentOverData.runs,
      suggestedBucket:
        currentOverData.runs <= 5 ? "0-5" : currentOverData.runs <= 10 ? "6-10" : "11+",
      confidence: "exact",
      assumptions: [`Over ${overNumber} is already complete; returning actual persisted runs.`],
      methodology: "Exact persisted total."
    };
  }
  if (inningsComplete) {
    return {
      available: false,
      reason: `This innings is already complete; over ${overNumber} was not bowled.`
    };
  }
  if (
    !summary ||
    !Number.isSafeInteger(summary.legalBalls) ||
    summary.legalBalls === 0
  ) {
    return {
      available: false,
      reason: `Insufficient match data to forecast over ${overNumber} yet (no legal deliveries recorded).`
    };
  }

  const wickets = Math.min(10, Math.max(0, summary.wickets || 0));
  const currentOverNumber = Math.floor(summary.legalBalls / 6) + 1;
  const completed = (Array.isArray(recentOvers) ? recentOvers : []).filter(
    (ov) => ov && ov.isComplete
  );
  const currentRunRate = summary.runs / (summary.legalBalls / 6);
  const avgOverRuns =
    completed.length > 0
      ? completed.reduce((sum, ov) => sum + (ov.runs || 0), 0) / completed.length
      : currentRunRate;
  const blended = currentRunRate * 0.45 + avgOverRuns * 0.55;
  const wicketsLeft = Math.max(0, 10 - wickets);

  // Subtle phase adjustment for death overs in limited-overs cricket
  let phaseFactor = 1.0;
  let phaseNote = null;
  if (format === "T20" && overNumber >= 16) {
    phaseFactor = wicketsLeft >= 5 ? 1.15 : 1.0;
    phaseNote =
      wicketsLeft >= 5
        ? `Death-over uplift applied (1.15x) with ${wicketsLeft} wickets remaining.`
        : `Death-over uplift suppressed because only ${wicketsLeft} wickets remain.`;
  } else if (format === "ODI" && overNumber >= 41) {
    phaseFactor = wicketsLeft >= 5 ? 1.12 : 1.0;
    phaseNote =
      wicketsLeft >= 5
        ? `Death-over uplift applied (1.12x) with ${wicketsLeft} wickets remaining.`
        : `Death-over uplift suppressed because only ${wicketsLeft} wickets remain.`;
  }

  const wicketFactor = computeWicketAdjustmentFactor({
    wickets,
    ballsRemaining: Math.max(0, oversLimit * 6 - summary.legalBalls),
    oversLimit
  });
  const fullOverRate = Math.max(0, blended * wicketFactor * phaseFactor);

  // Case 1: Over currently in progress -> forecast ONLY remaining legal balls!
  if (currentOverData && !currentOverData.isComplete && currentOverData.legalBalls > 0) {
    const ballsBowled = currentOverData.legalBalls;
    const ballsLeft = Math.max(0, 6 - ballsBowled);
    const partialRuns = currentOverData.runs || 0;
    const projectedAdditional = Math.max(0, Math.round((fullOverRate * ballsLeft) / 6));
    const projectedTotal = partialRuns + projectedAdditional;
    const spread = Math.max(2, Math.round(ballsLeft * 0.8));
    const low = Math.max(partialRuns, projectedTotal - spread);
    const high = projectedTotal + spread;
    const bucket = projectedTotal <= 5 ? "0-5" : projectedTotal <= 10 ? "6-10" : "11+";

    return {
      available: true,
      isEstimate: true,
      state: "in_progress",
      overNumber,
      oversAway: 0,
      currentRuns: partialRuns,
      legalBallsBowled: ballsBowled,
      legalBallsRemaining: ballsLeft,
      projectedAdditionalRuns: projectedAdditional,
      projectedRuns: projectedTotal,
      rangeLow: low,
      rangeHigh: high,
      suggestedBucket: bucket,
      confidence: completed.length >= 2 ? "medium" : "low",
      assumptions: [
        `Over ${overNumber} is in progress: ${partialRuns} runs after ${ballsBowled} legal ball(s) (${ballsLeft} remaining).`,
        `Remaining-ball projection uses CRR ${currentRunRate.toFixed(2)} and recent avg ${avgOverRuns.toFixed(1)} runs/over.`,
        ...(phaseNote ? [phaseNote] : [])
      ],
      methodology:
        "Heuristic in-progress over forecast combining actual runs so far with estimated remaining legal balls."
    };
  }

  // Case 2: Future over
  const oversAway = Math.max(1, overNumber - currentOverNumber);
  const projectedRuns = Math.max(0, Math.round(fullOverRate));
  const spread = Math.min(7, 3 + Math.floor(oversAway / 4));
  const low = Math.max(0, projectedRuns - spread);
  const high = projectedRuns + spread + 1;
  const bucket = projectedRuns <= 5 ? "0-5" : projectedRuns <= 10 ? "6-10" : "11+";
  const confidence =
    oversAway <= 2 && completed.length >= 3
      ? "medium"
      : "low";

  return {
    available: true,
    isEstimate: true,
    state: "future",
    overNumber,
    oversAway,
    projectedRuns,
    rangeLow: low,
    rangeHigh: high,
    suggestedBucket: bucket,
    confidence,
    assumptions: [
      `Requested over ${overNumber} is ${oversAway} over(s) ahead of current over ${currentOverNumber}.`,
      completed.length > 0
        ? `Based on CRR ${currentRunRate.toFixed(2)} and last ${completed.length} completed over(s) (avg ${avgOverRuns.toFixed(1)} RPO).`
        : `Based on CRR ${currentRunRate.toFixed(2)} (no completed over breakdown yet).`,
      `Wickets-in-hand adjustment: ${wicketFactor.toFixed(2)}x (${wicketsLeft} wickets remaining).`,
      ...(phaseNote ? [phaseNote] : []),
      ...(oversAway >= 5
        ? ["Uncertainty is wider because this over is several overs in the future and batters/bowlers may change."]
        : [])
    ],
    methodology:
      "Heuristic specific-over forecast from match context and scoring trends (not a statistically calibrated probability model)."
  };
};

const classifyAdvantage = ({ leadingTeam, leadMargin }) => {
  if (leadMargin === 0 || !leadingTeam) {
    return { isEvenlyBalanced: true, advantageLevel: "evenly_balanced" };
  }
  if (leadMargin >= 30) {
    return { isEvenlyBalanced: false, advantageLevel: "strong_advantage" };
  }
  if (leadMargin >= 14) {
    return { isEvenlyBalanced: false, advantageLevel: "clear_advantage" };
  }
  return { isEvenlyBalanced: false, advantageLevel: "slight_advantage" };
};

const classifyMethodReliability = ({ legalBalls, oversLimit, hasRecentOvers, isDecided = false }) => {
  if (isDecided) return "exact";
  const pct = oversLimit > 0 ? legalBalls / (oversLimit * 6) : 0;
  if (legalBalls >= 48 && pct >= 0.4 && hasRecentOvers) return "high";
  if (legalBalls >= 18 && pct >= 0.15) return "medium";
  return "low";
};

export const forecastMatchOutcome = ({
  match = {},
  inningsSummaries = [],
  oversLimit = 20,
  oversLimitDefaulted = false,
  recentOversByInnings = {},
  result = null
} = {}) => {
  const format = match?.format || "T20";
  const status = match?.status || "scheduled";
  const teamA = typeof match?.teamA === "string" && match.teamA.trim() ? match.teamA.trim() : "Team A (1st innings)";
  const teamB = typeof match?.teamB === "string" && match.teamB.trim() ? match.teamB.trim() : "Team B (chasing)";

  if (status === "completed") {
    const totalMatchRuns = inningsSummaries.reduce((sum, inn) => sum + (inn.runs || 0), 0);
    const winner = result?.winner || null;
    const isTie = result?.outcome === "tie";
    const teamAWinEstimatePct = isTie ? 50 : winner === teamA ? 100 : winner === teamB ? 0 : null;
    const teamBWinEstimatePct = isTie ? 50 : winner === teamB ? 100 : winner === teamA ? 0 : null;
    return {
      available: true,
      isEstimate: false,
      mode: "completed",
      summary: result?.summary || "Match completed.",
      totalMatchRuns,
      teamA,
      teamB,
      teamAWinEstimatePct,
      teamBWinEstimatePct,
      mostLikelyWinner: winner,
      isEvenlyBalanced: isTie,
      advantageLevel: isTie ? "evenly_balanced" : "decided",
      inningsForecasts: inningsSummaries.map((inn) => ({
        innings: inn.innings,
        actualRuns: inn.runs,
        actualWickets: inn.wickets,
        overs: inn.overs
      })),
      confidence: "exact",
      modelReliability: "exact",
      assumptions: ["Both innings are complete; values reflect exact persisted results."]
    };
  }

  const inn1 = inningsSummaries.find((s) => s.innings === 1) || null;
  const inn2 = inningsSummaries.find((s) => s.innings === 2) || null;
  const currentInnings = match?.currentInnings || (inn2 ? 2 : 1);

  if (currentInnings === 1 || !inn2) {
    const inn1Forecast = forecastInningsScore({
      summary: inn1,
      recentOvers: recentOversByInnings[1] || [],
      oversLimit,
      oversLimitDefaulted,
      format,
      inningsComplete: Boolean(inn1 && (inn1.wickets >= 10 || inn1.legalBalls >= oversLimit * 6))
    });
    if (!inn1Forecast.available) {
      return {
        available: false,
        reason: inn1Forecast.reason
      };
    }
    return {
      available: true,
      isEstimate: inn1Forecast.isEstimate,
      mode: "first_innings",
      teamA,
      teamB,
      teamAWinEstimatePct: null,
      teamBWinEstimatePct: null,
      mostLikelyWinner: null,
      isEvenlyBalanced: true,
      advantageLevel: "insufficient_chase_context",
      inn1Forecast,
      projectedFirstInningsTotal: inn1Forecast.projectedScore,
      rangeLow: inn1Forecast.rangeLow,
      rangeHigh: inn1Forecast.rangeHigh,
      targetRangeLow: inn1Forecast.rangeLow + 1,
      targetRangeHigh: inn1Forecast.rangeHigh + 1,
      confidence: "low",
      modelReliability: "low",
      assumptions: [
        ...inn1Forecast.assumptions,
        "Second innings has not started yet, so team win estimates cannot be separated reliably."
      ],
      methodology: inn1Forecast.methodology
    };
  }

  // Second innings (chase) forecast
  const target = inn1 ? inn1.runs + 1 : null;
  const runs = inn2.runs;
  const wickets = Math.min(10, Math.max(0, inn2.wickets));
  const legalBalls = inn2.legalBalls;
  const ballsRemaining = Math.max(0, oversLimit * 6 - legalBalls);
  const runsRemaining = target !== null ? Math.max(0, target - runs) : null;
  const requiredRunRate =
    runsRemaining !== null && ballsRemaining > 0
      ? Number((runsRemaining / (ballsRemaining / 6)).toFixed(2))
      : null;
  const inn2Forecast = forecastInningsScore({
    summary: inn2,
    recentOvers: recentOversByInnings[2] || [],
    oversLimit,
    oversLimitDefaulted,
    format,
    inningsComplete: wickets >= 10 || ballsRemaining === 0 || (target !== null && runs >= target)
  });

  if (!inn2Forecast.available) {
    return {
      available: false,
      reason: inn2Forecast.reason
    };
  }

  // Team-specific heuristic estimates (always integers summing strictly to 100!)
  const recentList = Array.isArray(recentOversByInnings[2]) ? recentOversByInnings[2] : [];
  const hasRecentOvers = recentList.length >= 2;
  let chaseOutlook = "evenly_balanced";
  let chaseWinEstimatePct = 50; // Team B (chasing)
  let isDecided = false;

  if (target !== null) {
    if (runs >= target) {
      chaseOutlook = "achieved";
      chaseWinEstimatePct = 100;
      isDecided = true;
    } else if (wickets >= 10 || ballsRemaining === 0) {
      chaseOutlook = runs === target - 1 ? "tied" : "failed";
      chaseWinEstimatePct = runs === target - 1 ? 50 : 0;
      isDecided = true;
    } else {
      const rateRatio =
        requiredRunRate > 0 ? inn2Forecast.expectedRunRate / requiredRunRate : 2;
      const wicketBonus = (10 - wickets - 5) * 4;
      const rawPct = 50 + (rateRatio - 1) * 45 + wicketBonus;
      // Round strictly once; keep within [5, 95] while match is live
      chaseWinEstimatePct = Math.max(5, Math.min(95, Math.round(rawPct)));
    }
  }

  const teamBWinEstimatePct = chaseWinEstimatePct;
  const teamAWinEstimatePct = 100 - teamBWinEstimatePct;
  const leadMargin = Math.abs(teamBWinEstimatePct - teamAWinEstimatePct);

  let mostLikelyWinner = null;
  let favoredTeam = null;
  if (teamBWinEstimatePct > teamAWinEstimatePct) {
    mostLikelyWinner = teamB;
    favoredTeam = teamB;
  } else if (teamAWinEstimatePct > teamBWinEstimatePct) {
    mostLikelyWinner = teamA;
    favoredTeam = teamA;
  }

  const { isEvenlyBalanced, advantageLevel } = isDecided
    ? {
        isEvenlyBalanced: teamAWinEstimatePct === teamBWinEstimatePct,
        advantageLevel: teamAWinEstimatePct === teamBWinEstimatePct ? "evenly_balanced" : "decided"
      }
    : classifyAdvantage({ leadingTeam: mostLikelyWinner, leadMargin });

  if (!isDecided) {
    chaseOutlook = isEvenlyBalanced
      ? "evenly_balanced"
      : mostLikelyWinner === teamB
      ? "favored_to_chase"
      : "favored_to_defend";
  }

  const modelReliability = classifyMethodReliability({
    legalBalls,
    oversLimit,
    hasRecentOvers,
    isDecided
  });

  // Build transparent reasoning bullets + swing factors
  const wicketsLeft = Math.max(0, 10 - wickets);
  const reasons = [];
  const swingFactors = [];
  if (target !== null && !isDecided) {
    if (inn2Forecast.currentRunRate >= requiredRunRate) {
      reasons.push(
        `${teamB}'s current run rate (${inn2Forecast.currentRunRate.toFixed(2)}) is keeping pace with or ahead of the required rate (${requiredRunRate.toFixed(2)}).`
      );
    } else {
      reasons.push(
        `${teamB} trails the required run rate (CRR ${inn2Forecast.currentRunRate.toFixed(2)} vs RRR ${requiredRunRate.toFixed(2)}), helping ${teamA}.`
      );
    }
    if (wicketsLeft >= 6) {
      reasons.push(`${teamB} retains strong batting resources with ${wicketsLeft} wickets in hand.`);
      swingFactors.push(`A cluster of quick wickets for ${teamA} would sharply increase the asking-rate pressure.`);
    } else if (wicketsLeft <= 3) {
      reasons.push(`${teamA} has made major inroads with only ${wicketsLeft} wicket(s) remaining for ${teamB}.`);
      swingFactors.push(`A counter-attacking stand or boundary burst from ${teamB} could swing momentum back.`);
    } else {
      reasons.push(`With ${wicketsLeft} wickets remaining, batting depth is roughly balanced.`);
      swingFactors.push("The next two to three overs (wickets vs boundaries) will likely tilt the balance.");
    }
    if (hasRecentOvers) {
      const recentRuns = recentList.slice(-3).reduce((sum, ov) => sum + (ov.runs || 0), 0);
      const recentBalls = recentList.slice(-3).reduce((sum, ov) => sum + (ov.legalBalls || 0), 0);
      if (recentBalls > 0) {
        const recentRate = recentRuns / (recentBalls / 6);
        reasons.push(`Recent scoring rate is ${recentRate.toFixed(2)} RPO over the last ${Math.min(3, recentList.length)} recorded over(s).`);
      }
    }
  }

  const projectedInn2 =
    target !== null && inn2Forecast.projectedScore >= target
      ? target
      : inn2Forecast.projectedScore;
  const projectedRangeHigh =
    target !== null && inn2Forecast.rangeHigh >= target + 6
      ? target + 5
      : inn2Forecast.rangeHigh;
  const combinedProjected = inn1 ? inn1.runs + projectedInn2 : projectedInn2;

  return {
    available: true,
    isEstimate: !isDecided && inn2Forecast.isEstimate,
    mode: "chase",
    teamA,
    teamB,
    teamAWinEstimatePct,
    teamBWinEstimatePct,
    mostLikelyWinner,
    favoredTeam,
    isEvenlyBalanced,
    advantageLevel,
    leadMargin,
    inn1Actual: inn1 ? { runs: inn1.runs, wickets: inn1.wickets, overs: inn1.overs } : null,
    inn2Forecast,
    target,
    runsRemaining,
    ballsRemaining,
    oversRemaining: formatOvers(ballsRemaining),
    requiredRunRate,
    projectedSecondInningsTotal: projectedInn2,
    rangeLow: inn2Forecast.rangeLow,
    rangeHigh: projectedRangeHigh,
    projectedCombinedTotal: combinedProjected,
    chaseOutlook,
    chaseWinEstimatePct,
    confidence: modelReliability,
    modelReliability,
    reasons,
    swingFactors,
    assumptions: [
      ...inn2Forecast.assumptions,
      target !== null
        ? `Target is ${target}; ${runsRemaining} runs needed from ${ballsRemaining} legal balls (RRR ${requiredRunRate !== null ? requiredRunRate.toFixed(2) : "N/A"}).`
        : "First-innings total not available to compute chase target.",
      "Heuristic team estimates sum to 100% and are separated from model reliability."
    ],
    methodology:
      "Heuristic chase estimate comparing expected run rate and wickets in hand against required run rate (not a statistically calibrated probability model)."
  };
};
