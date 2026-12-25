import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, Link } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MatchDetails from "../pages/MatchDetails";
import { AuthProvider } from "../context/AuthContext";
import * as matchApi from "../api/matchApi";
import * as commentaryApi from "../api/commentaryApi";
import * as leaderboardApi from "../api/leaderboardApi";
import * as chatApi from "../api/chatApi";

vi.mock("../api/matchApi", () => ({
  getMatchById: vi.fn(),
  getMatchBalls: vi.fn(),
  askMatchQuestion: vi.fn(),
  askMatchDetailed: vi.fn(),
}));
vi.mock("../api/commentaryApi", () => ({ getCommentary: vi.fn() }));
vi.mock("../api/leaderboardApi", () => ({ getLeaderboard: vi.fn() }));
vi.mock("../api/chatApi", () => ({
  getChatHistory: vi.fn(),
  sendChatMessage: vi.fn(),
}));
vi.mock("../hooks/useMatchSocket", () => ({
  useMatchSocket: () => ({
    wsStatus: "disconnected",
    wsDetail: null,
    reconnectNow: vi.fn(),
    syncSeq: vi.fn(),
  }),
}));

const seedAuth = () => {
  const jwt = `e30.${btoa(JSON.stringify({ sub: "u1", exp: Math.floor(Date.now() / 1000) + 3600 }))}.sig`;
  localStorage.setItem("krikbuzz_auth_token", jwt);
  localStorage.setItem(
    "krikbuzz_auth_user",
    JSON.stringify({ id: "u1", name: "Fan User", email: "fan@test.com", role: "fan" })
  );
};

