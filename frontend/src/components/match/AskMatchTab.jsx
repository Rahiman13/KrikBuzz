import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Bot, Send, Sparkles, User } from "lucide-react";
import { askMatchDetailed, askMatchQuestion } from "../../api/matchApi";
import { useAuth } from "../../context/AuthContext";
import { Spinner } from "../common/Spinner";

const SUGGESTIONS = [
  "What is the current score?",
  "What is the run rate?",
  "Who is the top scorer?",
  "What happened in the previous over?",
  "How many wickets have fallen?",
  "Predict the final innings score",
  "Forecast the next 5 overs",
  "Who has momentum?",
];

const CATEGORY_BADGE = {
  fact: { label: "FACT", cls: "bg-[#102B24] text-[#C8F169]" },
  estimate: { label: "ESTIMATE", cls: "bg-[#FF7048] text-white" },
  analysis: { label: "ANALYSIS", cls: "bg-[#245C43] text-white" },
  clarification: { label: "CLARIFICATION", cls: "bg-[#E9E4D7] text-[#102B24]" },
  unavailable: { label: "UNAVAILABLE", cls: "bg-[#E9E4D7] text-[#59605A]" },
};

const MAX_QUESTION_LENGTH = 500;

export function AskMatchTab({ matchId, history, onHistoryChange }) {
  const { isAuthenticated } = useAuth();
  const [question, setQuestion] = useState("");
  const [localHistory, setLocalHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const inFlightRef = useRef(false);
  const nextIdRef = useRef(1);

  const isControlled = Array.isArray(history) && typeof onHistoryChange === "function";
  const entries = isControlled ? history : localHistory;

  const appendEntry = (entry) => {
    if (isControlled) {
      onHistoryChange((prev) => [...prev, entry]);
    } else {
      setLocalHistory((prev) => [...prev, entry]);
    }
  };

  const submitQuestion = async (rawQuestion) => {
    const q = rawQuestion.trim();
    if (!q || inFlightRef.current || loading) return;

    inFlightRef.current = true;
    setLoading(true);
    setError(null);
    setQuestion("");

    try {
      const previousQuestion =
        entries.length > 0 ? entries[entries.length - 1]?.question || null : null;
      const response =
        typeof askMatchDetailed === "function"
          ? await askMatchDetailed(matchId, q, previousQuestion)
          : { answer: await askMatchQuestion(matchId, q), analysis: null };
      const answer =
        typeof response === "string"
          ? response
          : response?.answer || "No answer returned from the server.";
      const analysis =
        response && typeof response === "object" ? response.analysis ?? null : null;
      const entryId = `qa-${nextIdRef.current++}`;
      appendEntry({
        id: entryId,
        question: q,
        answer,
        analysis,
      });
    } catch (err) {
      setError(err.message || "Ask Match AI is currently unavailable.");
      setQuestion(q);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    submitQuestion(question);
  };

  if (!isAuthenticated) {
    return (
      <div className="bg-[#102B24] text-white p-10 sm:p-12 border border-[#102B24] text-center">
        <div className="w-12 h-12 bg-[#C8F169] text-[#102B24] flex items-center justify-center mx-auto mb-4">
          <Sparkles className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="font-display text-3xl font-extrabold uppercase tracking-tight">
          Sign In To Ask The Analyst
        </h2>
        <p className="text-sm text-[#F4F1E8]/70 mt-2 max-w-md mx-auto mb-6">
          Query live match scorelines, run rates, top scorers, and last-over summaries grounded strictly in persisted match data.
        </p>
        <Link
          to="/login"
          className="inline-flex items-center px-6 py-3 bg-[#C8F169] text-[#102B24] font-display text-sm font-extrabold uppercase tracking-[0.14em] hover:bg-white transition-colors"
        >
          Log In To Ask AI
        </Link>
      </div>
    );
  }

  return (
    <div className="bg-white border border-[#D5CFC0] flex flex-col">
      <div className="px-5 py-4 bg-[#102B24] flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-white flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#C8F169]" aria-hidden="true" />
          Studio Analyst · Ask Match AI
        </h2>
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#F4F1E8]/60">
          Fact-Grounded
        </span>
      </div>

      <div className="p-5 sm:p-7 space-y-6">
        {/* Prompt suggestions */}
        <div>
          <p className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#858B83] mb-3">
            Quick Prompts
          </p>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                disabled={loading}
                onClick={() => submitQuestion(s)}
                className="px-3.5 py-2 border border-[#CFC9B9] bg-[#F4F1E8] hover:border-[#102B24] hover:bg-[#E7E2D4] text-xs sm:text-sm font-medium text-[#202522] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* Answer / Q&A Transcript Panel */}
        {entries.length > 0 ? (
          <div className="border border-dashed border-[#CFC9B9] bg-[#F4F1E8]/45 p-4 sm:p-6 space-y-5 max-h-[440px] overflow-y-auto">
            {entries.map((item) => (
              <div key={item.id} className="space-y-3">
                <div className="flex items-start gap-2.5 justify-end">
                  <div className="border border-[#102B24] bg-[#C8F169] px-4 py-2.5 text-sm font-semibold text-[#102B24] max-w-[85%]">
                    {item.question}
                  </div>
                  <span className="w-8 h-8 bg-[#202522] text-white flex items-center justify-center shrink-0">
                    <User className="w-4 h-4" aria-hidden="true" />
                  </span>
                </div>

                <div className="flex items-start gap-2.5">
                  <span className="w-8 h-8 bg-[#102B24] text-[#C8F169] flex items-center justify-center shrink-0">
                    <Bot className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="border-l-4 border-[#102B24] bg-white border-y border-r border-y-[#D5CFC0] border-r-[#D5CFC0] px-4 py-3 text-sm text-[#202522] leading-relaxed max-w-[88%] space-y-3">
                    {item.analysis ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {(() => {
                          const badge =
                            CATEGORY_BADGE[item.analysis.category] ||
                            CATEGORY_BADGE.fact;
                          return (
                            <span
                              className={`inline-block px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-[0.14em] ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                          );
                        })()}
                        {item.analysis.title ? (
                          <span className="font-display text-xs font-extrabold uppercase tracking-[0.1em] text-[#102B24]">
                            {item.analysis.title}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    <p>{item.answer}</p>

                    {Array.isArray(item.analysis?.stats) && item.analysis.stats.length > 0 ? (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                        {item.analysis.stats.map((stat) => (
                          <div
                            key={`${item.id}-${stat.label}`}
                            className="bg-[#F4F1E8]/80 border border-[#E0DACB] px-2.5 py-1.5"
                          >
                            <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-[#858B83]">
                              {stat.label}
                            </span>
                            <span className="block font-display text-sm font-extrabold text-[#102B24] tabular-nums">
                              {stat.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {item.analysis?.forecast ? (
                      <div className="border-l-2 border-[#FF7048] bg-[#FFF5F2] px-3 py-2 text-xs text-[#5A2718] space-y-2">
                        {Array.isArray(item.analysis.forecast.teamEstimates) &&
                        item.analysis.forecast.teamEstimates.length === 2 ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] font-bold text-[#102B24]">
                              <span>
                                {item.analysis.forecast.teamEstimates[0].team}:{" "}
                                {item.analysis.forecast.teamEstimates[0].pct}%
                              </span>
                              <span>
                                {item.analysis.forecast.teamEstimates[1].team}:{" "}
                                {item.analysis.forecast.teamEstimates[1].pct}%
                              </span>
                            </div>
                            <div className="w-full h-2 bg-[#E9E4D7] flex overflow-hidden">
                              <div
                                className="h-full bg-[#102B24]"
                                style={{
                                  width: `${item.analysis.forecast.teamEstimates[0].pct}%`,
                                }}
                              />
                              <div
                                className="h-full bg-[#FF7048]"
                                style={{
                                  width: `${item.analysis.forecast.teamEstimates[1].pct}%`,
                                }}
                              />
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 font-bold uppercase tracking-[0.08em] text-[10px]">
                              <span>
                                {item.analysis.forecast.isEvenlyBalanced
                                  ? "Evenly Balanced (Heuristic)"
                                  : `Edge: ${item.analysis.forecast.mostLikelyWinner} (Heuristic)`}
                              </span>
                              <span>
                                Method Reliability:{" "}
                                {item.analysis.forecast.modelReliability ||
                                  item.analysis.forecast.confidence}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 font-bold uppercase tracking-[0.08em] text-[10px]">
                            <span>
                              Estimate Range: {item.analysis.forecast.low}–{item.analysis.forecast.high} {item.analysis.forecast.unit}
                            </span>
                            <span>
                              Reliability:{" "}
                              {item.analysis.forecast.modelReliability ||
                                item.analysis.forecast.confidence}
                            </span>
                          </div>
                        )}
                        {Array.isArray(item.analysis.forecast.assumptions) &&
                        item.analysis.forecast.assumptions.length > 0 ? (
                          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[#6E3B2B]">
                            {item.analysis.forecast.assumptions.map((a, idx) => (
                              <li key={`${item.id}-assump-${idx}`}>{a}</li>
                            ))}
                          </ul>
                        ) : null}
                        {item.analysis.forecast.methodology ? (
                          <p className="text-[10px] text-[#858B83] italic">
                            {item.analysis.forecast.methodology}
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {Array.isArray(item.analysis?.notes) && item.analysis.notes.length > 0 ? (
                      <div className="space-y-1 pt-1 border-t border-[#ECE7DA]">
                        {item.analysis.notes.map((note, idx) => (
                          <p key={`${item.id}-note-${idx}`} className="text-xs text-[#59605A]">
                            {note}
                          </p>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="min-h-[190px] border border-dashed border-[#CFC9B9] bg-[#F4F1E8]/45 px-6 py-12 flex items-center justify-center text-center">
            <p className="text-sm text-[#858B83]">
              Pick a quick prompt above or type your own question below.
            </p>
          </div>
        )}

        {loading ? (
          <div className="py-1">
            <Spinner size="sm" label="Reading match records..." />
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="border-l-4 border-[#FF7048] bg-[#FFF2EC] px-4 py-3 text-xs sm:text-sm font-medium text-[#8C2D12] flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 text-[#FF7048] shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-2.5 pt-5 border-t-2 border-[#102B24]">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <label htmlFor="ask-ai-input" className="sr-only">
              Ask a question about this match
            </label>
            <input
              id="ask-ai-input"
              type="text"
              maxLength={MAX_QUESTION_LENGTH}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask something about this match..."
              className="flex-1 border border-[#CFC9B9] bg-[#F4F1E8]/35 px-4 py-3.5 text-sm sm:text-base text-[#202522] placeholder:text-[#858B83] focus:border-[#102B24] focus:bg-white focus:outline-none transition-colors"
            />
            <button
              type="submit"
              disabled={loading || !question.trim()}
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-[#102B24] text-[#C8F169] font-display text-sm font-extrabold uppercase tracking-[0.14em] hover:bg-[#0B211B] disabled:opacity-55 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>{loading ? "Asking..." : "Ask"}</span>
            </button>
          </div>
          <div className="flex justify-end text-xs text-[#858B83] tabular-nums">
            {question.length}/{MAX_QUESTION_LENGTH}
          </div>
        </form>
      </div>
    </div>
  );
}
