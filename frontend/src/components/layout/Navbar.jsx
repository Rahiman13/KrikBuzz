import { useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { LogOut, Menu, Shield, User, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { BrandMark } from "../common/BrandMark";

const navLinkClass = ({ isActive }) =>
  `px-3.5 py-2 text-xs font-semibold uppercase tracking-[0.12em] border-b-2 transition-colors ${
    isActive
      ? "border-[#C8F169] text-[#C8F169]"
      : "border-transparent text-[#F4F1E8]/75 hover:text-white hover:border-white/30"
  }`;

export function Navbar() {
  const { isAuthenticated, isAdmin, user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    setMobileOpen(false);
    navigate("/");
  };

  return (
    <header className="sticky top-0 z-40 bg-[#102B24] border-b border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-4">
          {/* Masthead Brand */}
          <Link
            to="/"
            className="flex items-center gap-3 group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8F169]"
            onClick={() => setMobileOpen(false)}
          >
            <BrandMark />
            <div className="flex items-baseline gap-2 leading-none">
              <span className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight uppercase text-white">
                KrikBuzz
              </span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#C8F169] text-[#102B24] font-display text-[11px] font-extrabold uppercase tracking-[0.14em]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#FF7048] animate-live-pulse" aria-hidden="true" />
                Live
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-2 h-full" aria-label="Main navigation">
            <NavLink to="/" end className={navLinkClass}>
              Match Centre
            </NavLink>
            {isAdmin ? (
              <NavLink to="/admin" className={navLinkClass}>
                <span className="inline-flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                  Admin
                </span>
              </NavLink>
            ) : null}
          </nav>

          {/* Desktop Auth Controls */}
          <div className="hidden md:flex items-center gap-3">
            {isAuthenticated ? (
              <>
                <NavLink
                  to="/profile"
                  className={({ isActive }) =>
                    `inline-flex items-center gap-2 px-3 py-1.5 border text-xs font-semibold transition-colors ${
                      isActive
                        ? "border-[#C8F169] bg-[#C8F169]/12 text-[#C8F169]"
                        : "border-white/20 bg-white/5 text-[#F4F1E8] hover:border-[#C8F169]/60"
                    }`
                  }
                >
                  <User className="w-3.5 h-3.5 text-[#C8F169]" aria-hidden="true" />
                  <span className="max-w-[130px] truncate">{user?.name}</span>
                  <span className="text-[10px] font-display font-bold uppercase tracking-[0.14em] px-1.5 py-0.5 bg-[#245C43] text-[#C8F169]">
                    {user?.role}
                  </span>
                </NavLink>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-[#F4F1E8]/65 hover:text-[#FF7048] transition-colors cursor-pointer"
                  aria-label="Log out"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  Exit
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-[#F4F1E8]/85 hover:text-white transition-colors"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  className="px-4 py-2 text-xs font-bold uppercase tracking-[0.12em] bg-[#C8F169] text-[#102B24] hover:bg-white transition-colors"
                >
                  Join Free
                </Link>
              </>
            )}
          </div>

          {/* Mobile Drawer Trigger */}
          <button
            type="button"
            className="md:hidden p-2 text-[#F4F1E8] hover:text-[#C8F169] transition-colors cursor-pointer"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label="Toggle navigation menu"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen ? (
        <div className="md:hidden border-t border-white/10 bg-[#0B1F1A]">
          <nav className="px-4 py-4 space-y-2" aria-label="Mobile navigation">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                `block px-3 py-2.5 text-xs font-bold uppercase tracking-[0.14em] border-l-2 ${
                  isActive
                    ? "border-[#C8F169] bg-white/5 text-[#C8F169]"
                    : "border-transparent text-[#F4F1E8]/80"
                }`
              }
              onClick={() => setMobileOpen(false)}
            >
              Match Centre
            </NavLink>
            {isAdmin ? (
              <NavLink
                to="/admin"
                className={({ isActive }) =>
                  `flex items-center gap-2 px-3 py-2.5 text-xs font-bold uppercase tracking-[0.14em] border-l-2 ${
                    isActive
                      ? "border-[#C8F169] bg-white/5 text-[#C8F169]"
                      : "border-transparent text-[#F4F1E8]/80"
                  }`
                }
                onClick={() => setMobileOpen(false)}
              >
                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                Admin Dashboard
              </NavLink>
            ) : null}

            <div className="pt-3 mt-3 border-t border-white/10 space-y-2">
              {isAuthenticated ? (
                <>
                  <NavLink
                    to="/profile"
                    className="flex items-center justify-between px-3 py-2.5 bg-white/5 border border-white/10 text-xs font-semibold text-white"
                    onClick={() => setMobileOpen(false)}
                  >
                    <span className="inline-flex items-center gap-2">
                      <User className="w-4 h-4 text-[#C8F169]" />
                      {user?.name}
                    </span>
                    <span className="font-display uppercase tracking-[0.14em] px-1.5 py-0.5 bg-[#245C43] text-[#C8F169]">
                      {user?.role}
                    </span>
                  </NavLink>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-bold uppercase tracking-[0.14em] text-[#FF7048] hover:bg-white/5 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Log out
                  </button>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    to="/login"
                    onClick={() => setMobileOpen(false)}
                    className="text-center px-3 py-2.5 border border-white/25 text-xs font-bold uppercase tracking-[0.12em] text-white"
                  >
                    Log in
                  </Link>
                  <Link
                    to="/signup"
                    onClick={() => setMobileOpen(false)}
                    className="text-center px-3 py-2.5 bg-[#C8F169] text-xs font-bold uppercase tracking-[0.12em] text-[#102B24]"
                  >
                    Join Free
                  </Link>
                </div>
              )}
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
