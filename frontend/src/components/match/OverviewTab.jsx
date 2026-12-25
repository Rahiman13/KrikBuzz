import { ArrowUpRight, Calendar, MapPin, Sparkles, Target, User } from "lucide-react";
import {
  calculateRunRate,
  formatDateTime,
  formatOvers,
  formatTossSummary,
  getTeamsForInnings,
  isInningsDeclared,
} from "../../utils/formatters";
import { StateMessage } from "../common/StateMessage";

export function OverviewTab({ match, derived, ballsCount, commentary = [], onSelectTab }) {
  const { currentInningsSummary, lastBall } = derived;
  const runRate = calculateRunRate(match.runs, match.legalBalls);
  const overs = formatOvers(match.legalBalls);
  const latestCommentary = commentary.length > 0 ? commentary[commentary.length - 1] : null;
  const currentInnings = match.currentInnings || 1;
  const { battingTeam, bowlingTeam } = getTeamsForInnings(match, currentInnings);
  const isCompleted = match.status === "completed";
  const isArchived = match.status === "archived";

  const topBatters = currentInningsSummary
    ? [...currentInningsSummary.batters].sort((a, b) => b.runs - a.runs).slice(0, 3)
    : [];
  const topBowlers = currentInningsSummary
    ? [...currentInningsSummary.bowlers]
        .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)
        .slice(0, 3)
    : [];

  return (
    <div className="space-y-8">
      {/* Verified Final Result Banner */}
      {match.status === "completed" && match.result?.summary ? (
        <div className="bg-[#102B24] text-white px-6 py-4 border-l-4 border-[#C8F169] flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-display text-xs font-bold uppercase tracking-[0.18em] text-[#C8F169]">
              Official Result
            </p>
            <p className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-tight leading-tight">
              {match.result.summary}
            </p>
          </div>
          {Array.isArray(match.inningsSummaries) && match.inningsSummaries.length > 1 ? (
            <div className="flex flex-wrap items-center gap-4 text-xs uppercase tracking-[0.1em] text-[#F4F1E8]/80 tabular-nums">
              {match.inningsSummaries.map((inn) => (
                <span key={inn.innings}>
                  Inn {inn.innings}:{" "}
                  <strong className="text-white text-sm">
                    {inn.runs}/{inn.wickets}
                    {isInningsDeclared(match, inn.innings) ? "d" : ""}
                  </strong>{" "}
                  ({inn.overs} ov)
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Bold Editorial Stat Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#D5CFC0] bg-white divide-x divide-y lg:divide-y-0 divide-[#E9E4D7]">
        <div className="p-5">
          <p className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#858B83]">
            Scoreline
          </p>
          <p className="font-display text-4xl sm:text-5xl font-extrabold text-[#102B24] mt-1 tabular-nums leading-none">
            {match.runs ?? 0}
            <span className="text-[#FF7048]">/</span>
            {match.wickets ?? 0}
          </p>
        </div>
        <div className="p-5">
          <p className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#858B83]">
            Overs Bowled
          </p>
          <p className="font-display text-4xl sm:text-5xl font-extrabold text-[#102B24] mt-1 tabular-nums leading-none">
            {overs}
          </p>
        </div>
        <div className="p-5">
          <p className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#858B83]">
            Current Run Rate
          </p>
          <p className="font-display text-4xl sm:text-5xl font-extrabold text-[#245C43] mt-1 tabular-nums leading-none">
            {runRate ?? "—"}
          </p>
        </div>
        <div className="p-5">
          <p className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#858B83]">
            Deliveries Logged
          </p>
          <p className="font-display text-4xl sm:text-5xl font-extrabold text-[#102B24] mt-1 tabular-nums leading-none">
            {ballsCount}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-7">
        {/* Main Editorial Column */}
        <div className="lg:col-span-2 space-y-7">
          {/* Dark Forest AI Callout */}
          {latestCommentary ? (
            <div className="bg-[#102B24] text-white p-6 border-l-4 border-[#C8F169]">
              <div className="flex items-center justify-between gap-3 mb-3">
                <span className="inline-flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-[0.18em] text-[#C8F169]">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  Latest From The Commentary Box
                </span>
                <button
                  type="button"
                  onClick={() => onSelectTab?.("commentary")}
                  className="inline-flex items-center gap-1 font-display text-xs font-bold uppercase tracking-[0.14em] text-[#F4F1E8]/80 hover:text-[#C8F169] cursor-pointer"
                >
                  Full Feed
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <p className="text-base sm:text-lg text-white leading-relaxed font-medium">
                <span className="inline-block mr-2.5 px-2 py-0.5 bg-[#C8F169] text-[#102B24] font-display text-xs font-extrabold tabular-nums">
                  {Math.max(0, (latestCommentary.over || 1) - 1)}.{latestCommentary.ball}
                </span>
                {latestCommentary.text}
              </p>
            </div>
          ) : null}

          {/* Last Recorded Crease Action */}
          {lastBall ? (
            <div className="border-t-2 border-[#102B24] bg-white border-x border-b border-x-[#D5CFC0] border-b-[#D5CFC0] p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 bg-[#102B24] text-[#C8F169] flex items-center justify-center">
                    <User className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#858B83]">
                      Last Batter
                    </p>
                    <p className="font-display text-lg font-extrabold uppercase text-[#102B24] leading-tight">
                      {lastBall.batsman}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 bg-[#245C43] text-white flex items-center justify-center">
                    <Target className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#858B83]">
                      Last Bowler
                    </p>
                    <p className="font-display text-lg font-extrabold uppercase text-[#102B24] leading-tight">
                      {lastBall.bowler}
                    </p>
                  </div>
                </div>
              </div>
              <span className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#858B83] tabular-nums">
                Over {lastBall.over}.{lastBall.ball} • Seq #{lastBall.seq}
              </span>
            </div>
          ) : null}

          {/* Key Performers */}
          {topBatters.length > 0 || topBowlers.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white border border-[#D5CFC0]">
                <div className="px-5 py-3 bg-[#102B24] flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold uppercase tracking-[0.14em] text-white">
                    Top Batters · {battingTeam ? `${battingTeam} · ` : ""}Inn {currentInningsSummary.innings}
                  </h3>
                  <button
                    type="button"
                    onClick={() => onSelectTab?.("scorecard")}
                    className="font-display text-xs font-bold uppercase tracking-[0.12em] text-[#C8F169] hover:underline cursor-pointer"
                  >
                    Card
                  </button>
                </div>
                <div className="divide-y divide-[#E9E4D7]">
                  {topBatters.map((b, idx) => (
                    <div
                      key={b.name}
                      className="px-5 py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-display text-lg font-extrabold text-[#858B83] w-4 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#102B24] truncate">
                            {b.name}
                            {!b.out ? (
                              <span className="text-[#FF7048] ml-1" title="Not out">
                                *
                              </span>
                            ) : null}
                          </p>
                          <p className="text-[11px] text-[#858B83] tabular-nums">
                            {b.fours} fours · {b.sixes} sixes
                          </p>
                        </div>
                      </div>
                      <div className="text-right tabular-nums shrink-0">
                        <span className="font-display text-2xl font-extrabold text-[#102B24]">
                          {b.runs}
                        </span>
                        <span className="text-xs text-[#858B83] ml-1">({b.balls})</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-[#D5CFC0]">
                <div className="px-5 py-3 bg-[#245C43] flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold uppercase tracking-[0.14em] text-white">
                    Top Bowlers · {bowlingTeam ? `${bowlingTeam} · ` : ""}Inn {currentInningsSummary.innings}
                  </h3>
                  <button
                    type="button"
                    onClick={() => onSelectTab?.("scorecard")}
                    className="font-display text-xs font-bold uppercase tracking-[0.12em] text-[#C8F169] hover:underline cursor-pointer"
                  >
                    Card
                  </button>
                </div>
                <div className="divide-y divide-[#E9E4D7]">
                  {topBowlers.map((b, idx) => (
                    <div
                      key={b.name}
                      className="px-5 py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-display text-lg font-extrabold text-[#858B83] w-4 tabular-nums">
                          {idx + 1}
                        </span>
                        <p className="text-sm font-bold text-[#102B24] truncate">{b.name}</p>
                      </div>
                      <div className="text-right tabular-nums shrink-0">
                        <span className="font-display text-2xl font-extrabold text-[#102B24]">
                          {b.wickets}
                          <span className="text-[#FF7048]">/</span>
                          {b.runs}
                        </span>
                        <span className="text-xs text-[#858B83] ml-1.5">
                          ({formatOvers(b.legalBalls)})
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <StateMessage
              compact
              title="Performers sheet awaiting first ball"
              description="Batting and bowling leaders are computed straight from persisted ball deliveries once play begins."
            />
          )}
        </div>

        {/* Right Editorial Sidebar */}
        <aside className="space-y-6">
          {/* Match Dossier */}
          <div className="bg-white border border-[#D5CFC0]">
            <div className="px-5 py-3 border-b-2 border-[#102B24]">
              <h2 className="font-display text-sm font-bold uppercase tracking-[0.16em] text-[#102B24]">
                Match Dossier
              </h2>
            </div>
            <dl className="divide-y divide-[#E9E4D7] text-sm">
              <div className="px-5 py-3 flex justify-between gap-3">
                <dt className="text-[#858B83] uppercase text-[11px] font-bold tracking-wider">ID</dt>
                <dd className="font-mono text-xs text-[#202522]">{match.matchId}</dd>
              </div>
              <div className="px-5 py-3 flex justify-between gap-3">
                <dt className="text-[#858B83] uppercase text-[11px] font-bold tracking-wider">Format</dt>
                <dd className="font-bold text-[#102B24]">{match.format}</dd>
              </div>
              <div className="px-5 py-3 flex justify-between gap-3">
                <dt className="text-[#858B83] uppercase text-[11px] font-bold tracking-wider">Status</dt>
                <dd className="font-bold text-[#102B24] capitalize">{match.status}</dd>
              </div>
              <div className="px-5 py-3 flex justify-between gap-3 items-start">
                <dt className="text-[#858B83] uppercase text-[11px] font-bold tracking-wider">
                  Toss
                </dt>
                <dd className="text-right text-xs text-[#202522] font-medium">
                  {match.toss?.winner && match.toss?.decision
                    ? `${match.toss.winner} won & elected to ${match.toss.decision}`
                    : formatTossSummary(match)}
                </dd>
              </div>
              {battingTeam && !isCompleted && !isArchived ? (
                <div className="px-5 py-3 flex justify-between gap-3">
                  <dt className="text-[#858B83] uppercase text-[11px] font-bold tracking-wider">
                    Batting Now
                  </dt>
                  <dd className="font-display text-sm font-extrabold uppercase text-[#245C43]">
                    {battingTeam}
                  </dd>
                </div>
              ) : null}
              {bowlingTeam && !isCompleted && !isArchived ? (
                <div className="px-5 py-3 flex justify-between gap-3">
                  <dt className="text-[#858B83] uppercase text-[11px] font-bold tracking-wider">
                    Bowling Now
                  </dt>
                  <dd className="font-display text-sm font-extrabold uppercase text-[#102B24]">
                    {bowlingTeam}
                  </dd>
                </div>
              ) : null}
              {Number.isSafeInteger(match?.target) && match.target >= 1 && !isCompleted ? (
                <div className="px-5 py-3 flex justify-between gap-3">
                  <dt className="text-[#858B83] uppercase text-[11px] font-bold tracking-wider">
                    Target
                  </dt>
                  <dd className="font-display text-base font-extrabold text-[#102B24] tabular-nums">
                    {match.target}
                  </dd>
                </div>
              ) : null}
              {match.format === "Test" && match.testState?.followOn?.decision ? (
                <div className="px-5 py-3 flex justify-between gap-3">
                  <dt className="text-[#858B83] uppercase text-[11px] font-bold tracking-wider">
                    Follow-On
                  </dt>
                  <dd className="text-right text-xs font-bold text-[#102B24] capitalize">
                    {match.testState.followOn.enforced ? "Enforced" : "Declined"} (lead{" "}
                    {match.testState.followOn.lead})
                  </dd>
                </div>
              ) : null}
              <div className="px-5 py-3 flex justify-between gap-3 items-start">
                <dt className="text-[#858B83] uppercase text-[11px] font-bold tracking-wider inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-[#245C43]" aria-hidden="true" />
                  Ground
                </dt>
                <dd className="text-right text-[#202522] font-medium">
                  {match.venue || "Unavailable"}
                </dd>
              </div>
              {match.updatedAt ? (
                <div className="px-5 py-3 flex justify-between gap-3 items-start">
                  <dt className="text-[#858B83] uppercase text-[11px] font-bold tracking-wider inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-[#245C43]" aria-hidden="true" />
                    Updated
                  </dt>
                  <dd className="text-right text-xs text-[#59605A]">
                    {formatDateTime(match.updatedAt)}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>

          {/* Interactive Action Promo */}
          <div className="bg-[#C8F169] text-[#102B24] p-6 border border-[#102B24]">
            <p className="font-display text-xs font-extrabold uppercase tracking-[0.18em] text-[#245C43]">
              Fan Zone
            </p>
            <h3 className="font-display text-2xl font-extrabold uppercase tracking-tight leading-tight mt-1">
              Call The Next Over
            </h3>
            <p className="text-xs text-[#102B24]/80 mt-2 leading-relaxed">
              Predict the run bucket before each over begins to score points on the live match leaderboard, or query Match AI.
            </p>
            <div className="grid grid-cols-2 gap-2.5 mt-5">
              <button
                type="button"
                onClick={() => onSelectTab?.("predictions")}
                className="px-3 py-2.5 bg-[#102B24] text-[#C8F169] font-display text-xs font-bold uppercase tracking-[0.14em] hover:bg-[#245C43] transition-colors cursor-pointer"
              >
                Predict Now
              </button>
              <button
                type="button"
                onClick={() => onSelectTab?.("ask")}
                className="px-3 py-2.5 border border-[#102B24] text-[#102B24] font-display text-xs font-bold uppercase tracking-[0.14em] hover:bg-[#102B24]/10 transition-colors cursor-pointer"
              >
                Ask Match AI
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
