// Layered deterministic question classifier for Ask Match Intelligence Engine.
// Layers: normalize -> entities -> innings -> time/over ref -> mode -> metric intent -> validation.

const TYPO_REPLACEMENTS = [
  [/\binings\b/g, "innings"],
  [/\binning\b/g, "innings"],
  [/\binnigs\b/g, "innings"],
  [/\binngis\b/g, "innings"],
  [/\bscrore\b/g, "score"],
  [/\bscor\b/g, "score"],
  [/\bscre\b/g, "score"],
  [/\bbattting\b/g, "batting"],
  [/\bbating\b/g, "batting"],
  [/\bbowlign\b/g, "bowling"],
  [/\bbowilng\b/g, "bowling"],
  [/\bwickts\b/g, "wickets"],
  [/\bwikets\b/g, "wickets"],
  [/\bwcket\b/g, "wicket"],
  [/\bpredicition\b/g, "prediction"],
  [/\bprediciton\b/g, "prediction"],
  [/\bpredection\b/g, "prediction"],
  [/\bforcast\b/g, "forecast"],
  [/\bprojcted\b/g, "projected"],
  [/\brunrate\b/g, "run rate"],
  [/\bstrke\b/g, "strike"],
  [/\beconmy\b/g, "economy"],
  [/\bpartnrship\b/g, "partnership"],
  [/\bboundries\b/g, "boundaries"],
  [/\bpower play\b/g, "powerplay"],
  [/\bhappend\b/g, "happened"],
  [/\bhappnd\b/g, "happened"],
  [/\bopned\b/g, "opened"],
  [/\bscroe\b/g, "score"],
  [/\bscoer\b/g, "score"],
  [/\bbatsmen\b/g, "batsman"],
  [/\bhow much runs\b/g, "how many runs"],
  [/\bhow many run\b/g, "how many runs"],
  [/\b1st\s+inn\b/g, "1st innings"],
  [/\b2nd\s+inn\b/g, "2nd innings"]
];

const CARDINAL_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50
};

const ORDINAL_WORDS = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15,
  sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20,
  thirtieth: 30, fortieth: 40, fiftieth: 50
};

const TENS_WORDS = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50
};

export const parseValidOverNumber = (value) => {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(num) || num < 1 || num > 120) {
    return null;
  }
  return num;
};

const parseWordOrNumber = (raw) => {
  if (!raw) return null;
  const cleaned = String(raw).toLowerCase().trim().replace(/-/g, " ").replace(/\s+/g, " ");
  if (/^\d+(?:st|nd|rd|th)?$/.test(cleaned)) {
    return parseValidOverNumber(cleaned.replace(/(?:st|nd|rd|th)$/, ""));
  }
  if (ORDINAL_WORDS[cleaned] !== undefined) {
    return ORDINAL_WORDS[cleaned];
  }
  if (CARDINAL_WORDS[cleaned] !== undefined) {
    return CARDINAL_WORDS[cleaned];
  }
  const parts = cleaned.split(" ");
  if (parts.length === 2 && TENS_WORDS[parts[0]] !== undefined) {
    const unit = ORDINAL_WORDS[parts[1]] ?? CARDINAL_WORDS[parts[1]];
    if (unit && unit >= 1 && unit <= 9) {
      return TENS_WORDS[parts[0]] + unit;
    }
  }
  return null;
};

