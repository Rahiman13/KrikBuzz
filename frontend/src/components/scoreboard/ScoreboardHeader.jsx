import { Link } from "react-router-dom";
import { ArrowLeft, MapPin, Radio, RefreshCw, WifiOff } from "lucide-react";
import { StatusBadge } from "../common/StatusBadge";
import { TeamAvatar } from "../common/TeamAvatar";
import {
  calculateRunRate,
  formatOvers,
  formatTossSummary,
  getBallBadgeInfo,
  getTeamsForInnings,
  isInningsDeclared,
} from "../../utils/formatters";

const BALL_TONE_CLASSES = {
  wicket: "bg-[#FF7048] text-white border-[#FF7048]",
  six: "bg-[#C8F169] text-[#102B24] border-[#C8F169]",
  four: "bg-white text-[#102B24] border-white",
  extra: "bg-[#245C43] text-[#C8F169] border-[#3d8062]",
  dot: "bg-[#0B1F1A] text-[#F4F1E8]/55 border-white/15",
  run: "bg-white/10 text-white border-white/25",
  neutral: "bg-white/5 text-white/40 border-white/15",
};

const WS_INDICATOR = {
  connected: { label: "Live Feed", classes: "border-[#C8F169]/60 bg-[#C8F169]/15 text-[#C8F169]", icon: Radio },
  connecting: { label: "Connecting", classes: "border-white/25 bg-white/10 text-white", icon: Radio },
  reconnecting: { label: "Reconnecting", classes: "border-[#FF7048]/60 bg-[#FF7048]/15 text-[#FFB49F]", icon: Radio },
  auth_required: { label: "Sign in for live", classes: "border-white/20 bg-white/5 text-[#F4F1E8]/70", icon: WifiOff },
  disconnected: { label: "Offline", classes: "border-white/20 bg-white/5 text-[#F4F1E8]/60", icon: WifiOff },
  error: { label: "Feed Offline", classes: "border-[#FF7048]/60 bg-[#FF7048]/15 text-[#FFB49F]", icon: WifiOff },
  idle: { label: "Standby", classes: "border-white/20 bg-white/5 text-[#F4F1E8]/60", icon: WifiOff },
};

