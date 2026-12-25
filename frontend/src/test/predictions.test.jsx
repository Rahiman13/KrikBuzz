import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PredictionsTab } from "../components/match/PredictionsTab";
import { AuthProvider } from "../context/AuthContext";
import * as predictionApi from "../api/predictionApi";

vi.mock("../api/predictionApi", () => ({
  getMyPredictions: vi.fn(),
  submitPrediction: vi.fn(),
}));

const seedFan = () => {
  const jwt = `e30.${btoa(JSON.stringify({ sub: "u1", exp: Math.floor(Date.now() / 1000) + 3600 }))}.sig`;
  localStorage.setItem("krikbuzz_auth_token", jwt);
  localStorage.setItem(
    "krikbuzz_auth_user",
    JSON.stringify({ id: "u1", name: "Fan", email: "fan@test.com", role: "fan" })
  );
};

const makeMatch = (legalBalls = 6, status = "live") => ({
  matchId: "ind-aus",
  status,
  currentInnings: 1,
  legalBalls,
});

describe("PredictionsTab selection, auto-advance & validation", () => {
  beforeEach(() => {
    seedFan();
    predictionApi.getMyPredictions.mockReset();
    predictionApi.getMyPredictions.mockResolvedValue([]);
    predictionApi.submitPrediction.mockReset();
  });

  it("auto-advances selected over when the current over locks, but preserves a manual future over", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <MemoryRouter>
        <AuthProvider>
          <PredictionsTab match={makeMatch(6)} balls={[]} />
        </AuthProvider>
      </MemoryRouter>
    );

    const overInput = screen.getByLabelText(/over \(1-indexed\)/i);
    expect(overInput).toHaveValue(2);

    // Next over starts (legalBalls = 7 -> next open is over 3)
    rerender(
      <MemoryRouter>
        <AuthProvider>
          <PredictionsTab match={makeMatch(7)} balls={[]} />
        </AuthProvider>
      </MemoryRouter>
    );
    expect(overInput).toHaveValue(3);

    // Manually choose future over 5
    await user.clear(overInput);
    await user.type(overInput, "5");
    expect(overInput).toHaveValue(5);

    // Over 3 completes and over 4 starts (next open is 4) — manual future over 5 must stay!
    rerender(
      <MemoryRouter>
        <AuthProvider>
          <PredictionsTab match={makeMatch(13)} balls={[]} />
        </AuthProvider>
      </MemoryRouter>
    );
    expect(overInput).toHaveValue(5);

    // Match advances past over 5 (over 6 is now next open) — auto-advances to 6
    rerender(
      <MemoryRouter>
        <AuthProvider>
          <PredictionsTab match={makeMatch(25)} balls={[]} />
        </AuthProvider>
      </MemoryRouter>
    );
    expect(overInput).toHaveValue(6);
  });

  it("submits prediction and prevents duplicate submission for the same over", async () => {
    const user = userEvent.setup();
    predictionApi.submitPrediction.mockResolvedValueOnce({
      id: "p1",
      matchId: "ind-aus",
      innings: 1,
      over: 2,
      bucket: "11+",
      status: "pending",
      createdAt: new Date().toISOString(),
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <PredictionsTab match={makeMatch(6)} balls={[]} />
        </AuthProvider>
      </MemoryRouter>
    );

    await user.click(screen.getByRole("button", { name: /11\+/i }));
    await user.click(screen.getByRole("button", { name: /lock in pick/i }));

    await waitFor(() => {
      expect(predictionApi.submitPrediction).toHaveBeenCalledWith("ind-aus", {
        innings: 1,
        over: 2,
        bucket: "11+",
      });
      expect(screen.getByRole("button", { name: /already picked over 2/i })).toBeDisabled();
    });
  });

  it("disables submission when match is not live", async () => {
    render(
      <MemoryRouter>
        <AuthProvider>
          <PredictionsTab match={makeMatch(0, "scheduled")} balls={[]} />
        </AuthProvider>
      </MemoryRouter>
    );

    expect(screen.getByRole("button", { name: /lock in pick/i })).toBeDisabled();
    expect(screen.getByText(/locked \(scheduled\)/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(predictionApi.getMyPredictions).toHaveBeenCalledWith("ind-aus");
    });
  });

  it("loads server-side predictions and displays settled status with awarded points", async () => {
    predictionApi.getMyPredictions.mockResolvedValueOnce([
      {
        id: "p6",
        matchId: "ind-aus",
        innings: 1,
        over: 6,
        bucket: "0-5",
        points: 0,
        status: "pending",
        createdAt: new Date().toISOString(),
      },
      {
        id: "p3",
        matchId: "ind-aus",
        innings: 1,
        over: 3,
        bucket: "6-10",
        points: 10,
        status: "scored",
        createdAt: new Date().toISOString(),
      },
      {
        id: "p2",
        matchId: "ind-aus",
        innings: 1,
        over: 2,
        bucket: "0-5",
        points: 3,
        status: "scored",
        createdAt: new Date().toISOString(),
      },
      {
        id: "p1",
        matchId: "ind-aus",
        innings: 1,
        over: 1,
        bucket: "11+",
        points: 0,
        status: "scored",
        createdAt: new Date().toISOString(),
      },
    ]);

    render(
      <MemoryRouter>
        <AuthProvider>
          <PredictionsTab match={makeMatch(33, "paused")} balls={[]} />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Inn 1 · Over 3")).toBeInTheDocument();
      expect(screen.getByText("+10 pts")).toBeInTheDocument();
      expect(screen.getByText("+3 pts")).toBeInTheDocument();
      expect(screen.getByText("0 pts")).toBeInTheDocument();
      expect(screen.getByText(/awaiting over completion/i)).toBeInTheDocument();
    });
    expect(screen.getAllByText(/^scored$/i)).toHaveLength(3);
    expect(screen.getAllByText(/^pending$/i)).toHaveLength(1);
    expect(screen.getByText(/over 6 in progress \(5\.3 ov\)/i)).toBeInTheDocument();
  });

  it("refreshes predictions when refreshVersion changes", async () => {
    predictionApi.getMyPredictions
      .mockResolvedValueOnce([
        {
          id: "p6",
          matchId: "ind-aus",
          innings: 1,
          over: 6,
          bucket: "0-5",
          points: 0,
          status: "pending",
          createdAt: new Date().toISOString(),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "p6",
          matchId: "ind-aus",
          innings: 1,
          over: 6,
          bucket: "0-5",
          points: 10,
          status: "scored",
          createdAt: new Date().toISOString(),
        },
      ]);

    const { rerender } = render(
      <MemoryRouter>
        <AuthProvider>
          <PredictionsTab match={makeMatch(33, "live")} balls={[]} refreshVersion={0} />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/^pending$/i)).toBeInTheDocument();
    });

    rerender(
      <MemoryRouter>
        <AuthProvider>
          <PredictionsTab match={makeMatch(36, "live")} balls={[]} refreshVersion={1} />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/^scored$/i)).toBeInTheDocument();
      expect(screen.getByText("+10 pts")).toBeInTheDocument();
    });
  });
});
