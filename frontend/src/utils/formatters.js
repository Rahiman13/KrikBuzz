export const formatOvers = (legalBalls = 0) => {
  const safeBalls = Number.isFinite(legalBalls) && legalBalls > 0 ? Math.floor(legalBalls) : 0;
  const completedOvers = Math.floor(safeBalls / 6);
  const remainingBalls = safeBalls % 6;
  return `${completedOvers}.${remainingBalls}`;
};

export const formatOverBallLabel = (over, ball, zeroIndexedOver = false) => {
  const displayOver = zeroIndexedOver ? Number(over) : Math.max(0, Number(over) - 1);
  return `${displayOver}.${ball}`;
};

export const calculateRunRate = (runs = 0, legalBalls = 0) => {
  if (!Number.isFinite(runs) || !Number.isFinite(legalBalls) || legalBalls <= 0) {
    return null;
  }
  return (runs / (legalBalls / 6)).toFixed(2);
};

export const formatTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

export const formatDateTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const getTeamInitials = (name = "") => {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "TB";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
};

export const getBallBadgeInfo = (ball) => {
  if (!ball) return { label: "-", tone: "neutral" };
  if (ball.isWicket) return { label: "W", tone: "wicket" };
  if (ball.extrasType === "wide") {
    return { label: ball.totalRuns > 1 ? `${ball.totalRuns}Wd` : "Wd", tone: "extra" };
  }
  if (ball.extrasType === "no-ball") {
    return { label: ball.totalRuns > 1 ? `${ball.totalRuns}Nb` : "Nb", tone: "extra" };
  }
  if (ball.extrasType === "bye") {
    return { label: `${ball.totalRuns}B`, tone: "extra" };
  }
  if (ball.extrasType === "leg-bye") {
    return { label: `${ball.totalRuns}Lb`, tone: "extra" };
  }
  if (ball.runs === 6) return { label: "6", tone: "six" };
  if (ball.runs === 4) return { label: "4", tone: "four" };
  if (ball.totalRuns === 0) return { label: "•", tone: "dot" };
  return { label: String(ball.totalRuns), tone: "run" };
};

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
  "absent ill",
]);

export const isBowlerCreditedWicket = (ball) => {
  if (!ball?.isWicket) return false;
  const wicketType = ball.wicketType?.trim().toLowerCase();
  if (!wicketType) return true;
  return !NON_BOWLER_WICKET_TYPES.has(wicketType);
};

export const resolveBattingFirstFromToss = ({ teamA, teamB, winner, decision } = {}) => {
  const cleanA = typeof teamA === "string" && teamA.trim() ? teamA.trim() : null;
  const cleanB = typeof teamB === "string" && teamB.trim() ? teamB.trim() : null;
  const cleanWinner = typeof winner === "string" && winner.trim() ? winner.trim() : null;
  const cleanDecision = typeof decision === "string" ? decision.trim().toLowerCase() : null;

  if (!cleanA || !cleanB || !cleanWinner || !["bat", "bowl"].includes(cleanDecision)) {
    return null;
  }

  const winnerLower = cleanWinner.toLowerCase();
  const canonicalWinner =
    winnerLower === cleanA.toLowerCase()
      ? cleanA
      : winnerLower === cleanB.toLowerCase()
      ? cleanB
      : null;
  if (!canonicalWinner) {
    return null;
  }

  if (cleanDecision === "bat") {
    return canonicalWinner;
  }
  return canonicalWinner === cleanA ? cleanB : cleanA;
};

export const formatTossSummary = (match) => {
  const winner = match?.toss?.winner;
  const decision = match?.toss?.decision;
  if (
    typeof winner === "string" &&
    winner.trim() &&
    (decision === "bat" || decision === "bowl")
  ) {
    return `Toss: ${winner.trim()} won and elected to ${decision}.`;
  }
  return "Toss information unavailable";
};

