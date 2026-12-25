import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  LayoutGrid,
  MessageSquare,
  MessageSquareText,
  Sparkles,
  Table2,
  Target,
  Trophy,
} from "lucide-react";
import { getMatchBalls, getMatchById } from "../api/matchApi";
import { getLeaderboard } from "../api/leaderboardApi";
import { getChatHistory } from "../api/chatApi";
import { getCommentary } from "../api/commentaryApi";
import { useAuth } from "../context/AuthContext";
import { useMatchSocket } from "../hooks/useMatchSocket";
import { deriveMatchStatsFromBalls, getTeamsForInnings } from "../utils/formatters";
import { Spinner } from "../components/common/Spinner";
import { StateMessage } from "../components/common/StateMessage";
import { ScoreboardHeader } from "../components/scoreboard/ScoreboardHeader";
import { OverviewTab } from "../components/match/OverviewTab";
import { ScorecardTab } from "../components/match/ScorecardTab";
import { CommentaryTab } from "../components/match/CommentaryTab";
import { PredictionsTab } from "../components/match/PredictionsTab";
import { LeaderboardTab } from "../components/match/LeaderboardTab";
import { ChatTab } from "../components/chat/ChatTab";
import { AskMatchTab } from "../components/match/AskMatchTab";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "scorecard", label: "Scorecard", icon: Table2 },
  { id: "commentary", label: "Commentary", icon: MessageSquareText },
  { id: "predictions", label: "Predictions", icon: Target },
  { id: "leaderboard", label: "Leaderboard", icon: Trophy },
  { id: "chat", label: "Chat", icon: MessageSquare },
  { id: "ask", label: "Ask AI", icon: Sparkles },
];

const mergeUniqueBalls = (existing, incoming) => {
  const map = new Map();
  for (const ball of existing) {
    if (ball?.seq) map.set(ball.seq, ball);
  }
  for (const ball of incoming) {
    if (ball?.seq) map.set(ball.seq, ball);
  }
  return [...map.values()].sort((a, b) => a.seq - b.seq);
};

const mergeUniqueCommentary = (existing, incoming) => {
  const map = new Map();
  for (const item of existing) {
    if (item?.ballSeq) map.set(item.ballSeq, item);
  }
  for (const item of incoming) {
    if (item?.ballSeq) map.set(item.ballSeq, item);
  }
  return [...map.values()].sort((a, b) => a.ballSeq - b.ballSeq);
};