export const normalizeQuestion = (question) => {
  let text = String(question || "")
    .toLowerCase()
    .replace(/[^\w\s'.?/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  for (const [pattern, replacement] of TYPO_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }
  return text;
};

export const extractRequestedInnings = (question, context = null) => {
  const text = normalizeQuestion(question);

  if (/\b(?:1st|first)\s+innings\b|\binnings\s*(?:1|one)\b/.test(text)) {
    return 1;
  }
  if (/\b(?:2nd|second)\s+innings\b|\binnings\s*(?:2|two)\b/.test(text)) {
    return 2;
  }
  if (/\b(?:3rd|third)\s+innings\b|\binnings\s*(?:3|three)\b/.test(text)) {
    return 3;
  }
  if (/\b(?:4th|fourth)\s+innings\b|\binnings\s*(?:4|four)\b/.test(text)) {
    return 4;
  }

  const numericMatch = /\binnings\s*(\d+)\b/.exec(text);
  if (numericMatch) {
    const parsed = Number(numericMatch[1]);
    if (Number.isSafeInteger(parsed) && parsed >= 1) {
      return parsed;
    }
  }

  if (/\bprevious\s+innings\b|\blast\s+innings\b/.test(text)) {
    const cur = context?.score?.innings;
    if (Number.isSafeInteger(cur) && cur > 1) {
      return cur - 1;
    }
    return 1;
  }
  if (/\bcurrent\s+innings\b|\bthis\s+innings\b/.test(text)) {
    const cur = context?.score?.innings;
    if (Number.isSafeInteger(cur) && cur >= 1) {
      return cur;
    }
  }

  if (/\b(?:batted|batting|bowled|bowling|played)\s+first\b/.test(text)) {
    return 1;
  }
  if (/\b(?:batted|batting|bowled|bowling|played)\s+second\b/.test(text)) {
    return 2;
  }

  return null;
};

const collectKnownPlayers = (context) => {
  const names = new Set();
  for (const p of context?.playerScores || []) {
    if (p?.name) names.add(p.name);
  }
  for (const list of Object.values(context?.playerScoresByInnings || {})) {
    for (const p of list || []) {
      if (p?.name) names.add(p.name);
    }
  }
  for (const b of context?.bowlingFigures || []) {
    if (b?.name) names.add(b.name);
  }
  for (const list of Object.values(context?.bowlingByInnings || {})) {
    for (const b of list || []) {
      if (b?.name) names.add(b.name);
    }
  }
  if (context?.currentBatters?.striker) names.add(context.currentBatters.striker);
  if (context?.currentBatters?.nonStriker) names.add(context.currentBatters.nonStriker);
  if (context?.currentBowler) names.add(context.currentBowler);
  return [...names].sort((a, b) => b.length - a.length);
};

export const extractEntities = (normalizedText, context) => {
  const matchedPlayers = [];
  const allPlayers = collectKnownPlayers(context);
  for (const name of allPlayers) {
    const nameLower = name.toLowerCase();
    const parts = nameLower.split(/\s+/).filter((p) => p.length >= 4);
    const lastName = parts.length > 1 ? parts[parts.length - 1] : null;
    const matched =
      normalizedText.includes(nameLower) ||
      (lastName && new RegExp(`\\b${lastName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(normalizedText));
    if (matched) {
      if (!matchedPlayers.some((existing) => existing.toLowerCase() === nameLower)) {
        matchedPlayers.push(name);
      }
    }
  }

  const matchedTeams = [];
  for (const team of [context?.match?.teamA, context?.match?.teamB]) {
    if (typeof team === "string" && team.trim()) {
      const tLower = team.trim().toLowerCase();
      if (normalizedText.includes(tLower)) {
        matchedTeams.push(team.trim());
      }
    }
  }

  return { players: matchedPlayers, teams: matchedTeams };
};

export const extractOverReference = (normalizedText) => {
  // 1. Next N overs forecast ("next 5 overs", "next five overs")
  const nextOversMatch = /\bnext\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+overs?\b/.exec(
    normalizedText
  );
  if (nextOversMatch) {
    const count = parseWordOrNumber(nextOversMatch[1]);
    if (count && count <= 50) {
      return { kind: "next_n_overs", count };
    }
  }

  // 2. Last / previous N overs ("last 3 overs", "last five overs", "previous 4 overs")
  const lastNOversMatch = /\b(?:last|previous|past)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+overs?\b/.exec(
    normalizedText
  );
  if (lastNOversMatch) {
    const count = parseWordOrNumber(lastNOversMatch[1]);
    if (count && count <= 50) {
      return { kind: "last_n_overs", count };
    }
  }

  // 3. Explicit over range ("overs 10 to 15", "overs 1-5", "from over 10 to over 15", "between overs 5 and 10")
  const rangeMatch =
    /\b(?:from\s+)?(?:overs?\s+)(\d+)\s*(?:to|through|and|-)\s*(?:over\s+)?(\d+)\b/.exec(
      normalizedText
    );
  if (rangeMatch) {
    const startOver = parseValidOverNumber(rangeMatch[1]);
    const endOver = parseValidOverNumber(rangeMatch[2]);
    if (startOver && endOver && endOver >= startOver) {
      return { kind: "over_range", startOver, endOver };
    }
  }

  // 4. Specific over number — numeric after "over / over number / over no"
  const afterOverMatch = /\bover\s+(?:number|no\.?|#)?\s*(\d+)\b/.exec(normalizedText);
  if (afterOverMatch) {
    const over = parseValidOverNumber(afterOverMatch[1]);
    if (over) {
      return { kind: "specific_over", over };
    }
  }

  // 5. Numeric ordinal before "over" ("15th over", "1st over", "2nd over", "3rd over")
  const ordinalBeforeOver = /\b(\d+)(?:st|nd|rd|th)\s+over\b/.exec(normalizedText);
  if (ordinalBeforeOver) {
    const over = parseValidOverNumber(ordinalBeforeOver[1]);
    if (over) {
      return { kind: "specific_over", over };
    }
  }

  // 6. Word ordinal before "over" ("fifteenth over", "twenty-first over", "fifth over")
  const ordinalWordList =
    "(?:(?:twenty|thirty|forty|fifty)[\\s-]+)?(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth|fortieth|fiftieth)";
  const wordOrdinalBeforeOver = new RegExp(`\\b(${ordinalWordList})\\s+over\\b`).exec(normalizedText);
  if (wordOrdinalBeforeOver) {
    const over = parseWordOrNumber(wordOrdinalBeforeOver[1]);
    if (over) {
      return { kind: "specific_over", over };
    }
  }

  // 7. Standalone ordinal referring to an over ("in the 15th", "during the 15th", "of the 15th")
  // Exclude "1st/2nd/3rd/4th innings"
  const standaloneOrdinal = /\b(?:in|during|of|for)\s+the\s+(\d+(?:st|nd|rd|th))(?!\s+innings)\b/.exec(
    normalizedText
  );
  if (standaloneOrdinal) {
    const over = parseWordOrNumber(standaloneOrdinal[1]);
    if (over) {
      return { kind: "specific_over", over };
    }
  }

  // 8. Relative over references
  if (/\b(?:next|upcoming|coming)\s+over\b/.test(normalizedText)) {
    return { kind: "next_over", count: 1 };
  }
  if (/\b(?:current|this|present|ongoing)\s+over\b/.test(normalizedText)) {
    return { kind: "current_over" };
  }
  if (/\b(?:previous|last)\s+over\b/.test(normalizedText)) {
    return { kind: "previous_over" };
  }

  return null;
};

export const extractTimeReference = (normalizedText) => {
  const overRef = extractOverReference(normalizedText);
  if (overRef) {
    return overRef;
  }
  if (/\bpowerplay\b/.test(normalizedText) && /\bdeath\s+overs?\b/.test(normalizedText)) {
    return { kind: "phase_comparison" };
  }
  if (/\bpowerplay\b/.test(normalizedText)) {
    return { kind: "phase", phase: "powerplay" };
  }
  if (/\bmiddle\s+overs?\b/.test(normalizedText)) {
    return { kind: "phase", phase: "middle" };
  }
  if (/\bdeath\s+overs?\b|\bfinal\s+overs?\b|\bslog\s+overs?\b/.test(normalizedText)) {
    return { kind: "phase", phase: "death" };
  }
  if (/\b(?:by the end of the match|end of the match|final match score|full match|finish the match)\b/.test(normalizedText)) {
    return { kind: "end_of_match" };
  }
  if (/\b(?:by the end of|final|finish|total will|end of (?:the|this) innings)\b/.test(normalizedText)) {
    return { kind: "final_innings" };
  }
  return { kind: "current" };
};

export const detectQuestionMode = (normalizedText) => {
  if (
    /\b(?:predict|prediction|forecast|projected|projection|estimate|estimated|expected|expect|likely|probability|chances?|odds|may reach|might reach|may score|might score|could score|could reach|who will win|will .* win|can .* win|can .* chase|better chance of winning|will .* score|will they|what score will|going to score|how much .* will|how many .* will|do you think .* win)\b/.test(
      normalizedText
    )
  ) {
    return "prediction";
  }
  if (/\b(?:compare|comparison|vs\b|versus|better|more runs than|higher than|between .* and)\b/.test(normalizedText)) {
    return "comparison";
  }
  if (/\b(?:momentum|controlling|quickly enough|should .* accelerate|accelerate|match situation|state of play|who is on top|dominating|ahead)\b/.test(normalizedText)) {
    return "analysis";
  }
  return "fact";
};

export const analyzeQuestion = (question, context = null, previousQuestion = null) => {
  const normalized = normalizeQuestion(question);
  const innings = extractRequestedInnings(normalized, context);
  const entities = extractEntities(normalized, context);
  const timeRef = extractTimeReference(normalized);
  const mode = detectQuestionMode(normalized);

  // Follow-up resolution when user asks e.g. "what about 2nd innings?" or "and his strike rate?"
  if (previousQuestion && typeof previousQuestion === "string" && previousQuestion.trim()) {
    const isShortFollowUp =
      /^(?:and\b|what about\b|how about\b|same for\b|in the\b)/i.test(normalized) &&
      normalized.split(" ").length <= 8;
    if (isShortFollowUp) {
      const prev = analyzeQuestion(previousQuestion, context, null);
      if (prev.intent) {
        const mergedEntities =
          entities.players.length > 0 ? entities : prev.entities;
        const mergedInnings = innings !== null ? innings : prev.innings;
        const mergedMeta = {
          ...prev.meta,
          ...(timeRef.kind === "specific_over" ? { over: timeRef.over } : {})
        };
        if (/\bstrike rate\b/.test(normalized) && mergedEntities.players.length > 0) {
          return { normalized, intent: "player_strike_rate", innings: mergedInnings, entities: mergedEntities, timeRef, mode: "fact", meta: mergedMeta };
        }
        if (/\bboundaries|fours|sixes\b/.test(normalized) && mergedEntities.players.length > 0) {
          return {
            normalized,
            intent: /\bsixes\b/.test(normalized) ? "player_sixes" : "player_boundaries",
            innings: mergedInnings,
            entities: mergedEntities,
            timeRef,
            mode: "fact",
            meta: mergedMeta
          };
        }
        if (innings !== null || timeRef.kind === "specific_over") {
          return { normalized, intent: prev.intent, innings: mergedInnings, entities: mergedEntities, timeRef: timeRef.kind !== "current" ? timeRef : prev.timeRef, mode: prev.mode, meta: mergedMeta };
        }
      }
    }
  }

  let intent = null;
  let meta = {};

  // --- LAYER 1: Explicit Specific Over & Range Routing (never overridden by generic "score"!) ---
  if (timeRef.kind === "specific_over") {
    meta = { over: timeRef.over };
    if (mode === "prediction") {
      intent = "specific_over_forecast";
    } else if (/\b(?:who bowled|which bowler|bowler in|bowled the)\b/.test(normalized)) {
      intent = "specific_over_bowler";
    } else if (/\b(?:wickets?|outs?)\b/.test(normalized) && !/\b(?:runs?|scored?|score|happened|summary|details?)\b/.test(normalized)) {
      intent = "specific_over_wickets";
    } else if (/\b(?:boundaries|fours|4s|sixes|6s)\b/.test(normalized) && !/\b(?:happened|summary|details?|score)\b/.test(normalized)) {
      intent = "specific_over_boundaries";
    } else {
      intent = "specific_over_summary";
    }
  } else if (timeRef.kind === "over_range") {
    intent = "over_range_summary";
    meta = { startOver: timeRef.startOver, endOver: timeRef.endOver };
  } else if (timeRef.kind === "last_n_overs") {
    intent = "last_n_overs_summary";
    meta = { count: timeRef.count };
  } else if (timeRef.kind === "current_over") {
    if (mode === "prediction") {
      intent = "specific_over_forecast";
      const curBalls = context?.score?.legalBalls ?? 0;
      meta = { over: Math.floor(curBalls / 6) + 1 };
    } else {
      intent = "current_over_summary";
    }
  } else if (timeRef.kind === "phase_comparison") {
    intent = "phase_comparison";
  }

  // --- LAYER 2: Forecasting & Predictions ---
  if (!intent && mode === "prediction") {
    if (timeRef.kind === "next_n_overs") {
      intent = "next_n_overs_forecast";
      meta = { oversAhead: timeRef.count };
    } else if (timeRef.kind === "next_over") {
      intent = "next_over_forecast";
    } else if (/\b(?:expected|projected|predicted)\s+run\s*rate\b|\bwhat run rate.*(?:expect|need|will)\b/.test(normalized)) {
      intent = "expected_run_rate";
    } else if (/\b(?:wickets?)\b/.test(normalized) && /\b(?:final|end|total|finish|fall)\b/.test(normalized)) {
      intent = "projected_wickets";
    } else if (
      /\b(?:win probability|chances?|chasing probability|odds|likely.*win|who will win|who is likely to win|will .* win|can .* win|can .* chase|better chance of winning|predicted winner|forecast winner|do you think .* win)\b/.test(
        normalized
      )
    ) {
      intent = "likely_winner";
    } else if (/\b(?:expected|predicted|projected).*(?:runs? required|runs? to win|to win)\b/.test(normalized)) {
      intent = "expected_runs_to_win";
    } else if (
      innings === 1 &&
      /\b(?:highest|most|top)\s+score\b/.test(normalized) &&
      !/\b(?:batter|batsman|player|who)\b/.test(normalized)
    ) {
      intent = "ambiguous_innings_highest_score";
      meta = { innings: 1, predictive: true };
    } else if (
      timeRef.kind === "end_of_match" ||
      (/\b(?:match|both innings)\b/.test(normalized) && /\b(?:score|total|runs?|end|finish)\b/.test(normalized))
    ) {
      intent = "projected_match_score";
    } else if (/\b(?:score|total|runs?|make|reach|get|post|finish|end)\b/.test(normalized)) {
      intent = "projected_innings_score";
    } else if (/\b(?:chase|win)\b/.test(normalized)) {
      intent = "likely_winner";
    }
  }

  // --- LAYER 3: Ambiguous highest score without player word ---
  if (
    !intent &&
    innings !== null &&
    /\b(?:what|which)\s+(?:is|was|will be)\s+(?:the\s+)?highest\s+score\b/.test(normalized) &&
    !/\b(?:batter|batsman|player|individual|who)\b/.test(normalized)
  ) {
    intent = "ambiguous_innings_highest_score";
    meta = { innings, predictive: mode === "prediction" };
  }

  // --- LAYER 4: Match Result & Analysis ---
  if (!intent && /\b(?:who won|winner|match result|result of the match|final result|did .* win|tied)\b/.test(normalized)) {
    intent = "match_result";
  }
  if (!intent && /\b(?:momentum|who has the edge|who is ahead|who is on top|dominating)\b/.test(normalized)) {
    intent = "momentum_analysis";
  }
  if (!intent && /\b(?:should .* accelerate|need to accelerate|accelerate|push the pace|increase.*rate)\b/.test(normalized)) {
    intent = "acceleration_advice";
  }
  if (!intent && /\b(?:scoring quickly enough|fast enough|pace good enough|keeping up with.*rate)\b/.test(normalized)) {
    intent = "scoring_pace_analysis";
  }
  if (!intent && /\b(?:bowling.*controlling|bowlers?.*controlling|controlling the match|bowling on top)\b/.test(normalized)) {
    intent = "bowling_control_analysis";
  }
  if (!intent && /\b(?:which batter is playing better|who is playing better|compare .*batters?|batter comparison)\b/.test(normalized)) {
    intent = "batter_comparison";
  }
  if (!intent && /\b(?:compare .*bowlers?|bowler comparison|which bowler is better)\b/.test(normalized)) {
    intent = "bowler_comparison";
  }
  if (!intent && /\b(?:match situation|current situation|how is the match going|who is in a better position)\b/.test(normalized)) {
    intent = "match_situation";
  }

  // --- LAYER 5: Bowling Statistics ---
  if (!intent && /\b(?:most economical|best economy|lowest economy)\b/.test(normalized)) {
    intent = "most_economical_bowler";
  }
  if (!intent && /\b(?:most wickets|leading wicket|top wicket|best bowler|highest wicket|highest wicket[- ]taker)\b/.test(normalized)) {
    if (/\bover\b/.test(normalized)) {
      intent = "most_wickets_over";
    } else {
      intent = "leading_wicket_taker";
    }
  }
  if (!intent && /\b(?:bowling extras?|extras? conceded|wides?.*bowler|no[- ]?balls?.*bowler)\b/.test(normalized)) {
    intent = "bowling_extras";
  }
  if (!intent && /\b(?:bowling average)\b/.test(normalized)) {
    intent = "bowler_average";
  }
  if (!intent && /\b(?:bowling strike rate)\b/.test(normalized)) {
    intent = "bowler_strike_rate";
  }
  if (!intent && /\b(?:maidens?)\b/.test(normalized)) {
    intent = "bowler_maidens";
  }
  if (!intent && /\b(?:economy(?: rate)?)\b/.test(normalized)) {
    intent = "bowler_economy";
  }
  if (!intent && /\b(?:overs? bowled|how many overs did .* bowl)\b/.test(normalized)) {
    intent = "bowler_overs";
  }
  if (!intent && /\b(?:bowling figures?|bowling stats?|bowlers?)\b/.test(normalized)) {
    intent = "bowling_figures";
  }

  // --- LAYER 6: Phase & Over Breakdown ---
  if (
    !intent &&
    (
      /\b(?:most productive over|biggest over|highest[- ]scoring over|best over|most runs in an over)\b/.test(normalized) ||
      (/\bover\b/.test(normalized) && /\b(?:most productive|highest scoring|biggest|most runs)\b/.test(normalized))
    )
  ) {
    intent = "most_productive_over";
  }
  if (!intent && /\b(?:over[- ]by[- ]over|overs? breakdown|every over)\b/.test(normalized)) {
    intent = "over_by_over";
  }
  if (!intent && timeRef.kind === "phase") {
    intent = "phase_score";
    meta = { phase: timeRef.phase };
  }
  if (!intent && timeRef.kind === "previous_over" && /\b(?:what|happened|summary|events?|details?)\b/.test(normalized)) {
    intent = "previous_over_summary";
  }
  if (!intent && timeRef.kind === "previous_over" && /\b(?:runs?|score|show)\b/.test(normalized)) {
    intent = "last_over_runs";
  }
  if (!intent && /\b(?:compare.*innings|innings comparison|difference between.*innings|1st.*vs.*2nd)\b/.test(normalized)) {
    intent = "innings_comparison";
  }

  // --- LAYER 7: Batting Statistics ---
  if (
    !intent &&
    /\b(?:opening partnership|first wicket stand|first partnership|1st wicket partnership|opening stand)\b/.test(normalized)
  ) {
    intent = "opening_partnership";
  }
  if (
    !intent &&
    /\b(?:first batsman|first batter|who opened|opened batting|openers?|opening batters?|opening batsman|who started batting)\b/.test(normalized)
  ) {
    intent = "opening_batters";
  }
  if (
    !intent &&
    /\b(?:fall of wickets?|fow|when did wickets? fall|wicket timings?)\b/.test(normalized)
  ) {
    intent = "fall_of_wickets";
  }
  if (
    !intent &&
    /\b(?:how did .* get out|who dismissed|how was .* out|dismissal of)\b/.test(normalized)
  ) {
    intent = "player_dismissal";
  }
  if (!intent && /\b(?:partnership|stand)\b/.test(normalized)) {
    intent = "partnership";
  }
  if (!intent && /\b(?:batting order|order of batters?|who batted where|lineup)\b/.test(normalized)) {
    intent = "batting_order";
  }
  if (!intent && /\b(?:sixes|6s|how many sixes|most sixes)\b/.test(normalized)) {
    intent = "player_sixes";
  }
  if (!intent && /\b(?:boundaries|fours|4s|how many fours)\b/.test(normalized)) {
    intent = "player_boundaries";
  }
  if (!intent && /\b(?:strike rate)\b/.test(normalized)) {
    intent = "player_strike_rate";
  }
  if (
    !intent &&
    (
      /\b(?:top|highest|leading)\s+(?:run[- ]?)?scorer\b/.test(normalized) ||
      /\bmost runs\b/.test(normalized) ||
      /\b(?:highest|most)\s+scoring\s+batter\b/.test(normalized) ||
      /\bbatter\s+(?:who\s+)?scores?\s+(?:the\s+)?(?:highest|most)\b/.test(normalized) ||
      /\b(?:who|which\s+(?:batter|batsman|player))\s+(?:has\s+)?scored?\s+(?:the\s+)?(?:highest|most)\b/.test(normalized) ||
      /\b(?:top|highest|best)\s+(?:batter|batsman)\b/.test(normalized)
    )
  ) {
    intent = "top_scorer";
  }
  if (
    !intent &&
    entities.players.length > 0 &&
    /\b(?:how many runs|runs?|scored?|made|stats?)\b/.test(normalized) &&
    !/\bhow many runs (?:has|did)\b/.test(normalized)
  ) {
    intent = "player_runs";
  }

  // --- LAYER 8: Live Match Info ---
  if (!intent && /\b(?:required run rate|rrr|needed per over|asking rate)\b/.test(normalized)) {
    intent = "required_run_rate";
  }
  if (!intent && /\b(?:required to win|runs? to win|runs? needed|need to win)\b/.test(normalized)) {
    intent = "runs_to_win";
  }
  if (!intent && /\b(?:target|chase)\b/.test(normalized) && !/\b(?:probability|chance|likely|win)\b/.test(normalized)) {
    intent = "target";
  }
  if (!intent && /\b(?:run rate|run-rate|current rr|crr)\b/.test(normalized)) {
    intent = "run_rate";
  }
  if (!intent && /\b(?:wickets? (?:are )?remaining|wickets? left|wickets? in hand|how many wickets.*left)\b/.test(normalized)) {
    intent = "wickets_remaining";
  }
  if (!intent && /\b(?:overs? (?:are )?remaining|overs? left|how many overs.*left|balls? left|balls? remaining)\b/.test(normalized)) {
    intent = "overs_remaining";
  }
  if (!intent && /\b(?:overs? completed|how many overs.*bowled|overs? bowled so far)\b/.test(normalized)) {
    intent = "overs_completed";
  }
  if (!intent && /\b(?:which innings|what innings|current innings)\b/.test(normalized)) {
    intent = "current_innings";
  }
  if (!intent && /\b(?:current batters?|who is currently batting|who's currently batting|at the crease)\b/.test(normalized)) {
    intent = "current_batters";
  }
  if (!intent && /\b(?:current bowler|who is currently bowling|who's currently bowling|bowling now)\b/.test(normalized)) {
    intent = "current_bowler";
  }
  if (
    !intent &&
    /\b(?:batting team|which team (?:is |was )?batt(?:ing|ed)|which team bats|who (?:is |was )?batting|who batted|who plays batting|who played batting|who bats first|batting first|batted first)\b/.test(
      normalized
    )
  ) {
    intent = "batting_team";
  }
  if (
    !intent &&
    /\b(?:bowling team|which team (?:is |was )?bowl(?:ing|ed)|which team bowls|who (?:is |was )?bowling|who bowled|who plays bowling|who played bowling|who bowls first|bowling first|bowled first)\b/.test(
      normalized
    )
  ) {
    intent = "bowling_team";
  }
  if (!intent && /\b(?:total extras?|extras?)\b/.test(normalized)) {
    intent = "bowling_extras";
  }
  if (
    !intent &&
    (
      /\b(?:full|complete|overall|total|match)\s+score\b/.test(normalized) ||
      /\bboth\s+innings\b/.test(normalized) ||
      /\ball\s+innings\b/.test(normalized) ||
      /\beach\s+team\s+(?:score|scored)\b/.test(normalized) ||
      /\bhow\s+much\s+did\s+each\s+team\s+score\b/.test(normalized)
    )
  ) {
    intent = "match_score";
  }
  if (!intent && /\b(?:wickets?|outs?)\b/.test(normalized)) {
    intent = "wickets";
  }

  if (
    !intent &&
    entities.teams.length === 1 &&
    /\b(?:score|scored|runs?|total)\b/.test(normalized) &&
    mode === "fact"
  ) {
    const matchedTeam = entities.teams[0];
    const isTeamA =
      context?.match?.teamA &&
      matchedTeam.toLowerCase() === context.match.teamA.toLowerCase();
    return {
      normalized,
      intent: "innings_score",
      innings: innings ?? (isTeamA ? 1 : 2),
      entities,
      timeRef,
      mode,
      meta
    };
  }

  if (
    !intent &&
    mode === "fact" &&
    innings !== null &&
    /\b(?:score|total|runs?)\b/.test(normalized) &&
    !/\bhow many runs\b/.test(normalized) &&
    !/\bdid\s+.+\s+score\b/.test(normalized)
  ) {
    intent = "innings_score";
  }

  if (
    !intent &&
    mode === "fact" &&
    /\b(?:current score|score now|scoreline|what(?:'s| is) the score|show score|live score|score)\b/.test(
      normalized
    ) &&
    !/\bhow many runs\b/.test(normalized) &&
    !/\bdid\s+.+\s+score\b/.test(normalized) &&
    !/\bwill\b/.test(normalized)
  ) {
    intent = "current_score";
  }

  if (
    !intent &&
    mode === "prediction" &&
    /\b(?:score|total|runs?|match|innings)\b/.test(normalized)
  ) {
    intent = timeRef.kind === "end_of_match" ? "projected_match_score" : "projected_innings_score";
  }

  return {
    normalized,
    intent,
    innings,
    entities,
    timeRef,
    mode,
    meta
  };
};