export function ScoreboardHeader({
  match,
  score,
  recentBalls = [],
  wsStatus = "idle",
  wsDetail = null,
  onRefresh,
  refreshing = false,
  onReconnect,
}) {
  const runs = score?.runs ?? match?.runs ?? 0;
  const wickets = score?.wickets ?? match?.wickets ?? 0;
  const legalBalls = score?.legalBalls ?? match?.legalBalls ?? 0;
  const currentInnings = score?.innings ?? match?.currentInnings ?? 1;
  const overs = formatOvers(legalBalls);
  const runRate = calculateRunRate(runs, legalBalls);
  const { battingTeam, bowlingTeam } = getTeamsForInnings(match, currentInnings);
  const isCompleted = match.status === "completed";
  const isArchived = match.status === "archived";
  const showActiveRoles = !isCompleted && !isArchived && Boolean(battingTeam && bowlingTeam);
  const target =
    Number.isSafeInteger(match?.target) && match.target >= 1 ? match.target : null;

  const wsCfg = WS_INDICATOR[wsStatus] || WS_INDICATOR.idle;
  const WsIcon = wsCfg.icon;
  const lastBalls = recentBalls.slice(-10);

  return (
    <section className="stadium-turf text-white relative overflow-hidden">
      {/* Subtle stadium boundary arc watermark */}
      <svg
        className="pointer-events-none absolute -right-24 -top-24 w-96 h-96 text-[#245C43]/30"
        viewBox="0 0 240 240"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="120" cy="120" r="108" stroke="currentColor" strokeWidth="1.5" strokeDasharray="8 8" />
        <circle cx="120" cy="120" r="70" stroke="currentColor" strokeWidth="1.5" />
        <rect x="104" y="64" width="32" height="112" stroke="currentColor" strokeWidth="1.5" />
      </svg>

      {/* Top Broadcast Meta Bar */}
      <div className="relative border-b border-white/10 bg-[#0B1F1A]/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-12 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-[#F4F1E8]/75 hover:text-[#C8F169] transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Matches
            </Link>
            <span className="text-white/20" aria-hidden="true">/</span>
            <StatusBadge status={match.status} size="xs" variant="dark" />
            <span className="hidden sm:inline-block font-display text-xs font-bold uppercase tracking-[0.14em] px-2 py-0.5 border border-white/20 text-[#F4F1E8]">
              {match.format}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={wsStatus === "error" || wsStatus === "disconnected" ? onReconnect : undefined}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 border font-display text-[11px] font-bold uppercase tracking-[0.12em] ${wsCfg.classes} ${
                wsStatus === "error" || wsStatus === "disconnected"
                  ? "cursor-pointer hover:opacity-85"
                  : "cursor-default"
              }`}
              title={wsDetail || wsCfg.label}
            >
              <WsIcon className="w-3 h-3" aria-hidden="true" />
              {wsCfg.label}
            </button>

            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-white/20 bg-white/5 hover:border-[#C8F169] text-[11px] font-semibold uppercase tracking-[0.1em] text-white disabled:opacity-50 transition-colors cursor-pointer"
              aria-label="Refresh match data"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Sync</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Live Broadcast Scoreboard Stage */}
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-7 sm:pt-10 pb-6 sm:pb-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8">
          {/* Teams & Venue */}
          <div className="space-y-4 min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#C8F169]">
              {match.title}
            </p>

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex items-center gap-3">
                  <TeamAvatar
                    name={showActiveRoles ? battingTeam : match.teamA}
                    size="lg"
                    variant="dark"
                  />
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-display text-3xl sm:text-5xl font-extrabold uppercase tracking-tight text-white leading-none">
                      {showActiveRoles ? battingTeam : match.teamA}
                    </span>
                    {showActiveRoles ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#C8F169] text-[#102B24] font-display text-[11px] font-extrabold uppercase tracking-[0.14em] leading-none">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#102B24]" aria-hidden="true" />
                        Batting Now
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pl-1">
                <TeamAvatar
                  name={showActiveRoles ? bowlingTeam : match.teamB}
                  size="sm"
                  variant="dark"
                />
                <span className="font-display text-xl sm:text-2xl font-bold uppercase tracking-tight text-[#F4F1E8]/80 leading-none">
                  {showActiveRoles ? bowlingTeam : match.teamB}
                </span>
                {showActiveRoles ? (
                  <span className="inline-flex items-center px-2 py-0.5 border border-white/25 bg-white/10 text-[#F4F1E8]/85 font-display text-[10px] font-bold uppercase tracking-[0.14em] leading-none">
                    Bowling Now
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#F4F1E8]/65">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#C8F169]" aria-hidden="true" />
                {match.venue || "Venue unavailable"}
              </span>
              <span className="text-white/25">•</span>
              <span className="uppercase tracking-[0.1em]">
                {match.format} • Innings {currentInnings}
              </span>
              {target !== null && !isCompleted ? (
                <>
                  <span className="text-white/25">•</span>
                  <span className="uppercase tracking-[0.1em] text-[#C8F169] font-bold tabular-nums">
                    Target {target}
                  </span>
                </>
              ) : null}
            </div>

            <p className="text-xs font-medium text-[#F4F1E8]/75">
              {formatTossSummary(match)}
            </p>

            {match.status === "completed" && match.result?.summary ? (
              <div className="inline-flex flex-wrap items-center gap-2.5 bg-[#C8F169] text-[#102B24] px-3.5 py-2 font-display text-sm sm:text-base font-extrabold uppercase tracking-[0.1em]">
                <span>{match.result.summary}</span>
              </div>
            ) : null}

            {Array.isArray(match.inningsSummaries) && match.inningsSummaries.length > 1 ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-[#F4F1E8]/75 tabular-nums">
                {match.inningsSummaries.map((inn) => (
                  <span key={inn.innings}>
                    Inn {inn.innings}:{" "}
                    <strong className="text-white">
                      {inn.runs}/{inn.wickets}
                      {isInningsDeclared(match, inn.innings) ? "d" : ""}
                    </strong>{" "}
                    ({inn.overs} ov)
                  </span>
                ))}
              </div>
            ) : null}
            {match.format === "Test" && match.testState?.followOn?.decision ? (
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C8F169]/90">
                Follow-on {match.testState.followOn.enforced ? "enforced" : "declined"} (lead{" "}
                {match.testState.followOn.lead} runs)
              </p>
            ) : null}
          </div>

          {/* Oversized Score Block */}
          <div className="border-l-2 border-[#C8F169] pl-5 sm:pl-8 shrink-0">
            <div className="flex items-baseline gap-3 tabular-nums">
              <span className="font-display text-6xl sm:text-7xl lg:text-[88px] font-extrabold text-white leading-[0.85] tracking-tight">
                {runs}
                <span className="text-[#FF7048]">/</span>
                {wickets}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs uppercase tracking-[0.14em] tabular-nums">
              <span className="text-[#C8F169] font-bold">{overs} OVERS</span>
              <span className="text-white/25">|</span>
              <span className="text-[#F4F1E8]/75">
                CRR <strong className="text-white">{runRate ?? "—"}</strong>
              </span>
              <span className="text-white/25">|</span>
              <span className="text-[#F4F1E8]/75">
                WKT <strong className="text-white">{wickets}/10</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Recent-Ball Timeline Strip */}
        {lastBalls.length > 0 ? (
          <div className="mt-7 pt-4 border-t border-white/10 flex items-center gap-2 overflow-x-auto pb-1">
            <span className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#F4F1E8]/60 mr-2 shrink-0">
              This Stretch
            </span>
            {lastBalls.map((ball) => {
              const info = getBallBadgeInfo(ball);
              return (
                <span
                  key={ball.seq}
                  className={`animate-ball-pop inline-flex items-center justify-center min-w-[32px] h-8 px-2 border font-display text-sm font-extrabold uppercase tabular-nums shrink-0 ${
                    BALL_TONE_CLASSES[info.tone] || BALL_TONE_CLASSES.neutral
                  }`}
                  title={`Inn ${ball.innings}, Over ${ball.over}.${ball.ball} — ${ball.batsman} vs ${ball.bowler}`}
                >
                  {info.label}
                </span>
              );
            })}
          </div>
        ) : null}
      </div>
    </section>
  );
}