const mergeUniqueChat = (existing, incoming) => {
  const map = new Map();
  for (const msg of existing) {
    if (msg?.id) map.set(msg.id, msg);
  }
  for (const msg of incoming) {
    if (msg?.id) map.set(msg.id, msg);
  }
  return [...map.values()].sort(
    (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );
};

export default function MatchDetails() {
  const { id } = useParams();
  return <MatchDetailsInner key={id} id={id} />;
}

function MatchDetailsInner({ id }) {
  const { isAuthenticated, user } = useAuth();
  const [activeTab, setActiveTab] = useState("overview");

  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [wsReady, setWsReady] = useState(false);
  const [initialSeq, setInitialSeq] = useState(0);

  // Commentary state
  const [commentary, setCommentary] = useState([]);
  const [commentaryCursor, setCommentaryCursor] = useState(null);
  const [commentaryLoading, setCommentaryLoading] = useState(true);
  const [commentaryLoadingMore, setCommentaryLoadingMore] = useState(false);
  const [commentaryError, setCommentaryError] = useState(null);

  // Leaderboard state
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);
  const [leaderboardRefreshing, setLeaderboardRefreshing] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState(null);

  // Chat state
  const [chatMessages, setChatMessages] = useState([]);
  const [chatCursor, setChatCursor] = useState(null);
  const [chatLoading, setChatLoading] = useState(true);
  const [chatLoadingMore, setChatLoadingMore] = useState(false);
  const [chatError, setChatError] = useState(null);

  // Ask AI state (persisted across tab switches, isolated by MatchDetailsInner key={id})
  const [askHistory, setAskHistory] = useState([]);

  // Bumped whenever overs finish, leaderboard updates, or user hits Sync so PredictionsTab re-fetches settled points
  const [predictionsVersion, setPredictionsVersion] = useState(0);

  const loadLeaderboard = useCallback(
    async ({ silent = false } = {}) => {
      if (!id) return;
      if (silent) setLeaderboardRefreshing(true);
      else setLeaderboardLoading(true);
      setLeaderboardError(null);
      try {
        const data = await getLeaderboard(id);
        setLeaderboard(data);
      } catch (err) {
        setLeaderboardError(err.message || "Could not load leaderboard.");
      } finally {
        setLeaderboardLoading(false);
        setLeaderboardRefreshing(false);
      }
    },
    [id]
  );

  const loadCommentary = useCallback(
    async ({ before = null } = {}) => {
      if (!id) return;
      if (before !== null) setCommentaryLoadingMore(true);
      else setCommentaryLoading(true);
      setCommentaryError(null);
      try {
        const result = await getCommentary(id, { limit: 25, before });
        setCommentary((prev) => mergeUniqueCommentary(prev, result.commentary));
        setCommentaryCursor(result.nextCursor);
      } catch (err) {
        setCommentaryError(err.message || "Could not load AI commentary.");
      } finally {
        setCommentaryLoading(false);
        setCommentaryLoadingMore(false);
      }
    },
    [id]
  );

  const loadChat = useCallback(
    async ({ before = null } = {}) => {
      if (!id) return;
      if (before) setChatLoadingMore(true);
      else setChatLoading(true);
      setChatError(null);
      try {
        const result = await getChatHistory(id, { limit: 30, before });
        setChatMessages((prev) => mergeUniqueChat(prev, result.messages));
        setChatCursor(result.nextCursor);
      } catch (err) {
        setChatError(err.message || "Could not load chat messages.");
      } finally {
        setChatLoading(false);
        setChatLoadingMore(false);
      }
    },
    [id]
  );

  const loadMatchCore = useCallback(
    async ({ silent = false } = {}) => {
      if (!id) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const [matchData, ballsData] = await Promise.all([
          getMatchById(id),
          getMatchBalls(id, 0),
        ]);
        setMatch(matchData);
        const sortedBalls = mergeUniqueBalls([], ballsData);
        setBalls(sortedBalls);
        setInitialSeq(
          sortedBalls.length > 0 ? sortedBalls[sortedBalls.length - 1].seq : 0
        );
        setWsReady(true);
      } catch (err) {
        setError(err.message || "Could not load match details.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [id]
  );

  useEffect(() => {
    if (!id) return undefined;
    let active = true;

    Promise.all([getMatchById(id), getMatchBalls(id, 0)])
      .then(([matchData, ballsData]) => {
        if (!active) return;
        const sortedBalls = mergeUniqueBalls([], ballsData);
        setMatch(matchData);
        setBalls(sortedBalls);
        setInitialSeq(
          sortedBalls.length > 0 ? sortedBalls[sortedBalls.length - 1].seq : 0
        );
        setError(null);
        setWsReady(true);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Could not load match details.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    getCommentary(id, { limit: 25 })
      .then((result) => {
        if (!active) return;
        setCommentary(mergeUniqueCommentary([], result.commentary));
        setCommentaryCursor(result.nextCursor);
        setCommentaryError(null);
      })
      .catch((err) => {
        if (!active) return;
        setCommentaryError(err.message || "Could not load AI commentary.");
      })
      .finally(() => {
        if (active) setCommentaryLoading(false);
      });

    getLeaderboard(id)
      .then((data) => {
        if (!active) return;
        setLeaderboard(data);
        setLeaderboardError(null);
      })
      .catch((err) => {
        if (!active) return;
        setLeaderboardError(err.message || "Could not load leaderboard.");
      })
      .finally(() => {
        if (active) setLeaderboardLoading(false);
      });

    getChatHistory(id, { limit: 30 })
      .then((result) => {
        if (!active) return;
        setChatMessages(mergeUniqueChat([], result.messages));
        setChatCursor(result.nextCursor);
        setChatError(null);
      })
      .catch((err) => {
        if (!active) return;
        setChatError(err.message || "Could not load chat messages.");
      })
      .finally(() => {
        if (active) setChatLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  const handleWsBall = useCallback((ball) => {
    setMatch((prev) => {
      if (!prev) return prev;
      if (prev.status === "completed" || prev.status === "archived") {
        return prev;
      }
      const ballInnings =
        Number.isSafeInteger(ball?.innings) && ball.innings >= 1
          ? ball.innings
          : prev.currentInnings || 1;
      const inningsChanged = ballInnings !== (prev.currentInnings || 1);
      const nextBase = {
        ...prev,
        currentInnings: ballInnings,
        battingTeam: inningsChanged ? null : prev.battingTeam,
        bowlingTeam: inningsChanged ? null : prev.bowlingTeam,
        status:
          prev.status === "scheduled" || prev.status === "paused"
            ? "live"
            : prev.status,
      };
      const { battingTeam, bowlingTeam } = getTeamsForInnings(nextBase, ballInnings);
      return {
        ...nextBase,
        battingTeam,
        bowlingTeam,
      };
    });
    setBalls((prev) => {
      if (prev.some((b) => b.seq === ball.seq)) return prev;
      return mergeUniqueBalls(prev, [ball]);
    });
    const isLegal =
      ball?.isLegalDelivery !== false &&
      ball?.extrasType !== "wide" &&
      ball?.extrasType !== "no-ball";
    if (isLegal && ball?.ball >= 6) {
      setPredictionsVersion((v) => v + 1);
    }
  }, []);

  const handleWsMatchState = useCallback(
    (stateEvent) => {
      if (!stateEvent?.event) return;
      setMatch((prev) => {
        if (!prev) return prev;
        const nextInnings = Number.isSafeInteger(stateEvent.currentInnings)
          ? stateEvent.currentInnings
          : prev.currentInnings || 1;
        const inningsChanged = nextInnings !== (prev.currentInnings || 1);
        const nextBase = {
          ...prev,
          ...(typeof stateEvent.status === "string" ? { status: stateEvent.status } : {}),
          currentInnings: nextInnings,
          battingTeam: inningsChanged ? null : prev.battingTeam,
          bowlingTeam: inningsChanged ? null : prev.bowlingTeam,
          ...(Number.isSafeInteger(stateEvent.runs) ? { runs: stateEvent.runs } : {}),
          ...(Number.isSafeInteger(stateEvent.wickets) ? { wickets: stateEvent.wickets } : {}),
          ...(Number.isSafeInteger(stateEvent.legalBalls)
            ? { legalBalls: stateEvent.legalBalls }
            : {}),
          ...(Number.isSafeInteger(stateEvent.target) ? { target: stateEvent.target } : {}),
          ...(stateEvent.result ? { result: stateEvent.result } : {}),
          ...(stateEvent.simulationState ? { simulationState: stateEvent.simulationState } : {}),
          ...(stateEvent.followOn
            ? {
                testState: {
                  ...(prev.testState || {}),
                  followOn: stateEvent.followOn,
                },
              }
            : {}),
          ...(stateEvent.declaration
            ? {
                testState: {
                  ...(prev.testState || {}),
                  declarations: [
                    ...(Array.isArray(prev.testState?.declarations)
                      ? prev.testState.declarations.filter(
                          (d) => d.innings !== stateEvent.declaration.innings
                        )
                      : []),
                    stateEvent.declaration,
                  ],
                },
              }
            : {}),
        };
        const { battingTeam, bowlingTeam } = getTeamsForInnings(nextBase, nextInnings);
        return {
          ...nextBase,
          battingTeam,
          bowlingTeam,
        };
      });

      if (stateEvent.event === "over_completed") {
        setPredictionsVersion((v) => v + 1);
        loadLeaderboard({ silent: true });
      }
      if (
        stateEvent.event === "innings_completed" ||
        stateEvent.event === "innings_declared" ||
        stateEvent.event === "follow_on_available" ||
        stateEvent.event === "follow_on_decided" ||
        stateEvent.event === "innings_started" ||
        stateEvent.event === "match_completed" ||
        stateEvent.event === "result_available"
      ) {
        setPredictionsVersion((v) => v + 1);
        loadMatchCore({ silent: true });
        loadLeaderboard({ silent: true });
      }
    },
    [loadLeaderboard, loadMatchCore]
  );

  const handleWsChat = useCallback((msg) => {
    setChatMessages((prev) => mergeUniqueChat(prev, [msg]));
  }, []);

  const handleWsLeaderboard = useCallback((board) => {
    setLeaderboard(board);
    setPredictionsVersion((v) => v + 1);
  }, []);

  const handleWsCommentary = useCallback((entry) => {
    setCommentary((prev) => mergeUniqueCommentary(prev, [entry]));
  }, []);

  const handleWsGap = useCallback(() => {
    getMatchBalls(id, 0)
      .then((ballsData) => {
        setBalls((prev) => mergeUniqueBalls(prev, ballsData));
      })
      .catch(() => {
        // WS reconnect replay handles recovery
      });
  }, [id]);

  const { wsStatus, wsDetail, reconnectNow, syncSeq } = useMatchSocket({
    matchId: match?.matchId,
    enabled: Boolean(wsReady && isAuthenticated && match?.matchId),
    initialSince: initialSeq,
    onBall: handleWsBall,
    onMatchState: handleWsMatchState,
    onChat: handleWsChat,
    onLeaderboard: handleWsLeaderboard,
    onCommentary: handleWsCommentary,
    onGapDetected: handleWsGap,
  });

  useEffect(() => {
    if (balls.length > 0) {
      syncSeq(balls[balls.length - 1].seq);
    }
  }, [balls, syncSeq]);

  const derived = useMemo(
    () => deriveMatchStatsFromBalls(balls, match),
    [balls, match]
  );

  const liveScore = useMemo(() => {
    if (!derived.currentInningsSummary) return null;
    return {
      innings: derived.currentInningsSummary.innings,
      runs: derived.currentInningsSummary.runs,
      wickets: derived.currentInningsSummary.wickets,
      legalBalls: derived.currentInningsSummary.legalBalls,
    };
  }, [derived]);

  const effectiveMatch = useMemo(() => {
    if (!match) return null;
    if (!liveScore) {
      const { battingTeam, bowlingTeam } = getTeamsForInnings(match, match.currentInnings || 1);
      return { ...match, battingTeam, bowlingTeam };
    }
    const innChanged = liveScore.innings !== (match.currentInnings || 1);
    const nextBase = {
      ...match,
      currentInnings: liveScore.innings,
      battingTeam: innChanged ? null : match.battingTeam,
      bowlingTeam: innChanged ? null : match.bowlingTeam,
      runs: liveScore.runs,
      wickets: liveScore.wickets,
      legalBalls: liveScore.legalBalls,
    };
    const { battingTeam, bowlingTeam } = getTeamsForInnings(nextBase, liveScore.innings);
    const inn1 = derived.inningsList.find((inn) => inn.innings === 1);
    const target =
      liveScore.innings === 2 && inn1 ? inn1.runs + 1 : match.target ?? null;
    return {
      ...nextBase,
      battingTeam,
      bowlingTeam,
      ...(target !== null ? { target } : {}),
    };
  }, [match, liveScore, derived.inningsList]);

  const handleRefreshAll = () => {
    loadMatchCore({ silent: true });
    loadCommentary();
    loadLeaderboard({ silent: true });
    loadChat();
    setPredictionsVersion((v) => v + 1);
  };

  if (loading) {
    return (
      <div className="py-28 flex justify-center">
        <Spinner size="lg" label="Loading broadcast feed..." />
      </div>
    );
  }

  if (error || !effectiveMatch) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
        <StateMessage
          tone="error"
          title="Match could not be loaded"
          description={error || "The requested match was not found."}
          action={
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => loadMatchCore()}
                className="px-5 py-2.5 bg-[#102B24] text-[#C8F169] font-display text-sm font-bold uppercase tracking-[0.14em] hover:bg-[#245C43] cursor-pointer"
              >
                Retry
              </button>
              <Link
                to="/"
                className="px-5 py-2.5 border border-[#102B24] text-[#102B24] font-display text-sm font-bold uppercase tracking-[0.14em] hover:bg-[#E9E4D7]"
              >
                All Matches
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div>
      {/* FULL-BLEED LIVE BROADCAST SCOREBOARD */}
      <ScoreboardHeader
        match={effectiveMatch}
        score={liveScore}
        recentBalls={derived.currentInningsSummary?.recentBalls || balls}
        wsStatus={wsStatus}
        wsDetail={wsDetail}
        onRefresh={handleRefreshAll}
        refreshing={refreshing}
        onReconnect={reconnectNow}
      />

      {/* BROADCAST TAB STRIP */}
      <div className="sticky top-16 z-30 bg-[#0B211B] border-b-2 border-[#C8F169]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <nav
            className="flex items-center gap-1 overflow-x-auto"
            aria-label="Match sections"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 px-4 py-3.5 font-display text-xs sm:text-sm font-bold uppercase tracking-[0.12em] whitespace-nowrap transition-colors cursor-pointer ${
                    isActive
                      ? "bg-[#C8F169] text-[#102B24]"
                      : "text-[#F4F1E8]/75 hover:text-white hover:bg-white/5"
                  }`}
                  aria-current={isActive ? "page" : undefined}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {tab.label}
                  {tab.id === "chat" && chatMessages.length > 0 ? (
                    <span
                      className={`text-[11px] px-1.5 py-0.5 leading-none tabular-nums ${
                        isActive
                          ? "bg-[#102B24] text-[#C8F169]"
                          : "bg-white/15 text-white"
                      }`}
                    >
                      {chatMessages.length}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* WARM IVORY TAB CONTENT STAGE */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        {activeTab === "overview" ? (
          <OverviewTab
            match={effectiveMatch}
            derived={derived}
            ballsCount={balls.length}
            commentary={commentary}
            onSelectTab={setActiveTab}
          />
        ) : null}

        {activeTab === "scorecard" ? <ScorecardTab derived={derived} match={effectiveMatch} /> : null}

        {activeTab === "commentary" ? (
          <CommentaryTab
            balls={balls}
            commentary={commentary}
            commentaryLoading={commentaryLoading}
            commentaryError={commentaryError}
            hasMoreCommentary={commentaryCursor !== null}
            loadingMoreCommentary={commentaryLoadingMore}
            onLoadMoreCommentary={() => loadCommentary({ before: commentaryCursor })}
          />
        ) : null}

        {activeTab === "predictions" ? (
          <PredictionsTab
            key={`${effectiveMatch.matchId}-${user?.id || "guest"}`}
            match={effectiveMatch}
            balls={balls}
            refreshVersion={predictionsVersion}
            onPredictionSubmitted={() => loadLeaderboard({ silent: true })}
          />
        ) : null}

        {activeTab === "leaderboard" ? (
          <LeaderboardTab
            leaderboard={leaderboard}
            loading={leaderboardLoading}
            refreshing={leaderboardRefreshing}
            error={leaderboardError}
            onRefresh={() => loadLeaderboard({ silent: true })}
            currentUserName={user?.name}
          />
        ) : null}

        {activeTab === "chat" ? (
          <ChatTab
            matchId={effectiveMatch.matchId}
            messages={chatMessages}
            loading={chatLoading}
            error={chatError}
            hasMore={Boolean(chatCursor)}
            loadingMore={chatLoadingMore}
            onLoadMore={() => loadChat({ before: chatCursor })}
            onMessageSent={(msg) => setChatMessages((prev) => mergeUniqueChat(prev, [msg]))}
          />
        ) : null}

        {activeTab === "ask" ? (
          <AskMatchTab
            matchId={effectiveMatch.matchId}
            history={askHistory}
            onHistoryChange={setAskHistory}
          />
        ) : null}
      </div>
    </div>
  );
}
