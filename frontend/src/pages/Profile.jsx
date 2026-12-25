import { Link, useNavigate } from "react-router-dom";
import { ArrowUpRight, LogOut, Mail, Shield, User } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function Profile() {
  const { user, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/");
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-6">
      <div className="border-b-2 border-[#102B24] pb-3 flex items-end justify-between">
        <div>
          <p className="font-display text-xs font-bold uppercase tracking-[0.2em] text-[#245C43]">
            Member Credential
          </p>
          <h1 className="font-display text-4xl font-extrabold uppercase tracking-tight text-[#102B24]">
            Your Profile
          </h1>
        </div>
        <span className="font-display text-xs font-bold uppercase tracking-[0.14em] px-2.5 py-1 bg-[#102B24] text-[#C8F169]">
          {user?.role} Pass
        </span>
      </div>

      {/* Credential Card */}
      <div className="bg-white border border-[#102B24]">
        <div className="stadium-turf text-white p-6 sm:p-8 flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <span className="flex h-16 w-16 items-center justify-center bg-[#C8F169] text-[#102B24] font-display text-2xl font-extrabold uppercase">
              {(user?.name || "U").slice(0, 2)}
            </span>
            <div>
              <h2 className="font-display text-3xl font-extrabold uppercase tracking-tight text-white leading-none">
                {user?.name}
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 mt-2 px-2.5 py-0.5 font-display text-[11px] font-bold uppercase tracking-[0.14em] ${
                  isAdmin
                    ? "bg-[#FF7048] text-white"
                    : "bg-[#C8F169] text-[#102B24]"
                }`}
              >
                <Shield className="w-3 h-3" aria-hidden="true" />
                {user?.role}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-2 px-4 py-2.5 border border-[#FF7048] text-[#FFB49F] hover:bg-[#FF7048] hover:text-white font-display text-xs font-bold uppercase tracking-[0.14em] transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            Log Out
          </button>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#E9E4D7] border-b border-[#E9E4D7]">
          <div className="p-5">
            <dt className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#858B83] flex items-center gap-1.5 mb-1">
              <User className="w-3.5 h-3.5 text-[#245C43]" aria-hidden="true" />
              Display Name
            </dt>
            <dd className="text-base font-bold text-[#102B24]">{user?.name || "Unavailable"}</dd>
          </div>
          <div className="p-5">
            <dt className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#858B83] flex items-center gap-1.5 mb-1">
              <Mail className="w-3.5 h-3.5 text-[#245C43]" aria-hidden="true" />
              Email Address
            </dt>
            <dd className="text-base font-bold text-[#102B24] break-all">
              {user?.email || "Unavailable"}
            </dd>
          </div>
        </dl>

        <dl className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#E9E4D7]">
          <div className="p-5">
            <dt className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#858B83] flex items-center gap-1.5 mb-1">
              <Shield className="w-3.5 h-3.5 text-[#245C43]" aria-hidden="true" />
              Account Role
            </dt>
            <dd className="text-sm font-bold uppercase tracking-wider text-[#102B24]">
              {user?.role || "fan"}
            </dd>
          </div>
          <div className="p-5">
            <dt className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#858B83] mb-1">
              Member ID
            </dt>
            <dd className="font-mono text-xs text-[#59605A] break-all">
              {user?.id || "Unavailable"}
            </dd>
          </div>
        </dl>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#102B24] text-[#C8F169] font-display text-sm font-bold uppercase tracking-[0.14em] hover:bg-[#245C43] transition-colors"
        >
          Browse Matches
          <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
        </Link>
        {isAdmin ? (
          <Link
            to="/admin"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 border border-[#102B24] bg-white text-[#102B24] font-display text-sm font-bold uppercase tracking-[0.14em] hover:bg-[#E9E4D7] transition-colors"
          >
            Open Admin Control Room
          </Link>
        ) : null}
      </div>
    </div>
  );
}
