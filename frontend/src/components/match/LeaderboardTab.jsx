import { Medal, RefreshCw, Trophy } from "lucide-react";
import { Spinner } from "../common/Spinner";
import { StateMessage } from "../common/StateMessage";

export function LeaderboardTab({
  leaderboard = [],
  loading = false,
  error = null,
  onRefresh,
  refreshing = false,
  currentUserName,
}) {
  const topThree = leaderboard.slice(0, 3);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-[#102B24] pb-3">
        <div className="flex items-center gap-2.5">
          <Trophy className="w-5 h-5 text-[#245C43]" aria-hidden="true" />
          <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight text-[#102B24]">
            Prediction Standings
          </h2>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing || loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#102B24] bg-white hover:bg-[#102B24] hover:text-[#C8F169] font-display text-xs font-bold uppercase tracking-[0.14em] text-[#102B24] disabled:opacity-50 transition-colors cursor-pointer"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          Refresh
        </button>
      </div>

      {loading && leaderboard.length === 0 ? (
        <div className="py-14 flex justify-center">
          <Spinner label="Loading standings..." />
        </div>
      ) : error ? (
        <StateMessage
          compact
          tone="error"
          title="Could not load leaderboard"
          description={error}
          action={
            <button
              type="button"
              onClick={onRefresh}
              className="px-5 py-2 bg-[#102B24] text-[#C8F169] font-display text-xs font-bold uppercase tracking-[0.14em] cursor-pointer"
            >
              Try Again
            </button>
          }
        />
      ) : leaderboard.length === 0 ? (
        <StateMessage
          compact
          title="Standings are wide open"
          description="Submit a next-over prediction while the match is live. Scores populate automatically as overs finish."
        />
      ) : (
        <>
          {/* Top 3 Podium Strip */}
          {topThree.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {topThree.map((entry) => {
                const isFirst = entry.rank === 1;
                return (
                  <div
                    key={`podium-${entry.rank}-${entry.user?.name}`}
                    className={`p-5 border ${
                      isFirst
                        ? "bg-[#102B24] text-white border-[#102B24]"
                        : "bg-white text-[#102B24] border-[#D5CFC0]"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span
                        className={`inline-flex items-center gap-1 font-display text-xs font-extrabold uppercase tracking-[0.14em] px-2 py-0.5 ${
                          isFirst
                            ? "bg-[#C8F169] text-[#102B24]"
                            : entry.rank === 2
                            ? "bg-[#245C43] text-white"
                            : "bg-[#FF7048] text-white"
                        }`}
                      >
                        <Medal className="w-3 h-3" aria-hidden="true" />
                        Rank #{entry.rank}
                      </span>
                      <span
                        className={`text-[11px] font-semibold tabular-nums ${
                          isFirst ? "text-[#F4F1E8]/60" : "text-[#858B83]"
                        }`}
                      >
                        {entry.predictionsCount ?? 0} picks
                      </span>
                    </div>
                    <p className="font-display text-2xl font-extrabold uppercase tracking-tight truncate">
                      {entry.user?.name || "Unknown"}
                    </p>
                    <p
                      className={`font-display text-4xl font-extrabold leading-none mt-2 tabular-nums ${
                        isFirst ? "text-[#C8F169]" : "text-[#245C43]"
                      }`}
                    >
                      {entry.totalPoints ?? 0}
                      <span className="text-sm font-bold uppercase tracking-wider ml-1.5 opacity-75">
                        pts
                      </span>
                    </p>
                  </div>
                );
              })}
            </div>
          ) : null}

          {/* Full Standings Table */}
          <div className="bg-white border border-[#D5CFC0] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="font-display text-xs uppercase tracking-[0.14em] text-[#59605A] bg-[#F4F1E8] border-b border-[#D5CFC0]">
                  <tr>
                    <th className="py-3 px-5 font-bold w-24">Pos</th>
                    <th className="py-3 px-5 font-bold">Predictor</th>
                    <th className="py-3 px-5 font-bold text-right">Scored Picks</th>
                    <th className="py-3 px-5 font-bold text-right">Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E9E4D7]">
                  {leaderboard.map((entry) => {
                    const isMe =
                      currentUserName &&
                      entry.user?.name?.toLowerCase() === currentUserName.toLowerCase();
                    return (
                      <tr
                        key={`${entry.rank}-${entry.user?.name}`}
                        className={isMe ? "bg-[#F4FDE0]" : "hover:bg-[#F4F1E8]/50"}
                      >
                        <td className="py-3.5 px-5 font-display text-lg font-extrabold text-[#102B24] tabular-nums">
                          #{entry.rank}
                        </td>
                        <td className="py-3.5 px-5 font-bold text-[#102B24]">
                          {entry.user?.name || "Unknown"}
                          {isMe ? (
                            <span className="ml-2 font-display text-[10px] font-bold uppercase tracking-[0.14em] px-1.5 py-0.5 bg-[#102B24] text-[#C8F169]">
                              You
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3.5 px-5 text-right text-[#59605A] tabular-nums">
                          {entry.predictionsCount ?? 0}
                        </td>
                        <td className="py-3.5 px-5 text-right font-display text-2xl font-extrabold text-[#245C43] tabular-nums">
                          {entry.totalPoints ?? 0}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
