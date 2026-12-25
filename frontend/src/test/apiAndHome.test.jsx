import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeApiError } from "../api/apiClient";
import { AuthProvider } from "../context/AuthContext";
import Home from "../pages/Home";
import * as matchApi from "../api/matchApi";

vi.mock("../api/matchApi", () => ({
  getMatches: vi.fn(),
}));

describe("API error handling & Home auto-refresh", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("normalizes backend validation and network errors", () => {
    const httpErr = normalizeApiError({
      response: {
        status: 400,
        data: {
          message: "Request validation failed",
          errors: [{ field: "email", message: "Invalid email" }],
        },
      },
    });
    expect(httpErr.status).toBe(400);
    expect(httpErr.message).toBe("Request validation failed");
    expect(httpErr.errors).toEqual([{ field: "email", message: "Invalid email" }]);

    const netErr = normalizeApiError({ code: "ERR_NETWORK", message: "Network Error" });
    expect(netErr.message).toMatch(/cannot reach the krikbuzz server/i);
  });

  it("auto-refreshes Home silently and cleans up timer on unmount", async () => {
    vi.useFakeTimers();
    matchApi.getMatches
      .mockResolvedValueOnce([
        {
          matchId: "live-1",
          title: "India vs England",
          teamA: "India",
          teamB: "England",
          venue: "Lord's",
          format: "T20",
          status: "live",
          currentInnings: 1,
          runs: 40,
          wickets: 1,
          legalBalls: 24,
        },
      ])
      .mockResolvedValueOnce([
        {
          matchId: "live-1",
          title: "India vs England",
          teamA: "India",
          teamB: "England",
          venue: "Lord's",
          format: "T20",
          status: "live",
          currentInnings: 1,
          runs: 46,
          wickets: 1,
          legalBalls: 25,
        },
      ]);

    const { unmount } = render(
      <MemoryRouter>
        <AuthProvider>
          <Home />
        </AuthProvider>
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(matchApi.getMatches).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText((_, node) => node?.tagName === "SPAN" && node.textContent === "40/1")
    ).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(5000);
      await Promise.resolve();
    });
    expect(matchApi.getMatches).toHaveBeenCalledTimes(2);
    expect(
      screen.getByText((_, node) => node?.tagName === "SPAN" && node.textContent === "46/1")
    ).toBeInTheDocument();

    unmount();
    await act(async () => {
      vi.advanceTimersByTime(15000);
      await Promise.resolve();
    });
    expect(matchApi.getMatches).toHaveBeenCalledTimes(2);
  });
});
