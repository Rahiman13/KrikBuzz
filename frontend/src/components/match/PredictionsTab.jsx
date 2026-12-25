import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, CheckCircle2, Clock, Lock, RefreshCw, Target } from "lucide-react";
import { getMyPredictions, submitPrediction } from "../../api/predictionApi";
import { useAuth } from "../../context/AuthContext";
import { formatTime } from "../../utils/formatters";

const BUCKETS = [
  { id: "0-5", label: "0–5", sub: "Tight Over" },
  { id: "6-10", label: "6–10", sub: "Balanced Over" },
  { id: "11+", label: "11+", sub: "Explosive Over" },
];

export function PredictionsTab({
  match,
  balls = [],
  refreshVersion = 0,
  onPredictionSubmitted,
}) {
  const { user, isAuthenticated, isFan } = useAuth();
  const currentInnings = match.currentInnings || 1;
  const completedOvers = Math.floor((match.legalBalls || 0) / 6);
  const currentOverStartedBalls = (match.legalBalls || 0) % 6;

  const nextOpenOver = useMemo(() => {
    const ballsInCurrentInnings = balls.filter((b) => b.innings === currentInnings);
    const maxBallOver =
      ballsInCurrentInnings.length > 0
        ? Math.max(...ballsInCurrentInnings.map((b) => b.over))
        : -1;
    const fromLegalBalls = completedOvers + 1 + (currentOverStartedBalls > 0 ? 1 : 0);
    const fromBallRows = maxBallOver >= 0 ? maxBallOver + 2 : 1;
    return Math.max(fromLegalBalls, fromBallRows);
  }, [balls, currentInnings, completedOvers, currentOverStartedBalls]);

  const [manualTarget, setManualTarget] = useState(null);
  const [bucket, setBucket] = useState("6-10");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [savedPredictions, setSavedPredictions] = useState([]);
  const matchId = match.matchId;
  const [predictionsLoading, setPredictionsLoading] = useState(
    Boolean(isAuthenticated && isFan && matchId)
  );
  const [predictionsError, setPredictionsError] = useState(null);

  const loadPredictions = useCallback(async () => {
    if (!isAuthenticated || !isFan || !matchId) return;
    setPredictionsLoading(true);
    setPredictionsError(null);
    try {
      const list = await getMyPredictions(matchId);
      setSavedPredictions(list);
    } catch (err) {
      setPredictionsError(err.message || "Could not load your predictions.");
    } finally {
      setPredictionsLoading(false);
    }
  }, [isAuthenticated, isFan, matchId]);

  useEffect(() => {
    if (!isAuthenticated || !isFan || !matchId) return undefined;
    let active = true;

    getMyPredictions(matchId)
      .then((list) => {
        if (!active) return;
        setSavedPredictions(list);
        setPredictionsError(null);
      })
      .catch((err) => {
        if (!active) return;
        setPredictionsError(err.message || "Could not load your predictions.");
      })
      .finally(() => {
        if (active) setPredictionsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isAuthenticated, isFan, matchId, refreshVersion]);

  // Auto-follow live innings & next open over; preserve a manually chosen future over
  // until the match advances past it.
  const inningsInput =
    manualTarget && manualTarget.innings >= currentInnings
      ? manualTarget.innings
      : currentInnings;
  const isManualFutureOver =
    manualTarget !== null &&
    (manualTarget.innings > currentInnings ||
      (manualTarget.innings === currentInnings && manualTarget.over >= nextOpenOver));
  const overInput = isManualFutureOver
    ? manualTarget.over
    : manualTarget !== null &&
      manualTarget.innings === currentInnings &&
      manualTarget.baseOpenOver === nextOpenOver
    ? manualTarget.over
    : nextOpenOver;

  const isMatchLive = match.status === "live";
  const selectedOverLocked =
    inningsInput < currentInnings ||
    (inningsInput === currentInnings && overInput < nextOpenOver);

  const alreadyPredictedForTarget = savedPredictions.some(
    (p) => p.innings === Number(inningsInput) && p.over === Number(overInput)
  );

  const handleInningsChange = (val) => {
    const num = Number(val);
    setManualTarget({
      innings: Number.isFinite(num) ? num : 1,
      over: overInput,
      baseOpenOver: nextOpenOver,
    });
    setError(null);
  };

  const handleOverChange = (val) => {
    const num = Number(val);
    setManualTarget({
      innings: inningsInput,
      over: Number.isFinite(num) ? num : 1,
      baseOpenOver: nextOpenOver,
    });
    setError(null);
  };

  const handleUseNextOpen = () => {
    setManualTarget(null);
    setError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!isMatchLive) {
      setError("Predictions are available only for live matches.");
      return;
    }
    if (!Number.isInteger(Number(inningsInput)) || Number(inningsInput) < 1) {
      setError("Innings must be a positive integer.");
      return;
    }
    if (!Number.isInteger(Number(overInput)) || Number(overInput) < 1) {
      setError("Over must be a positive integer.");
      return;
    }

    setSubmitting(true);
    try {
      const prediction = await submitPrediction(match.matchId, {
        innings: Number(inningsInput),
        over: Number(overInput),
        bucket,
      });

      if (prediction && user?.id) {
        setSavedPredictions((prev) => {
          const rest = prev.filter(
            (p) => !(p.innings === prediction.innings && p.over === prediction.over)
          );
          return [prediction, ...rest].sort(
            (a, b) => b.innings - a.innings || b.over - a.over
          );
        });
      }
      setSuccess(
        `Locked in: ${bucket} runs for Innings ${inningsInput}, Over ${overInput}.`
      );
      onPredictionSubmitted?.(prediction);
    } catch (err) {
      setError(err.message || "Could not submit prediction.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-7">
      {/* Prediction Slip */}
      <div className="lg:col-span-2 bg-white border border-[#D5CFC0]">
        <div className="px-6 py-4 bg-[#102B24] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-extrabold uppercase tracking-wide text-white flex items-center gap-2">
              <Target className="w-5 h-5 text-[#C8F169]" aria-hidden="true" />
              Next-Over Prediction Call
            </h2>
            <p className="text-xs text-[#F4F1E8]/70 mt-0.5">
              Exact bucket: <strong className="text-[#C8F169]">10 pts</strong> · Adjacent bucket: <strong className="text-white">3 pts</strong>
              {currentOverStartedBalls > 0
                ? ` · Over ${completedOvers + 1} in progress (${completedOvers}.${currentOverStartedBalls} ov)`
                : ""}
            </p>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 border font-display text-xs font-bold uppercase tracking-[0.12em] ${
              isMatchLive && !selectedOverLocked
                ? "bg-[#C8F169] border-[#C8F169] text-[#102B24]"
                : "bg-[#FF7048] border-[#FF7048] text-white"
            }`}
          >
            {isMatchLive && !selectedOverLocked ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                Open · Over {overInput}
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                {!isMatchLive ? `Locked (${match.status})` : `Over ${overInput} Locked`}
              </>
            )}
          </span>
        </div>

        <div className="p-6">
          {!isAuthenticated ? (
            <div className="border-2 border-dashed border-[#D5CFC0] bg-[#F4F1E8]/60 p-8 text-center">
              <Lock className="w-6 h-6 text-[#245C43] mx-auto mb-2.5" aria-hidden="true" />
              <p className="font-display text-xl font-extrabold uppercase text-[#102B24]">
                Sign In To Play
              </p>
              <p className="text-sm text-[#59605A] mt-1 mb-5 max-w-sm mx-auto">
                Call next-over run buckets and climb the match leaderboard.
              </p>
              <Link
                to="/login"
                className="inline-flex items-center px-6 py-2.5 bg-[#102B24] text-[#C8F169] font-display text-sm font-bold uppercase tracking-[0.14em] hover:bg-[#245C43] transition-colors"
              >
                Log In To Predict
              </Link>
            </div>
          ) : !isFan ? (
            <div className="border-l-4 border-[#FF7048] bg-[#FFF5F2] p-5 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-[#FF7048] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-display text-base font-extrabold uppercase text-[#102B24]">
                  Fan Accounts Only
                </p>
                <p className="text-xs text-[#59605A] mt-1">
                  You are signed in as an administrator. Predictions are restricted to fan accounts by the backend.
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor="pred-innings"
                    className="block font-display text-xs font-bold uppercase tracking-[0.14em] text-[#59605A] mb-1.5"
                  >
                    Innings
                  </label>
                  <input
                    id="pred-innings"
                    type="number"
                    min={1}
                    value={inningsInput}
                    onChange={(e) => handleInningsChange(e.target.value)}
                    className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/50 px-3.5 py-2.5 font-display text-xl font-bold text-[#102B24] focus:border-[#102B24] focus:bg-white focus:outline-none tabular-nums"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="pred-over"
                      className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#59605A]"
                    >
                      Over (1-indexed)
                    </label>
                    <button
                      type="button"
                      onClick={handleUseNextOpen}
                      className="text-[11px] font-bold uppercase tracking-wider text-[#245C43] hover:text-[#102B24] underline cursor-pointer"
                    >
                      Next Open: {nextOpenOver}
                    </button>
                  </div>
                  <input
                    id="pred-over"
                    type="number"
                    min={1}
                    value={overInput}
                    onChange={(e) => handleOverChange(e.target.value)}
                    className="w-full border border-[#D5CFC0] bg-[#F4F1E8]/50 px-3.5 py-2.5 font-display text-xl font-bold text-[#102B24] focus:border-[#102B24] focus:bg-white focus:outline-none tabular-nums"
                  />
                  {isManualFutureOver && overInput > nextOpenOver ? (
                    <p className="text-[11px] text-[#245C43] mt-1">
                      Manual future over selected — won&apos;t reset until Over {overInput} starts.
                    </p>
                  ) : null}
                </div>
              </div>

              <div>
                <span className="block font-display text-xs font-bold uppercase tracking-[0.14em] text-[#59605A] mb-2.5">
                  Select Run Bucket
                </span>
                <div className="grid grid-cols-3 gap-3">
                  {BUCKETS.map((opt) => {
                    const selected = bucket === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setBucket(opt.id)}
                        className={`border-2 p-4 sm:p-5 text-center transition-colors cursor-pointer ${
                          selected
                            ? "border-[#102B24] bg-[#C8F169] text-[#102B24]"
                            : "border-[#D5CFC0] bg-white text-[#202522] hover:border-[#102B24]"
                        }`}
                      >
                        <span className="block font-display text-3xl sm:text-4xl font-extrabold leading-none tabular-nums">
                          {opt.label}
                        </span>
                        <span
                          className={`block text-[11px] font-bold uppercase tracking-[0.1em] mt-2 ${
                            selected ? "text-[#102B24]/80" : "text-[#858B83]"
                          }`}
                        >
                          {opt.sub}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {error ? (
                <div
                  role="alert"
                  className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-4 py-3 text-xs font-medium text-[#9B2C10] flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#FF7048]" />
                  <span>{error}</span>
                </div>
              ) : null}

              {success ? (
                <div
                  role="status"
                  className="border-l-4 border-[#245C43] bg-[#EDF4F0] px-4 py-3 text-xs font-semibold text-[#102B24] flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#245C43]" />
                  <span>{success}</span>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={submitting || !isMatchLive || selectedOverLocked || alreadyPredictedForTarget}
                className="w-full sm:w-auto px-8 py-3 bg-[#102B24] text-[#C8F169] font-display text-sm font-extrabold uppercase tracking-[0.16em] hover:bg-[#245C43] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {submitting
                  ? "Locking Pick..."
                  : alreadyPredictedForTarget
                  ? `Already Picked Over ${overInput}`
                  : `Lock In Pick (${bucket} Runs)`}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Ticket Stub Sidebar */}
      <aside className="bg-white border border-[#D5CFC0] flex flex-col">
        <div className="px-5 py-3.5 border-b-2 border-[#102B24] flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-extrabold uppercase tracking-[0.14em] text-[#102B24] flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-[#245C43]" aria-hidden="true" />
            Your Ticket Stubs
          </h3>
          {isAuthenticated && isFan ? (
            <button
              type="button"
              onClick={loadPredictions}
              disabled={predictionsLoading}
              className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-[#245C43] hover:text-[#102B24] disabled:opacity-50 cursor-pointer"
              aria-label="Refresh predictions"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${predictionsLoading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Refresh
            </button>
          ) : (
            <span className="text-[11px] font-semibold uppercase text-[#858B83]">
              Account
            </span>
          )}
        </div>

        <div className="p-5 flex-1 space-y-3">
          {predictionsError ? (
            <div
              role="alert"
              className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-3.5 py-2.5 text-xs text-[#9B2C10]"
            >
              {predictionsError}
            </div>
          ) : null}

          {!isAuthenticated ? (
            <p className="text-xs text-[#59605A] leading-relaxed">
              Sign in with a fan account to view your submitted predictions, settlement status, and earned points.
            </p>
          ) : !isFan ? (
            <p className="text-xs text-[#59605A] leading-relaxed">
              Prediction tickets are available only for fan accounts.
            </p>
          ) : predictionsLoading && savedPredictions.length === 0 ? (
            <p className="text-xs text-[#858B83]">Loading your ticket stubs...</p>
          ) : savedPredictions.length === 0 ? (
            <p className="text-xs text-[#59605A] leading-relaxed">
              No predictions submitted for this match yet. Picks settle automatically once each over completes.
            </p>
          ) : (
            savedPredictions.map((pred) => {
              const isScored = pred.status === "scored";
              const points = Number.isFinite(pred.points) ? pred.points : 0;
              return (
                <div
                  key={pred.id || `${pred.innings}-${pred.over}`}
                  className={`border border-dashed p-3.5 flex items-center justify-between gap-2 ${
                    isScored
                      ? points > 0
                        ? "border-[#245C43] bg-[#EDF4F0]"
                        : "border-[#D5CFC0] bg-[#F4F1E8]/50"
                      : "border-[#245C43]/50 bg-[#F4F1E8]/60"
                  }`}
                >
                  <div>
                    <p className="font-display text-base font-extrabold uppercase text-[#102B24] tabular-nums">
                      Inn {pred.innings} · Over {pred.over}
                    </p>
                    <p className="text-[11px] text-[#858B83]">
                      {pred.createdAt ? formatTime(pred.createdAt) : "Submitted"}
                    </p>
                    {isScored ? (
                      <p
                        className={`text-xs font-extrabold tabular-nums mt-1 ${
                          points > 0 ? "text-[#245C43]" : "text-[#858B83]"
                        }`}
                      >
                        {points > 0 ? `+${points} pts` : "0 pts"}
                      </p>
                    ) : (
                      <p className="text-[11px] text-[#858B83] mt-1">
                        Awaiting over completion
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <span className="inline-block px-2.5 py-0.5 bg-[#102B24] text-[#C8F169] font-display text-sm font-extrabold tabular-nums">
                      {pred.bucket}
                    </span>
                    <span
                      className={`block text-[10px] font-bold uppercase tracking-[0.12em] mt-1 ${
                        isScored
                          ? points > 0
                            ? "text-[#245C43]"
                            : "text-[#59605A]"
                          : "text-[#B54708]"
                      }`}
                    >
                      {isScored ? "scored" : "pending"}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <p className="px-5 py-3 border-t border-[#E9E4D7] text-[11px] text-[#858B83] bg-[#F4F1E8]/50">
          Synced directly from your account. Predictions settle automatically when each over completes (Exact: +10 pts · Adjacent: +3 pts · Miss: 0 pts).
        </p>
      </aside>
    </div>
  );
}
