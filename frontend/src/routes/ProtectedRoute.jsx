import { Link, Navigate, useLocation } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export function ProtectedRoute({ children, requireAdmin = false }) {
  const { isAuthenticated, isAdmin } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (requireAdmin && !isAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center">
        <div className="w-12 h-12 bg-[#FF7048] text-white flex items-center justify-center mx-auto mb-4">
          <ShieldAlert className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-[#102B24]">
          Admin Access Only
        </h1>
        <p className="text-sm text-[#59605A] mt-2 mb-7">
          The Broadcast Control Room is restricted to authorized administrators.
        </p>
        <Link
          to="/"
          className="inline-flex items-center px-6 py-2.5 bg-[#102B24] text-[#C8F169] font-display text-sm font-bold uppercase tracking-[0.14em] hover:bg-[#245C43] transition-colors"
        >
          Return To Matches
        </Link>
      </div>
    );
  }

  return children;
}
