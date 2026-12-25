import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AlertCircle, Eye, EyeOff, LogIn } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { BrandMark } from "../components/common/BrandMark";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from?.pathname || "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const validate = () => {
    const errs = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_RE.test(trimmedEmail)) {
      errs.email = "Enter a valid email address.";
    }
    if (!password) {
      errs.password = "Password is required.";
    }
    return errs;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError(null);
    const errs = validate();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const user = await login({ email: email.trim().toLowerCase(), password });
      if (redirectTo === "/admin" && user.role !== "admin") {
        navigate("/", { replace: true });
      } else {
        navigate(redirectTo, { replace: true });
      }
    } catch (err) {
      if (Array.isArray(err.errors) && err.errors.length > 0) {
        const mapped = {};
        for (const item of err.errors) {
          if (item.field) mapped[item.field] = item.message;
        }
        setFieldErrors(mapped);
      }
      setServerError(err.message || "Invalid email or password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 border border-[#102B24] bg-white">
        {/* Editorial Forest Poster Panel */}
        <div className="lg:col-span-5 stadium-turf text-white p-8 sm:p-10 flex flex-col justify-between gap-10 border-b lg:border-b-0 lg:border-r border-[#102B24]">
          <div className="flex items-center gap-3">
            <BrandMark />
            <span className="font-display text-xl font-extrabold uppercase tracking-wide text-white">
              KrikBuzz Live
            </span>
          </div>

          <div>
            <p className="font-display text-xs font-bold uppercase tracking-[0.2em] text-[#C8F169] mb-2">
              Member Entry
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold uppercase tracking-tight leading-[0.94]">
              Back In The
              <br />
              <span className="text-[#C8F169]">Commentary Box.</span>
            </h1>
            <p className="text-sm text-[#F4F1E8]/70 mt-4 leading-relaxed">
              Sign in for real-time WebSocket ball streams, next-over fan predictions, pavilion chat, and Ask Match AI.
            </p>
          </div>

          <div className="pt-5 border-t border-white/15 flex items-center justify-between text-[11px] uppercase tracking-[0.14em] text-[#F4F1E8]/55">
            <span>Live Broadcast</span>
            <span>AI Powered</span>
          </div>
        </div>

        {/* Form Sheet */}
        <div className="lg:col-span-7 p-7 sm:p-10 lg:p-12 flex flex-col justify-center">
          <div className="mb-7">
            <h2 className="font-display text-3xl font-extrabold uppercase tracking-tight text-[#102B24]">
              Log In
            </h2>
            <p className="text-sm text-[#858B83] mt-1">
              Use your registered KrikBuzz email and password.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <label
                htmlFor="login-email"
                className="block font-display text-xs font-bold uppercase tracking-[0.14em] text-[#59605A] mb-1.5"
              >
                Email Address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className={`w-full border bg-[#F4F1E8]/40 px-3.5 py-2.5 text-sm text-[#202522] placeholder:text-[#858B83] focus:bg-white focus:outline-none transition-colors ${
                  fieldErrors.email
                    ? "border-[#FF7048]"
                    : "border-[#D5CFC0] focus:border-[#102B24]"
                }`}
              />
              {fieldErrors.email ? (
                <p className="text-xs font-medium text-[#C23B14] mt-1">{fieldErrors.email}</p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block font-display text-xs font-bold uppercase tracking-[0.14em] text-[#59605A] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className={`w-full border bg-[#F4F1E8]/40 pl-3.5 pr-10 py-2.5 text-sm text-[#202522] placeholder:text-[#858B83] focus:bg-white focus:outline-none transition-colors ${
                    fieldErrors.password
                      ? "border-[#FF7048]"
                      : "border-[#D5CFC0] focus:border-[#102B24]"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#858B83] hover:text-[#102B24] cursor-pointer"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {fieldErrors.password ? (
                <p className="text-xs font-medium text-[#C23B14] mt-1">{fieldErrors.password}</p>
              ) : null}
            </div>

            {serverError ? (
              <div
                role="alert"
                className="border-l-4 border-[#FF7048] bg-[#FFF5F2] px-4 py-3 text-xs font-medium text-[#9B2C10] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#FF7048]" />
                <span>{serverError}</span>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 bg-[#102B24] text-[#C8F169] py-3 font-display text-sm font-extrabold uppercase tracking-[0.16em] hover:bg-[#245C43] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              {submitting ? "Signing In..." : "Enter Match Centre"}
            </button>
          </form>

          <p className="text-sm text-[#59605A] mt-7 pt-5 border-t border-[#E9E4D7]">
            New to KrikBuzz Live?{" "}
            <Link
              to="/signup"
              className="font-bold text-[#102B24] underline decoration-[#C8F169] decoration-2 underline-offset-4 hover:text-[#245C43]"
            >
              Create a fan account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
