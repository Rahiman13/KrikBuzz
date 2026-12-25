import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { getMatches } from "../api/matchApi";
import { useAuth } from "../context/AuthContext";
import {
  applyBallToMatchSummary,
  applyMatchStateToSummary,
  useHomeLiveSync,
} from "../hooks/useHomeLiveSync";
import { MatchCard } from "../components/match/MatchCard";
import { MatchCardSkeleton } from "../components/common/Spinner";
import { StateMessage } from "../components/common/StateMessage";

const FORMATS = ["ALL", "T20", "ODI", "Test"];
const AUTO_REFRESH_INTERVAL_MS = 5000;

export default function Home() {
  const { isAuthenticated } = useAuth();
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [formatFilter, setFormatFilter] = useState("ALL");
  const inFlightRef = useRef(false);
  const hasLoadedRef = useRef(false);

  const loadMatches = useCallback(async ({ silent = false, background = false } = {}) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;

    if (!background) {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
    }

    try {
      const data = await getMatches();
      setMatches(data);
      setError(null);
      hasLoadedRef.current = true;
    } catch (err) {
      // Avoid flickering existing cards on transient background refresh errors
      if (!background || !hasLoadedRef.current) {
        setError(err.message || "Unable to load matches.");
      }
    } finally {
      inFlightRef.current = false;
      if (!background) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    inFlightRef.current = true;

    getMatches()
      .then((data) => {
        if (!active) return;
        setMatches(data);
        setError(null);
        hasLoadedRef.current = true;
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Unable to load matches.");
      })
      .finally(() => {
        inFlightRef.current = false;
        if (active) setLoading(false);
      });

    const intervalId = window.setInterval(() => {
      if (!active || document.visibilityState === "hidden") return;
      loadMatches({ background: true });
    }, AUTO_REFRESH_INTERVAL_MS);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [loadMatches]);

  const handleBallUpdate = useCallback((matchId, ball) => {
    setMatches((prev) =>
      prev.map((m) => (m.matchId === matchId ? applyBallToMatchSummary(m, ball) : m))
    );
  }, []);

  const handleMatchStateUpdate = useCallback((matchId, stateEvent) => {
    setMatches((prev) =>
      prev.map((m) => (m.matchId === matchId ? applyMatchStateToSummary(m, stateEvent) : m))
    );
  }, []);

  const handleSyncNeeded = useCallback(() => {
    loadMatches({ background: true });
  }, [loadMatches]);

  useHomeLiveSync({
    matches,
    enabled: isAuthenticated && !loading,
    onBallUpdate: handleBallUpdate,
    onMatchStateUpdate: handleMatchStateUpdate,
    onSyncNeeded: handleSyncNeeded,
  });

  const filteredMatches = useMemo(() => {
    if (formatFilter === "ALL") return matches;
    return matches.filter((m) => m.format === formatFilter);
  }, [matches, formatFilter]);

  const { featured, liveMatches, upcomingMatches, pausedMatches, completedMatches } =
    useMemo(() => {
      const live = filteredMatches.filter((m) => m.status === "live");
      const upcoming = filteredMatches.filter((m) => m.status === "scheduled");
      const paused = filteredMatches.filter((m) => m.status === "paused");
      const completed = filteredMatches.filter((m) => m.status === "completed");
      return {
        featured: live[0] || paused[0] || upcoming[0] || completed[0] || null,
        liveMatches: live,
        upcomingMatches: upcoming,
        pausedMatches: paused,
        completedMatches: completed,
      };
    }, [filteredMatches]);

  const remainingLive =
    featured && featured.status === "live"
      ? liveMatches.filter((m) => m.matchId !== featured.matchId)
      : liveMatches;

  return (
    <div>
      {/* FULL-BLEED DEEP FOREST EDITORIAL HERO & FEATURED SCOREBOARD */}
      <section className="stadium-turf text-white border-b-4 border-[#C8F169]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 pb-10 sm:pb-14">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8 sm:mb-10">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2.5 mb-3">
                <span className="h-2 w-2 rounded-full bg-[#FF7048] animate-live-pulse" aria-hidden="true" />
                <span className="font-display text-xs sm:text-sm font-bold uppercase tracking-[0.22em] text-[#C8F169]">
                  Broadcast Match Centre
                </span>
              </div>
              <h1 className="font-display text-4xl sm:text-6xl font-extrabold uppercase tracking-tight leading-[0.92] text-white">
                Every Ball.
                <br className="hidden sm:block" />{" "}
                <span className="text-[#C8F169]">Every Moment.</span>
              </h1>
              <p className="text-sm sm:text-base text-[#F4F1E8]/70 mt-3 max-w-xl leading-relaxed">
                Live ball-by-ball scores, AI-powered commentary, next-over fan predictions, and matchroom chat.
              </p>
            </div>

            {/* Format filter & refresh */}
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <div
                className="inline-flex items-center border border-white/20 bg-[#0B1F1A]/80"
                role="tablist"
                aria-label="Filter matches by format"
              >
                {FORMATS.map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    role="tab"
                    aria-selected={formatFilter === fmt}
                    onClick={() => setFormatFilter(fmt)}
                    className={`px-3.5 py-2 font-display text-xs font-bold uppercase tracking-[0.14em] transition-colors cursor-pointer ${
                      formatFilter === fmt
                        ? "bg-[#C8F169] text-[#102B24]"
                        : "text-[#F4F1E8]/70 hover:text-white"
                    }`}
                  >
                    {fmt === "ALL" ? "All" : fmt}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => loadMatches({ silent: true })}
                disabled={refreshing || loading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-white/25 bg-white/5 hover:border-[#C8F169] text-xs font-semibold uppercase tracking-[0.12em] text-white disabled:opacity-50 transition-colors cursor-pointer"
                aria-label="Refresh matches"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                Sync
              </button>
            </div>
          </div>

          {/* Featured Match Inside Hero */}
          {loading ? (
            <div className="h-64 border border-white/15 bg-[#0B1F1A]/70 animate-pulse" />
          ) : featured ? (
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <span className="font-display text-xs font-bold uppercase tracking-[0.18em] text-[#F4F1E8]/60">
                  {featured.status === "live" ? "Featured Live Broadcast" : "Featured Fixture"}
                </span>
                <span className="text-xs font-semibold text-[#C8F169] tabular-nums">
                  {liveMatches.length} Live • {upcomingMatches.length} Upcoming • {completedMatches.length} Final
                </span>
              </div>
              <MatchCard match={featured} layout="featured" />
            </div>
          ) : null}
        </div>
      </section>

      {/* WARM IVORY EDITORIAL BODY */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-12 sm:space-y-14">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            <MatchCardSkeleton />
            <MatchCardSkeleton />
            <MatchCardSkeleton />
          </div>
        ) : error ? (
          <StateMessage
            tone="error"
            title="Could not load matches"
            description={error}
            action={
              <button
                type="button"
                onClick={() => loadMatches()}
                className="px-5 py-2.5 bg-[#102B24] text-[#C8F169] font-display text-sm font-bold uppercase tracking-[0.14em] hover:bg-[#245C43] transition-colors cursor-pointer"
              >
                Retry Connection
              </button>
            }
          />
        ) : filteredMatches.length === 0 ? (
          <StateMessage
            title="No matches on the card"
            description={
              formatFilter === "ALL"
                ? "No matches are published right now. Check back shortly or schedule a match from Admin."
                : `No ${formatFilter} fixtures are currently listed.`
            }
          />
        ) : (
          <>
            {/* LIVE MATCHES (Grid Cards) */}
            {remainingLive.length > 0 ? (
              <section className="space-y-5">
                <div className="flex items-end justify-between border-b-2 border-[#102B24] pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#FF7048] animate-live-pulse" aria-hidden="true" />
                    <h2 className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#102B24]">
                      Live Right Now
                    </h2>
                  </div>
                  <span className="font-display text-sm font-bold uppercase tracking-[0.14em] text-[#245C43] tabular-nums">
                    {remainingLive.length} Match{remainingLive.length === 1 ? "" : "es"}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {remainingLive.map((match) => (
                    <MatchCard key={match.matchId} match={match} />
                  ))}
                </div>
              </section>
            ) : null}

            {/* PAUSED MATCHES */}
            {pausedMatches.length > 0 ? (
              <section className="space-y-5">
                <div className="flex items-end justify-between border-b-2 border-[#FF7048] pb-2.5">
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#102B24]">
                    Paused / Rain Break
                  </h2>
                  <span className="font-display text-sm font-bold uppercase tracking-[0.14em] text-[#B83B17] tabular-nums">
                    {pausedMatches.length} Match{pausedMatches.length === 1 ? "" : "es"}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {pausedMatches.map((match) => (
                    <MatchCard key={match.matchId} match={match} />
                  ))}
                </div>
              </section>
            ) : null}

            {/* UPCOMING MATCHES (Editorial Fixture Ticker Rows) */}
            <section className="space-y-5">
              <div className="flex items-end justify-between border-b-2 border-[#102B24] pb-2.5">
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#102B24]">
                  Upcoming Fixtures
                </h2>
                <span className="font-display text-sm font-bold uppercase tracking-[0.14em] text-[#858B83] tabular-nums">
                  {upcomingMatches.length} Scheduled
                </span>
              </div>
              {upcomingMatches.length > 0 ? (
                <div className="border border-[#D5CFC0] bg-white">
                  {upcomingMatches.map((match) => (
                    <MatchCard key={match.matchId} match={match} layout="row" />
                  ))}
                </div>
              ) : (
                <StateMessage
                  compact
                  title="No upcoming fixtures"
                  description="New fixtures added by administrators will populate this schedule ledger."
                />
              )}
            </section>

            {/* RECENT / FINAL MATCHES (Two-Column Results Ledger) */}
            <section className="space-y-5">
              <div className="flex items-end justify-between border-b-2 border-[#102B24] pb-2.5">
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#102B24]">
                  Recent Results
                </h2>
                <span className="font-display text-sm font-bold uppercase tracking-[0.14em] text-[#858B83] tabular-nums">
                  {completedMatches.length} Final
                </span>
              </div>
              {completedMatches.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {completedMatches.map((match) => (
                    <MatchCard key={match.matchId} match={match} layout="result" />
                  ))}
                </div>
              ) : (
                <StateMessage
                  compact
                  title="No final results yet"
                  description="Completed matches and final scorelines will appear in this archive."
                />
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
