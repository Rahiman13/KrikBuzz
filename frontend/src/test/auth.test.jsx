import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import Login from "../pages/Login";
import Signup from "../pages/Signup";
import { AuthProvider } from "../context/AuthContext";
import * as authApi from "../api/authApi";

vi.mock("../api/authApi", () => ({
  loginUser: vi.fn(),
  signupUser: vi.fn(),
}));

const renderWithAuth = (ui, { initialEntries = ["/"] } = {}) =>
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<div>Home Destination</div>} />
          <Route path="/login" element={ui} />
          <Route path="/signup" element={ui} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );

describe("Authentication form validation", () => {
  it("validates email and password on Login before calling API", async () => {
    const user = userEvent.setup();
    renderWithAuth(<Login />, { initialEntries: ["/login"] });

    await user.click(screen.getByRole("button", { name: /enter match centre/i }));

    expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(screen.getByText(/password is required/i)).toBeInTheDocument();
    expect(authApi.loginUser).not.toHaveBeenCalled();
  });

  it("maps backend field errors on Login failure", async () => {
    const user = userEvent.setup();
    const err = new Error("Request validation failed");
    err.errors = [{ field: "email", message: "Email format rejected by server" }];
    authApi.loginUser.mockRejectedValueOnce(err);

    renderWithAuth(<Login />, { initialEntries: ["/login"] });
    await user.type(screen.getByLabelText(/email address/i), "fan@krikbuzz.test");
    await user.type(screen.getByLabelText(/^password$/i), "secret123");
    await user.click(screen.getByRole("button", { name: /enter match centre/i }));

    await waitFor(() => {
      expect(screen.getByText(/email format rejected by server/i)).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(/request validation failed/i);
    });
  });

  it("validates Signup fields, blocks mismatched passwords, and never shows a role selector", async () => {
    const user = userEvent.setup();
    renderWithAuth(<Signup />, { initialEntries: ["/signup"] });

    expect(screen.queryByLabelText(/role/i)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/full name/i), "Virat Fan");
    await user.type(screen.getByLabelText(/email address/i), "fan@krikbuzz.test");
    await user.type(screen.getByLabelText(/^password$/i), "short");
    await user.type(screen.getByLabelText(/confirm password/i), "different");
    await user.click(screen.getByRole("button", { name: /join krikbuzz live/i }));

    expect(screen.getByText(/at least 8 characters/i)).toBeInTheDocument();
    expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
    expect(authApi.signupUser).not.toHaveBeenCalled();
  });

  it("submits valid Signup without a role property", async () => {
    const user = userEvent.setup();
    const validJwt = `e30.${btoa(JSON.stringify({ sub: "u1", exp: Math.floor(Date.now() / 1000) + 3600 }))}.sig`;
    authApi.signupUser.mockResolvedValueOnce({
      token: validJwt,
      user: { id: "u1", name: "Alex", email: "alex@test.com", role: "fan" },
    });

    renderWithAuth(<Signup />, { initialEntries: ["/signup"] });
    await user.type(screen.getByLabelText(/full name/i), "Alex");
    await user.type(screen.getByLabelText(/email address/i), "alex@test.com");
    await user.type(screen.getByLabelText(/^password$/i), "strongpass123");
    await user.type(screen.getByLabelText(/confirm password/i), "strongpass123");
    await user.click(screen.getByRole("button", { name: /join krikbuzz live/i }));

    await waitFor(() => {
      expect(authApi.signupUser).toHaveBeenCalledWith({
        name: "Alex",
        email: "alex@test.com",
        password: "strongpass123",
      });
      expect(screen.getByText("Home Destination")).toBeInTheDocument();
    });
  });
});
