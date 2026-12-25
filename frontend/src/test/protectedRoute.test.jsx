import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import { ProtectedRoute } from "../routes/ProtectedRoute";

const makeJwt = (expOffsetSec = 3600) => {
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = btoa(
    JSON.stringify({ sub: "u1", exp: Math.floor(Date.now() / 1000) + expOffsetSec })
  );
  return `${header}.${payload}.sig`;
};

const renderProtected = ({ requireAdmin = false, path = "/secret" } = {}) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<div>Login Page</div>} />
          <Route
            path={path}
            element={
              <ProtectedRoute requireAdmin={requireAdmin}>
                <div>Protected Content</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );

describe("ProtectedRoute authorization", () => {
  it("redirects unauthenticated users to /login", () => {
    renderProtected({ path: "/profile" });
    expect(screen.getByText("Login Page")).toBeInTheDocument();
    expect(screen.queryByText("Protected Content")).not.toBeInTheDocument();
  });

  it("redirects users with an expired JWT to /login and clears storage", () => {
    localStorage.setItem("krikbuzz_auth_token", makeJwt(-60));
    localStorage.setItem(
      "krikbuzz_auth_user",
      JSON.stringify({ id: "u1", name: "Old", email: "old@test.com", role: "fan" })
    );

    renderProtected({ path: "/profile" });
    expect(screen.getByText("Login Page")).toBeInTheDocument();
    expect(localStorage.getItem("krikbuzz_auth_token")).toBeNull();
  });

  it("blocks fan users from admin-only routes", () => {
    localStorage.setItem("krikbuzz_auth_token", makeJwt(3600));
    localStorage.setItem(
      "krikbuzz_auth_user",
      JSON.stringify({ id: "u1", name: "Fan", email: "fan@test.com", role: "fan" })
    );

    renderProtected({ requireAdmin: true, path: "/admin" });
    expect(screen.getByText(/admin access only/i)).toBeInTheDocument();
    expect(screen.queryByText("Protected Content")).not.toBeInTheDocument();
  });

  it("allows admin users into admin-only routes", () => {
    localStorage.setItem("krikbuzz_auth_token", makeJwt(3600));
    localStorage.setItem(
      "krikbuzz_auth_user",
      JSON.stringify({ id: "a1", name: "Admin", email: "admin@test.com", role: "admin" })
    );

    renderProtected({ requireAdmin: true, path: "/admin" });
    expect(screen.getByText("Protected Content")).toBeInTheDocument();
  });
});