export const getTeamsForInnings = (match, innings) => {
  if (!match) return { battingTeam: null, bowlingTeam: null };
  const teamA = typeof match.teamA === "string" && match.teamA.trim() ? match.teamA.trim() : null;
  const teamB = typeof match.teamB === "string" && match.teamB.trim() ? match.teamB.trim() : null;
  const targetInnings =
    Number.isSafeInteger(innings) && innings >= 1
      ? innings
      : Number.isSafeInteger(match.currentInnings) && match.currentInnings >= 1
      ? match.currentInnings
      : null;

  if (!targetInnings) {
    return { battingTeam: null, bowlingTeam: null };
  }

  // Prefer explicit backend-provided batting/bowling teams when querying current innings
  if (
    targetInnings === (match.currentInnings || 1) &&
    typeof match.battingTeam === "string" &&
    match.battingTeam.trim() &&
    typeof match.bowlingTeam === "string" &&
    match.bowlingTeam.trim()
  ) {
    return {
      battingTeam: match.battingTeam.trim(),
      bowlingTeam: match.bowlingTeam.trim(),
    };
  }

  if (!teamA || !teamB) {
    return { battingTeam: null, bowlingTeam: null };
  }

  const tossFirst = match?.toss
    ? resolveBattingFirstFromToss({
        teamA,
        teamB,
        winner: match.toss.winner,
        decision: match.toss.decision,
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

  // Test match follow-on: when enforced, team batting second bats again in innings 3
  const followOnEnforced =
    match?.format === "Test" && match?.testState?.followOn?.enforced === true;
  if (followOnEnforced) {
    if (targetInnings === 1 || targetInnings === 4) {
      return { battingTeam: firstTeam, bowlingTeam: secondTeam };
    }
    if (targetInnings === 2 || targetInnings === 3) {
      return { battingTeam: secondTeam, bowlingTeam: firstTeam };
    }
  }

  const isOdd = targetInnings % 2 === 1;

  return {
    battingTeam: isOdd ? firstTeam : secondTeam,
    bowlingTeam: isOdd ? secondTeam : firstTeam,
  };
};

export const isInningsDeclared = (match, innings) => {
  const declarations = match?.testState?.declarations;
  if (!Array.isArray(declarations) || !Number.isSafeInteger(innings)) return false;
  return declarations.some((d) => d && d.innings === innings);
};

export const deriveMatchStatsFromBalls = (balls = [], fallbackMatch = null) => {
  const inningsMap = new Map();

  for (const ball of balls) {
    const inn = ball.innings || 1;
    if (!inningsMap.has(inn)) {
      inningsMap.set(inn, {
        innings: inn,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        extras: 0,
        batters: new Map(),
        bowlers: new Map(),
        oversByBowler: new Map(),
        recentBalls: [],
      });
    }
    const entry = inningsMap.get(inn);
    const totalRuns = Number.isFinite(ball.totalRuns)
      ? ball.totalRuns
      : (ball.runs || 0) + (ball.extras || 0);
    const batterRuns = ball.runs || 0;
    const isLegal =
      ball.isLegalDelivery !== false &&
      ball.extrasType !== "wide" &&
      ball.extrasType !== "no-ball";
    const isWide = ball.extrasType === "wide";
    const isNoBall = ball.extrasType === "no-ball";
    const isNonCountedWicket =
      ball.wicketType &&
      ["retired hurt", "retired ill", "absent hurt", "absent ill"].includes(
        ball.wicketType.toLowerCase()
      );

    entry.runs += totalRuns;
    entry.extras += ball.extras || 0;
    if (isLegal) entry.legalBalls += 1;
    if (ball.isWicket && !isNonCountedWicket) entry.wickets += 1;
    entry.recentBalls.push(ball);

    if (ball.batsman) {
      if (!entry.batters.has(ball.batsman)) {
        entry.batters.set(ball.batsman, {
          name: ball.batsman,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          out: false,
          wicketType: null,
          bowler: null,
        });
      }
      const batter = entry.batters.get(ball.batsman);
      const allowsBatterBoundary = !ball.extrasType || ball.extrasType === "no-ball";
      batter.runs += batterRuns;
      if (!isWide) batter.balls += 1;
      if (batterRuns === 4 && allowsBatterBoundary) batter.fours += 1;
      if (batterRuns === 6 && allowsBatterBoundary) batter.sixes += 1;
      if (ball.isWicket) {
        batter.out = true;
        batter.wicketType = ball.wicketType || "out";
        batter.bowler = ball.bowler || null;
      }
    }

    if (ball.bowler) {
      if (!entry.bowlers.has(ball.bowler)) {
        entry.bowlers.set(ball.bowler, {
          name: ball.bowler,
          legalBalls: 0,
          maidens: 0,
          runs: 0,
          wickets: 0,
          wides: 0,
          noBalls: 0,
        });
      }
      const bowler = entry.bowlers.get(ball.bowler);
      if (isLegal) bowler.legalBalls += 1;
      const concededToBowler =
        ball.extrasType === "bye" || ball.extrasType === "leg-bye" ? 0 : totalRuns;
      bowler.runs += concededToBowler;
      if (isBowlerCreditedWicket(ball)) {
        bowler.wickets += 1;
      }
      if (isWide) bowler.wides += Number.isSafeInteger(ball.extras) && ball.extras > 0 ? ball.extras : 1;
      if (isNoBall) bowler.noBalls += Number.isSafeInteger(ball.extras) && ball.extras > 0 ? ball.extras : 1;

      if (Number.isSafeInteger(ball.over) && ball.over >= 0) {
        const overKey = `${ball.bowler}::${ball.over}`;
        let overEntry = entry.oversByBowler.get(overKey);
        if (!overEntry) {
          overEntry = { bowler: ball.bowler, legalBalls: 0, runsConceded: 0 };
          entry.oversByBowler.set(overKey, overEntry);
        }
        if (isLegal) overEntry.legalBalls += 1;
        overEntry.runsConceded += concededToBowler;
      }
    }
  }

  const inningsList = [...inningsMap.values()]
    .sort((a, b) => a.innings - b.innings)
    .map((entry) => {
      for (const overEntry of entry.oversByBowler.values()) {
        if (overEntry.legalBalls === 6 && overEntry.runsConceded === 0) {
          const bowler = entry.bowlers.get(overEntry.bowler);
          if (bowler) bowler.maidens += 1;
        }
      }

      return {
        innings: entry.innings,
        runs: entry.runs,
        wickets: entry.wickets,
        legalBalls: entry.legalBalls,
        overs: formatOvers(entry.legalBalls),
        runRate: calculateRunRate(entry.runs, entry.legalBalls),
        extras: entry.extras,
        batters: [...entry.batters.values()],
        bowlers: [...entry.bowlers.values()],
        recentBalls: entry.recentBalls,
      };
    });

  const currentInningsNum =
    fallbackMatch?.currentInnings ||
    (inningsList.length > 0 ? inningsList[inningsList.length - 1].innings : 1);
  const currentInningsSummary =
    inningsList.find((i) => i.innings === currentInningsNum) || null;
  const lastBall = balls.length > 0 ? balls[balls.length - 1] : null;

  return {
    inningsList,
    currentInningsSummary,
    lastBall,
  };
};

export const decodeJwtPayload = (token) => {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const json = atob(padded);
    return JSON.parse(json);
  } catch {
    return null;
  }
};

export const isTokenExpired = (token) => {
  const payload = decodeJwtPayload(token);
  if (!payload) return true;
  if (typeof payload.exp !== "number") return false;
  return Date.now() >= payload.exp * 1000;
};

export const utf8ByteLength = (str = "") => new TextEncoder().encode(str).length;
