import { Link } from "react-router-dom";
import { ArrowUpRight, MapPin } from "lucide-react";
import { StatusBadge } from "../common/StatusBadge";
import { TeamAvatar } from "../common/TeamAvatar";
import {
  calculateRunRate,
  formatOvers,
  getTeamsForInnings,
} from "../../utils/formatters";

export function MatchCard({ match, layout = "grid" }) {
  const hasScore =
    match.status === "live" ||
    match.status === "completed" ||
    match.status === "paused" ||
    (match.runs || 0) > 0 ||
    (match.legalBalls || 0) > 0;
  const overs = formatOvers(match.legalBalls);
  const runRate = calculateRunRate(match.runs, match.legalBalls);
  const currentInnings = match.currentInnings || 1;
  const { battingTeam, bowlingTeam } = getTeamsForInnings(match, currentInnings);
  const showActiveRoles =
    match.status !== "completed" &&
    match.status !== "archived" &&
    Boolean(battingTeam && bowlingTeam);

  /* FEATURED: Oversized broadcast scoreboard inside Deep Forest Hero */
  if (layout === "featured") {
    return (
      <Link
        to={`/match/${match.matchId}`}
        className="group block border border-white/15 bg-[#0B1F1A]/85 hover:border-[#C8F169] transition-colors relative overflow-hidden"
      >
        {/* Top electric lime broadcast stripe */}
        <div className="h-1 w-full bg-[#C8F169]" />

        {/* Subtle geometric cricket crease arc */}
        <svg
          className="pointer-events-none absolute -right-16 -bottom-24 w-72 h-72 text-[#245C43]/30"
          viewBox="0 0 200 200"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="100" cy="100" r="88" stroke="currentColor" strokeWidth="1.5" strokeDasharray="6 6" />
          <circle cx="100" cy="100" r="54" stroke="currentColor" strokeWidth="1.5" />
          <rect x="86" y="46" width="28" height="108" stroke="currentColor" strokeWidth="1.5" />
        </svg>

        <div className="relative p-5 sm:p-8 lg:p-10">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-white/10">
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusBadge status={match.status} variant="dark" />
              <span className="font-display text-xs font-bold uppercase tracking-[0.16em] px-2.5 py-1 border border-white/20 text-[#F4F1E8]">
                {match.format}
              </span>
              <span className="text-xs font-medium text-[#F4F1E8]/60 uppercase tracking-[0.12em]">
                Innings {match.currentInnings || 1}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 font-display text-sm font-bold uppercase tracking-[0.14em] text-[#C8F169] group-hover:translate-x-0.5 transition-transform">
              Enter Match Centre
              <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_auto] gap-8 items-end pt-6 sm:pt-8">
            <div className="space-y-4">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#C8F169]/85">
                {match.title}
              </p>
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <TeamAvatar
                    name={showActiveRoles ? battingTeam : match.teamA}
                    size="lg"
                    variant="dark"
                  />
                  <h2 className="font-display text-3xl sm:text-5xl font-extrabold uppercase tracking-tight text-white leading-none">
                    {showActiveRoles ? battingTeam : match.teamA}
                  </h2>
                  {showActiveRoles ? (
                    <span className="px-2 py-0.5 bg-[#C8F169] text-[#102B24] font-display text-[10px] font-extrabold uppercase tracking-[0.14em] leading-none">
                      Batting Now
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-3 pl-1">
                  <span className="font-display text-xs font-bold uppercase tracking-[0.2em] text-[#FF7048] w-8 text-center">
                    VS
                  </span>
                  <span className="font-display text-xl sm:text-2xl font-bold uppercase tracking-wide text-[#F4F1E8]/80 leading-none">
                    {showActiveRoles ? bowlingTeam : match.teamB}
                  </span>
                  {showActiveRoles ? (
                    <span className="px-2 py-0.5 border border-white/25 bg-white/10 text-[#F4F1E8]/80 font-display text-[10px] font-bold uppercase tracking-[0.14em] leading-none">
                      Bowling Now
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Oversized Score Readout */}
            <div className="border-l-2 border-[#C8F169] pl-5 sm:pl-7 py-1">
              <div className="flex items-baseline gap-3 tabular-nums">
                <span className="font-display text-6xl sm:text-7xl lg:text-8xl font-extrabold text-white leading-[0.88] tracking-tight">
                  {match.runs ?? 0}
                  <span className="text-[#FF7048] font-bold">/</span>
                  {match.wickets ?? 0}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs uppercase tracking-[0.14em] tabular-nums">
                <span className="text-[#C8F169] font-bold">{overs} OVERS</span>
                <span className="text-white/25">|</span>
                <span className="text-[#F4F1E8]/75">
                  CRR <strong className="text-white">{runRate ?? "—"}</strong>
                </span>
                {Number.isSafeInteger(match?.target) &&
                match.target >= 1 &&
                match.status !== "completed" ? (
                  <>
                    <span className="text-white/25">|</span>
                    <span className="text-[#C8F169] font-bold">
                      TARGET {match.target}
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          <div className="mt-7 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-[#F4F1E8]/60">
            <div className="flex flex-wrap items-center gap-3">
              {match.status === "completed" && match.result?.summary ? (
                <span className="px-2.5 py-1 bg-[#C8F169] text-[#102B24] font-display text-xs font-extrabold uppercase tracking-[0.12em]">
                  {match.result.summary}
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#C8F169]" aria-hidden="true" />
                {match.venue || "Venue TBA"}
              </span>
            </div>
            <span className="font-mono text-[11px] uppercase tracking-wider text-[#F4F1E8]/40">
              #{match.matchId}
            </span>
          </div>
        </div>
      </Link>
    );
  }

  /* FIXTURE ROW: Editorial schedule ticker for Upcoming matches */
  if (layout === "row") {
    return (
      <Link
        to={`/match/${match.matchId}`}
        className="group grid grid-cols-1 md:grid-cols-[120px_1fr_220px_auto] gap-3 md:gap-6 items-center px-5 py-4 bg-white hover:bg-[#EDF4F0]/60 transition-colors border-b border-[#D5CFC0] last:border-b-0"
      >
        <div className="flex items-center gap-2">
          <StatusBadge status={match.status} size="xs" variant="light" />
          <span className="md:hidden font-display text-xs font-bold uppercase tracking-[0.14em] text-[#245C43]">
            {match.format}
          </span>
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-display text-xl font-extrabold uppercase tracking-tight text-[#102B24]">
              {match.teamA}
            </span>
            <span className="font-display text-xs font-bold text-[#FF7048] uppercase tracking-[0.16em]">
              vs
            </span>
            <span className="font-display text-xl font-extrabold uppercase tracking-tight text-[#102B24]">
              {match.teamB}
            </span>
            <span className="hidden md:inline-block ml-2 px-1.5 py-0.5 bg-[#E9E4D7] font-display text-[11px] font-bold uppercase tracking-[0.14em] text-[#245C43]">
              {match.format}
            </span>
          </div>
          <p className="text-xs text-[#858B83] mt-0.5 truncate">{match.title}</p>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-[#59605A] min-w-0">
          <MapPin className="w-3.5 h-3.5 shrink-0 text-[#245C43]" aria-hidden="true" />
          <span className="truncate">{match.venue || "Venue TBA"}</span>
        </div>

        <span className="inline-flex items-center gap-1 font-display text-sm font-bold uppercase tracking-[0.14em] text-[#102B24] group-hover:text-[#245C43] justify-self-start md:justify-self-end shrink-0">
          Preview
          <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
        </span>
      </Link>
    );
  }

  /* RESULT LEDGER: Compact editorial tile for Completed matches */
  if (layout === "result") {
    return (
      <Link
        to={`/match/${match.matchId}`}
        className="group flex flex-col justify-between bg-white border border-[#D5CFC0] hover:border-[#102B24] transition-colors p-5"
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E9E4D7]">
          <StatusBadge status={match.status} size="xs" variant="light" />
          <span className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#858B83]">
            {match.format}
          </span>
        </div>

        <div className="py-4 flex items-center justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex items-center gap-2.5">
              <TeamAvatar name={match.teamA} size="sm" variant="light" />
              <span className="font-display text-xl font-extrabold uppercase tracking-tight text-[#102B24] truncate">
                {match.teamA}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <TeamAvatar name={match.teamB} size="sm" variant="light" />
              <span className="font-display text-lg font-bold uppercase tracking-tight text-[#59605A] truncate">
                {match.teamB}
              </span>
            </div>
          </div>

          <div className="text-right shrink-0 tabular-nums">
            <p className="font-display text-3xl font-extrabold text-[#102B24] leading-none">
              {match.runs ?? 0}
              <span className="text-[#858B83]">/</span>
              {match.wickets ?? 0}
            </p>
            <p className="text-xs font-semibold text-[#858B83] mt-1">{overs} ov</p>
          </div>
        </div>

        <div className="pt-3 border-t border-[#E9E4D7] flex flex-col gap-2 text-xs text-[#858B83]">
          {match.result?.summary ? (
            <p className="font-display text-sm font-extrabold uppercase tracking-[0.08em] text-[#245C43]">
              {match.result.summary}
            </p>
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <span className="truncate">{match.venue || "Venue TBA"}</span>
            <span className="inline-flex items-center gap-1 font-display font-bold uppercase tracking-[0.12em] text-[#102B24] shrink-0">
              Report
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </div>
        </div>
      </Link>
    );
  }

  /* DEFAULT GRID: Live / Paused broadcast card on warm ivory */
  const accentBorder =
    match.status === "live"
      ? "border-l-[#C8F169] border-t-[#102B24]"
      : match.status === "paused"
      ? "border-l-[#FF7048] border-t-[#D5CFC0]"
      : "border-l-[#245C43] border-t-[#D5CFC0]";

  return (
    <Link
      to={`/match/${match.matchId}`}
      className={`group flex flex-col justify-between bg-white border border-[#D5CFC0] border-l-4 hover:border-[#102B24] transition-colors p-5 ${accentBorder}`}
    >
      <div>
        <div className="flex items-center justify-between gap-2 mb-4">
          <StatusBadge status={match.status} size="xs" variant="light" />
          <span className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#245C43]">
            {match.format}
          </span>
        </div>

        <p className="text-xs font-medium text-[#858B83] mb-3 truncate">{match.title}</p>

        <div className="space-y-2.5 mb-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <TeamAvatar
                name={showActiveRoles ? battingTeam : match.teamA}
                size="sm"
                variant="light"
              />
              <span className="font-display text-xl font-extrabold uppercase tracking-tight text-[#102B24] truncate">
                {showActiveRoles ? battingTeam : match.teamA}
              </span>
              {showActiveRoles ? (
                <span className="px-1.5 py-0.5 bg-[#C8F169] text-[#102B24] font-display text-[9px] font-extrabold uppercase tracking-[0.12em] leading-none shrink-0">
                  Batting
                </span>
              ) : null}
            </div>
            {hasScore ? (
              <span className="font-display text-3xl font-extrabold text-[#102B24] tabular-nums leading-none shrink-0">
                {match.runs ?? 0}
                <span className="text-[#FF7048]">/</span>
                {match.wickets ?? 0}
              </span>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <TeamAvatar
                name={showActiveRoles ? bowlingTeam : match.teamB}
                size="sm"
                variant="light"
              />
              <span className="font-display text-lg font-bold uppercase tracking-tight text-[#59605A] truncate">
                {showActiveRoles ? bowlingTeam : match.teamB}
              </span>
            </div>
            {hasScore ? (
              <span className="text-xs font-bold uppercase tracking-wider text-[#245C43] tabular-nums shrink-0">
                {overs} ov · RR {runRate ?? "—"}
              </span>
            ) : (
              <span className="text-xs text-[#858B83] shrink-0">
                Inn {currentInnings}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="pt-3 border-t border-[#E9E4D7] flex items-center justify-between gap-2 text-xs text-[#858B83]">
        <span className="inline-flex items-center gap-1 min-w-0 truncate">
          <MapPin className="w-3.5 h-3.5 shrink-0 text-[#245C43]" aria-hidden="true" />
          <span className="truncate">{match.venue || "Venue TBA"}</span>
        </span>
        <span className="inline-flex items-center gap-0.5 font-display text-xs font-bold uppercase tracking-[0.14em] text-[#102B24] group-hover:text-[#245C43] shrink-0">
          Live Centre
          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}
