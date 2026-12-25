import { useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { StateMessage } from "../common/StateMessage";
import { Spinner } from "../common/Spinner";
import { formatTime, getBallBadgeInfo } from "../../utils/formatters";

const BADGE_CLASSES = {
  wicket: "bg-[#FF7048] text-white border-[#FF7048]",
  six: "bg-[#C8F169] text-[#102B24] border-[#102B24]",
  four: "bg-[#102B24] text-[#C8F169] border-[#102B24]",
  extra: "bg-[#E9E4D7] text-[#B83B17] border-[#FF7048]/50",
  dot: "bg-[#F4F1E8] text-[#858B83] border-[#D5CFC0]",
  run: "bg-white text-[#102B24] border-[#202522]/30",
  neutral: "bg-[#F4F1E8] text-[#858B83] border-[#D5CFC0]",
};

const ROW_ACCENT = {
  wicket: "border-l-4 border-l-[#FF7048] bg-[#FFF5F2]",
  six: "border-l-4 border-l-[#C8F169] bg-[#F7FDE8]",
  four: "border-l-4 border-l-[#102B24] bg-white",
  extra: "border-l-4 border-l-[#E05832]/60 bg-white",
  dot: "border-l-4 border-l-[#D5CFC0] bg-white",
  run: "border-l-4 border-l-[#245C43] bg-white",
  neutral: "border-l-4 border-l-[#D5CFC0] bg-white",
};

const describeBall = (ball) => {
  if (ball.isWicket) {
    return `${ball.bowler} to ${ball.batsman} — WICKET${ball.wicketType ? ` (${ball.wicketType})` : ""}!`;
  }
  if (ball.extrasType) {
    return `${ball.bowler} to ${ball.batsman} — ${ball.extrasType.replace("-", " ")}, ${ball.totalRuns} total run${ball.totalRuns === 1 ? "" : "s"}.`;
  }
  if (ball.runs === 6) return `${ball.bowler} to ${ball.batsman} — MAXIMUM! SIX!`;
  if (ball.runs === 4) return `${ball.bowler} to ${ball.batsman} — FOUR runs!`;
  if (ball.totalRuns === 0) return `${ball.bowler} to ${ball.batsman} — no run.`;
  return `${ball.bowler} to ${ball.batsman} — ${ball.totalRuns} run${ball.totalRuns === 1 ? "" : "s"}.`;
};

export function CommentaryTab({
  balls = [],
  commentary = [],
  commentaryLoading = false,
  commentaryError = null,
  hasMoreCommentary = false,
  loadingMoreCommentary = false,
  onLoadMoreCommentary,
}) {
  const [filter, setFilter] = useState("all");

  const commentaryBySeq = useMemo(() => {
    const map = new Map();
    for (const item of commentary) {
      if (item?.ballSeq) map.set(item.ballSeq, item);
    }
    return map;
  }, [commentary]);

  const orderedBalls = useMemo(() => {
    const reversed = [...balls].reverse();
    if (filter === "boundaries") {
      return reversed.filter((b) => !b.extrasType && (b.runs === 4 || b.runs === 6));
    }
    if (filter === "wickets") {
      return reversed.filter((b) => b.isWicket);
    }
    return reversed;
  }, [balls, filter]);

  const orderedAiCommentary = useMemo(
    () => [...commentary].sort((a, b) => (b.ballSeq || 0) - (a.ballSeq || 0)),
    [commentary]
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-7">
      {/* Ball-by-ball Editorial Timeline */}
      <div className="lg:col-span-2 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-[#102B24] pb-2.5">
          <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight text-[#102B24]">
            Ball-by-Ball{" "}
            <span className="text-base font-bold text-[#858B83] tabular-nums ml-1">
              ({balls.length})
            </span>
          </h2>
          <div className="inline-flex items-center border border-[#102B24] bg-white">
            {[
              { id: "all", label: "All" },
              { id: "boundaries", label: "4s & 6s" },
              { id: "wickets", label: "Wickets" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-3 py-1.5 font-display text-xs font-bold uppercase tracking-[0.12em] transition-colors cursor-pointer ${
                  filter === opt.id
                    ? "bg-[#102B24] text-[#C8F169]"
                    : "text-[#59605A] hover:text-[#102B24]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {orderedBalls.length === 0 ? (
          <StateMessage
            compact
            title={filter === "all" ? "No deliveries yet" : "No matching events"}
            description={
              filter === "all"
                ? "Live deliveries will appear on this timeline as soon as the match begins."
                : "Switch back to All to browse every recorded delivery."
            }
          />
        ) : (
          <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
            {orderedBalls.map((ball) => {
              const badge = getBallBadgeInfo(ball);
              const aiEntry = commentaryBySeq.get(ball.seq);

              return (
                <article
                  key={ball.seq}
                  className={`animate-ball-pop border border-[#D5CFC0] p-4 ${
                    ROW_ACCENT[badge.tone] || ROW_ACCENT.neutral
                  }`}
                >
                  <div className="flex items-start gap-4">
                    {/* Over + outcome rail */}
                    <div className="flex flex-col items-center gap-1.5 shrink-0 w-12">
                      <span className="font-display text-base font-extrabold text-[#102B24] tabular-nums leading-none">
                        {ball.over}.{ball.ball}
                      </span>
                      <span
                        className={`inline-flex items-center justify-center min-w-[34px] h-8 px-1.5 border font-display text-sm font-extrabold uppercase tabular-nums ${
                          BADGE_CLASSES[badge.tone] || BADGE_CLASSES.neutral
                        }`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-bold text-[#102B24]">
                          {describeBall(ball)}
                        </p>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#858B83] tabular-nums">
                          Inn {ball.innings}
                          {ball.createdAt ? ` · ${formatTime(ball.createdAt)}` : ""}
                        </span>
                      </div>

                      {aiEntry ? (
                        <p className="text-sm text-[#414742] leading-relaxed mt-2 flex items-start gap-2 pt-2 border-t border-[#E9E4D7]">
                          <Sparkles
                            className="w-3.5 h-3.5 text-[#245C43] shrink-0 mt-1"
                            aria-hidden="true"
                          />
                          <span>{aiEntry.text}</span>
                        </p>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Dark Forest AI Commentary Wire */}
      <aside className="space-y-4">
        <div className="flex items-end justify-between border-b-2 border-[#102B24] pb-2.5">
          <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight text-[#102B24] flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#245C43]" aria-hidden="true" />
            AI Wire
          </h2>
          <span className="text-xs font-bold uppercase tracking-wider text-[#858B83] tabular-nums">
            {orderedAiCommentary.length} Saved
          </span>
        </div>

        <div className="bg-[#102B24] text-white p-4 border border-[#102B24]">
          {commentaryLoading && orderedAiCommentary.length === 0 ? (
            <div className="py-10 flex justify-center">
              <Spinner variant="dark" label="Loading commentary..." />
            </div>
          ) : commentaryError ? (
            <div className="border border-[#FF7048]/50 bg-[#FF7048]/15 p-4 text-xs text-[#FFD1C4]">
              <p className="font-bold uppercase tracking-wider mb-1">Could not load commentary</p>
              <p>{commentaryError}</p>
            </div>
          ) : orderedAiCommentary.length === 0 ? (
            <div className="py-10 text-center px-3">
              <p className="font-display text-lg font-bold uppercase tracking-wide text-[#C8F169]">
                Wire Standing By
              </p>
              <p className="text-xs text-[#F4F1E8]/65 mt-1.5 leading-relaxed">
                AI-written commentary dispatches appear here automatically as deliveries are processed.
              </p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
              {orderedAiCommentary.map((item) => (
                <div
                  key={item.ballSeq}
                  className="border-b border-white/10 pb-3 last:border-b-0 last:pb-0"
                >
                  <div className="flex items-center justify-between gap-2 mb-1 text-[11px]">
                    <span className="font-display font-bold uppercase tracking-[0.14em] text-[#C8F169] tabular-nums">
                      Inn {item.innings} · {Math.max(0, (item.over || 1) - 1)}.{item.ball}
                    </span>
                    <span className="text-[#F4F1E8]/45 tabular-nums">
                      {item.createdAt ? formatTime(item.createdAt) : `#${item.ballSeq}`}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#F4F1E8]/90 leading-relaxed">
                    {item.text}
                  </p>
                </div>
              ))}

              {hasMoreCommentary ? (
                <button
                  type="button"
                  onClick={onLoadMoreCommentary}
                  disabled={loadingMoreCommentary}
                  className="w-full py-2.5 mt-2 bg-[#C8F169] text-[#102B24] font-display text-xs font-extrabold uppercase tracking-[0.14em] hover:bg-white disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {loadingMoreCommentary ? "Loading..." : "Load Earlier Wire"}
                </button>
              ) : null}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
