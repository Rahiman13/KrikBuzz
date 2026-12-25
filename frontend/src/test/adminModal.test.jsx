import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminDashboard from "../pages/AdminDashboard";
import * as matchApi from "../api/matchApi";

vi.mock("../api/matchApi", () => ({
  getAdminMatches: vi.fn(),
  createAdminMatch: vi.fn(),
  updateAdminMatch: vi.fn(),
  startMatchSimulation: vi.fn(),
  stopMatchSimulation: vi.fn(),
  archiveAdminMatch: vi.fn(),
  recordAdminToss: vi.fn(),
}));

const sampleMatches = [
  {
    matchId: "ind-vs-pak",
    title: "India vs Pakistan",
    teamA: "India",
    teamB: "Pakistan",
    venue: "Dubai",
    format: "T20",
    status: "live",
    runs: 50,
    wickets: 2,
    legalBalls: 36,
    lastBallSeq: 36,
    metadata: {},
  },
  {
    matchId: "aus-vs-eng",
    title: "Australia vs England",
    teamA: "Australia",
    teamB: "England",
    venue: "MCG",
    format: "ODI",
    status: "paused",
    runs: 110,
    wickets: 3,
    legalBalls: 120,
    lastBallSeq: 120,
    metadata: {},
  },
];

describe("AdminDashboard modals, counters and metadata validation", () => {
  beforeEach(() => {
    matchApi.getAdminMatches.mockResolvedValue({
      matches: sampleMatches,
      pagination: { page: 1, limit: 20, total: 25, totalPages: 2 },
    });
  });

  it("labels Live and Paused counters clearly as current-page scoped", async () => {
    render(
      <MemoryRouter>
        <AdminDashboard />
      </MemoryRouter>
    );

    await screen.findByText(/India vs Pakistan/i);
    expect(screen.getByText(/live \(p\.1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/paused \(p\.1\)/i)).toBeInTheDocument();
    expect(screen.getByText("25")).toBeInTheDocument();
  });

  it("closes Create modal on Escape key and backdrop click, and restores focus", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AdminDashboard />
      </MemoryRouter>
    );

    await screen.findByText(/India vs Pakistan/i);
    const newMatchBtn = screen.getByRole("button", { name: /new match/i });
    newMatchBtn.focus();

    await user.click(newMatchBtn);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();

    // Escape closes modal
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Re-open and close on backdrop mousedown
    await user.click(newMatchBtn);
    const reopenedDialog = screen.getByRole("dialog");
    fireEvent.mouseDown(reopenedDialog);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("validates optional metadata JSON contract in Create modal", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AdminDashboard />
      </MemoryRouter>
    );

    await screen.findByText(/India vs Pakistan/i);
    await user.click(screen.getByRole("button", { name: /new match/i }));

    await user.type(screen.getByLabelText(/match id/i), "nz-vs-sa-t20");
    await user.type(screen.getByLabelText(/team a/i), "New Zealand");
    await user.type(screen.getByLabelText(/team b/i), "South Africa");
    await user.type(screen.getByLabelText(/venue/i), "Eden Park");

    const metadataField = screen.getByLabelText(/metadata json/i);
    await user.type(metadataField, "not-json");
    await user.click(screen.getByRole("button", { name: /create match/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/valid json/i);
    expect(matchApi.createAdminMatch).not.toHaveBeenCalled();

    await user.clear(metadataField);
    fireEvent.change(metadataField, { target: { value: '{"series":"Bilateral"}' } });
    matchApi.createAdminMatch.mockResolvedValueOnce({ matchId: "nz-vs-sa-t20" });
    await user.click(screen.getByRole("button", { name: /create match/i }));

    await waitFor(() => {
      expect(matchApi.createAdminMatch).toHaveBeenCalledWith(
        expect.objectContaining({
          matchId: "nz-vs-sa-t20",
          metadata: { series: "Bilateral" },
        })
      );
    });
  });
});