describe("Ask AI conversation persistence & match isolation", () => {
  beforeEach(() => {
    seedAuth();
    matchApi.getMatchById.mockImplementation((id) =>
      Promise.resolve({
        matchId: id,
        title: `Match ${id}`,
        teamA: "India",
        teamB: "Australia",
        venue: "MCG",
        format: "T20",
        status: "live",
        currentInnings: 1,
        runs: 25,
        wickets: 1,
        legalBalls: 12,
      })
    );
    matchApi.askMatchQuestion.mockReset();
    matchApi.askMatchDetailed.mockReset();
    matchApi.askMatchDetailed.mockResolvedValue({
      answer: "The current score is 25/1 in 2.0 overs.",
      analysis: {
        intent: "current_score",
        category: "fact",
        isEstimate: false,
        title: "Current Score",
        stats: [{ label: "Score", value: "25/1" }],
        forecast: null,
        notes: [],
      },
    });
    matchApi.getMatchBalls.mockResolvedValue([]);
    commentaryApi.getCommentary.mockResolvedValue({ commentary: [], nextCursor: null });
    leaderboardApi.getLeaderboard.mockResolvedValue([]);
    chatApi.getChatHistory.mockResolvedValue({ messages: [], nextCursor: null });
  });

  it("preserves Q&A history when switching match tabs and isolates by match ID", async () => {
    const user = userEvent.setup();
    matchApi.askMatchQuestion.mockResolvedValueOnce("The current score is 25/1 in 2.0 overs.");

    render(
      <MemoryRouter initialEntries={["/match/m1"]}>
        <AuthProvider>
          <Link to="/match/m2">Go to Match 2</Link>
          <Routes>
            <Route path="/match/:id" element={<MatchDetails />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    await screen.findByText(/Match m1/i);
    await user.click(screen.getByRole("button", { name: /ask ai/i }));
    await user.click(screen.getByRole("button", { name: /what is the current score\?/i }));

    await waitFor(() => {
      expect(screen.getByText(/the current score is 25\/1/i)).toBeInTheDocument();
    });

    // Switch to Overview and back to Ask AI — history must remain
    await user.click(screen.getByRole("button", { name: /^overview$/i }));
    expect(screen.queryByText(/the current score is 25\/1/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /ask ai/i }));
    expect(screen.getByText(/the current score is 25\/1/i)).toBeInTheDocument();

    // Navigate to a different match — history must be isolated/empty
    await user.click(screen.getByRole("link", { name: /go to match 2/i }));
    await screen.findByText(/Match m2/i);
    await user.click(screen.getByRole("button", { name: /ask ai/i }));
    expect(screen.queryByText(/the current score is 25\/1/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/pick a quick prompt above or type your own question below/i)
    ).toBeInTheDocument();
  });

  it("prevents duplicate Ask AI API submissions while a request is in flight", async () => {
    const user = userEvent.setup();
    let resolveAnswer;
    matchApi.askMatchDetailed.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAnswer = resolve;
      })
    );

    render(
      <MemoryRouter initialEntries={["/match/m1"]}>
        <AuthProvider>
          <Routes>
            <Route path="/match/:id" element={<MatchDetails />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    await screen.findByText(/Match m1/i);
    await user.click(screen.getByRole("button", { name: /ask ai/i }));
    const promptBtn = screen.getByRole("button", { name: /what is the run rate\?/i });

    await user.click(promptBtn);
    await user.click(promptBtn);
    expect(matchApi.askMatchDetailed).toHaveBeenCalledTimes(1);

    resolveAnswer({
      answer: "The current run rate is 12.50.",
      analysis: {
        intent: "run_rate",
        category: "fact",
        isEstimate: false,
        title: "Current Run Rate",
        stats: [{ label: "CRR", value: "12.50 RPO" }],
        forecast: null,
        notes: [],
      },
    });
    await waitFor(() => {
      expect(screen.getByText(/12\.50/i)).toBeInTheDocument();
    });
  });

  it("renders structured ESTIMATE forecast card with range, confidence, and assumptions", async () => {
    const user = userEvent.setup();
    matchApi.askMatchDetailed.mockResolvedValueOnce({
      answer: "Projected final 1st-innings score: approximately 165 runs (estimated range 148–182).",
      analysis: {
        intent: "projected_innings_score",
        category: "estimate",
        isEstimate: true,
        title: "Projected 1st Innings Total",
        stats: [
          { label: "Projected", value: "165 runs" },
          { label: "Range", value: "148–182" },
        ],
        forecast: {
          projected: 165,
          low: 148,
          high: 182,
          unit: "runs",
          confidence: "medium",
          assumptions: ["Blends overall CRR with recent scoring rate."],
          methodology: "Heuristic projection.",
        },
        notes: ["If you meant highest individual batter score, check top scorer."],
      },
    });

    render(
      <MemoryRouter initialEntries={["/match/m1"]}>
        <AuthProvider>
          <Routes>
            <Route path="/match/:id" element={<MatchDetails />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    await screen.findByText(/Match m1/i);
    await user.click(screen.getByRole("button", { name: /ask ai/i }));
    await user.click(screen.getByRole("button", { name: /predict the final innings score/i }));

    await waitFor(() => {
      expect(screen.getByText("ESTIMATE")).toBeInTheDocument();
      expect(screen.getByText(/estimate range: 148–182 runs/i)).toBeInTheDocument();
      expect(screen.getByText(/reliability: medium/i)).toBeInTheDocument();
      expect(screen.getByText(/blends overall crr/i)).toBeInTheDocument();
    });
  });

  it("renders dual-team win estimate bar and separate method reliability label", async () => {
    const user = userEvent.setup();
    matchApi.askMatchDetailed.mockResolvedValueOnce({
      answer: "India currently has a slight advantage, with an estimated 52% chance compared with Australia's 48%.",
      analysis: {
        intent: "likely_winner",
        category: "estimate",
        isEstimate: true,
        title: "Match Winner Outlook",
        stats: [
          { label: "India", value: "52%" },
          { label: "Australia", value: "48%" },
        ],
        forecast: {
          projected: 48,
          low: 33,
          high: 63,
          unit: "% (heuristic)",
          confidence: "high",
          modelReliability: "high",
          isEvenlyBalanced: false,
          mostLikelyWinner: "India",
          teamEstimates: [
            { team: "India", pct: 52 },
            { team: "Australia", pct: 48 },
          ],
          assumptions: ["Heuristic team estimates sum to 100%."],
          methodology: "Heuristic chase estimate.",
        },
        notes: [],
      },
    });

    render(
      <MemoryRouter initialEntries={["/match/m1"]}>
        <AuthProvider>
          <Routes>
            <Route path="/match/:id" element={<MatchDetails />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    await screen.findByText(/Match m1/i);
    await user.click(screen.getByRole("button", { name: /ask ai/i }));
    const input = screen.getByPlaceholderText(/ask something about this match/i);
    await user.type(input, "Who will win this match?");
    await user.click(screen.getByRole("button", { name: /^ask$/i }));

    await waitFor(() => {
      expect(screen.getByText("India: 52%")).toBeInTheDocument();
      expect(screen.getByText("Australia: 48%")).toBeInTheDocument();
      expect(screen.getByText(/edge: india \(heuristic\)/i)).toBeInTheDocument();
      expect(screen.getByText(/method reliability: high/i)).toBeInTheDocument();
    });
  });
});
