import { useState } from "react";
import { StateMessage } from "../common/StateMessage";
import { formatOvers, getTeamsForInnings, isInningsDeclared } from "../../utils/formatters";

export function ScorecardTab({ derived, match = null }) {
  const { inningsList } = derived;
  const [selectedInnings, setSelectedInnings] = useState(null);

  if (!inningsList || inningsList.length === 0) {
    return (
      <StateMessage
        title="Scorecard awaiting deliveries"
        description="Batting and bowling tables are generated from actual ball-by-ball records once play starts."
      />
    );
  }

  const active =
    inningsList.find((i) => i.innings === selectedInnings) ||
    inningsList[inningsList.length - 1];
  const { battingTeam: activeBattingTeam, bowlingTeam: activeBowlingTeam } =
    getTeamsForInnings(match, active.innings);

  return (
    <div className="space-y-7">
      {/* Innings Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#102B24] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          {inningsList.map((inn) => {
            const isSelected = inn.innings === active.innings;
            const { battingTeam: innBat } = getTeamsForInnings(match, inn.innings);
            return (
              <button
                key={inn.innings}
                type="button"
                onClick={() => setSelectedInnings(inn.innings)}
                className={`px-4 py-2 font-display text-sm font-bold uppercase tracking-[0.1em] border transition-colors cursor-pointer tabular-nums ${
                  isSelected
                    ? "bg-[#102B24] border-[#102B24] text-[#C8F169]"
                    : "bg-white border-[#D5CFC0] text-[#202522] hover:border-[#102B24]"
                }`}
              >
                {innBat ? `${innBat} · ` : ""}Inn {inn.innings} · {inn.runs}/{inn.wickets}
                {isInningsDeclared(match, inn.innings) ? "d" : ""} ({inn.overs})
              </button>
            );
          })}
        </div>
        <span className="text-xs font-medium text-[#858B83] uppercase tracking-[0.1em]">
          Calculated from persisted deliveries
        </span>
      </div>

      {/* Batting Ledger */}
      <div className="bg-white border border-[#D5CFC0] overflow-hidden">
        <div className="px-5 py-3.5 bg-[#102B24] flex items-center justify-between">
          <h2 className="font-display text-base font-extrabold uppercase tracking-[0.12em] text-white">
            Batting · {activeBattingTeam ? `${activeBattingTeam} · ` : ""}Innings {active.innings}
          </h2>
          <span className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#C8F169] tabular-nums">
            Extras: {active.extras}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="font-display text-xs uppercase tracking-[0.14em] text-[#59605A] bg-[#F4F1E8] border-b border-[#D5CFC0]">
              <tr>
                <th className="py-3 px-5 font-bold">Batter</th>
                <th className="py-3 px-4 font-bold text-right">R</th>
                <th className="py-3 px-4 font-bold text-right">B</th>
                <th className="py-3 px-4 font-bold text-right">4s</th>
                <th className="py-3 px-4 font-bold text-right">6s</th>
                <th className="py-3 px-5 font-bold text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9E4D7]">
              {active.batters.map((batter) => {
                const sr =
                  batter.balls > 0
                    ? ((batter.runs / batter.balls) * 100).toFixed(1)
                    : "0.0";
                return (
                  <tr
                    key={batter.name}
                    className="hover:bg-[#F4F1E8]/60 transition-colors"
                  >
                    <td className="py-3.5 px-5">
                      <p className="font-bold text-[#102B24]">
                        {batter.name}
                        {!batter.out ? (
                          <span className="text-[#FF7048] ml-1" title="Not out">
                            *
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-[#858B83] capitalize">
                        {batter.out
                          ? `${batter.wicketType || "out"}${batter.bowler ? ` · b ${batter.bowler}` : ""}`
                          : "not out"}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-right font-display text-xl font-extrabold text-[#102B24] tabular-nums">
                      {batter.runs}
                    </td>
                    <td className="py-3.5 px-4 text-right text-[#59605A] tabular-nums">
                      {batter.balls}
                    </td>
                    <td className="py-3.5 px-4 text-right text-[#59605A] tabular-nums">
                      {batter.fours}
                    </td>
                    <td className="py-3.5 px-4 text-right text-[#59605A] tabular-nums">
                      {batter.sixes}
                    </td>
                    <td className="py-3.5 px-5 text-right font-semibold text-[#245C43] tabular-nums">
                      {sr}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-[#F4F1E8] border-t-2 border-[#102B24]">
                <td className="py-3.5 px-5 font-display text-sm font-extrabold uppercase tracking-[0.14em] text-[#102B24]">
                  Total
                </td>
                <td colSpan={5} className="py-3.5 px-5 text-right tabular-nums">
                  <strong className="font-display text-2xl font-extrabold text-[#102B24]">
                    {active.runs}/{active.wickets}
                    {isInningsDeclared(match, active.innings) ? "d" : ""}
                  </strong>
                  <span className="ml-2 text-xs font-semibold uppercase tracking-wider text-[#59605A]">
                    {active.overs} ov · RR {active.runRate ?? "—"}
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Bowling Ledger */}
      <div className="bg-white border border-[#D5CFC0] overflow-hidden">
        <div className="px-5 py-3.5 bg-[#245C43] flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-extrabold uppercase tracking-[0.12em] text-white">
            Bowling · {activeBowlingTeam ? `${activeBowlingTeam} · ` : ""}Innings {active.innings}
          </h2>
          {active.bowlers.length === 1 && active.bowlers[0]?.name === "Demo Bowler" ? (
            <span className="text-[11px] font-medium text-[#F4F1E8]/80">
              Historical demo data recorded a single bowler for this innings
            </span>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="font-display text-xs uppercase tracking-[0.14em] text-[#59605A] bg-[#F4F1E8] border-b border-[#D5CFC0]">
              <tr>
                <th className="py-3 px-5 font-bold">Bowler</th>
                <th className="py-3 px-4 font-bold text-right">O</th>
                <th className="py-3 px-4 font-bold text-right">M</th>
                <th className="py-3 px-4 font-bold text-right">R</th>
                <th className="py-3 px-4 font-bold text-right">W</th>
                <th className="py-3 px-4 font-bold text-right">Wd</th>
                <th className="py-3 px-4 font-bold text-right">Nb</th>
                <th className="py-3 px-5 font-bold text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9E4D7]">
              {active.bowlers.map((bowler) => {
                const econ =
                  bowler.legalBalls > 0
                    ? (bowler.runs / (bowler.legalBalls / 6)).toFixed(2)
                    : "—";
                return (
                  <tr
                    key={bowler.name}
                    className="hover:bg-[#F4F1E8]/60 transition-colors"
                  >
                    <td className="py-3.5 px-5 font-bold text-[#102B24]">{bowler.name}</td>
                    <td className="py-3.5 px-4 text-right text-[#59605A] tabular-nums">
                      {formatOvers(bowler.legalBalls)}
                    </td>
                    <td className="py-3.5 px-4 text-right text-[#59605A] tabular-nums">
                      {bowler.maidens ?? 0}
                    </td>
                    <td className="py-3.5 px-4 text-right text-[#59605A] tabular-nums">
                      {bowler.runs}
                    </td>
                    <td className="py-3.5 px-4 text-right font-display text-xl font-extrabold text-[#FF7048] tabular-nums">
                      {bowler.wickets}
                    </td>
                    <td className="py-3.5 px-4 text-right text-[#858B83] tabular-nums">
                      {bowler.wides}
                    </td>
                    <td className="py-3.5 px-4 text-right text-[#858B83] tabular-nums">
                      {bowler.noBalls}
                    </td>
                    <td className="py-3.5 px-5 text-right font-semibold text-[#245C43] tabular-nums">
                      {econ}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
