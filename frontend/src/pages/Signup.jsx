import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, Eye, EyeOff, UserPlus } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { utf8ByteLength } from "../utils/formatters";
import { BrandMark } from "../components/common/BrandMark";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Signup() {
  const { signup } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const validate = () => {
    const errs = {};
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      errs.name = "Name is required.";
    } else if (trimmedName.length > 80) {
      errs.name = "Name must be 80 characters or fewer.";
    }

    if (!trimmedEmail || trimmedEmail.length > 254 || !EMAIL_RE.test(trimmedEmail)) {
      errs.email = "Enter a valid email address.";
    }

    if (!password) {
      errs.password = "Password is required.";
    } else if ([...password].length < 8) {
      errs.password = "Password must be at least 8 characters.";
    } else if (utf8ByteLength(password) > 72) {
      errs.password = "Password must be no more than 72 bytes.";
    }

    if (confirmPassword !== password) {
      errs.confirmPassword = "Passwords do not match.";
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
      await signup({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
      });
      navigate("/", { replace: true });
    } catch (err) {
      if (Array.isArray(err.errors) && err.errors.length > 0) {
        const mapped = {};
        for (const item of err.errors) {
          if (item.field) mapped[item.field] = item.message;
        }
        setFieldErrors(mapped);
      }
      setServerError(err.message || "Could not create account.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="grid grid-cols-1 lg:grid-cols-12 border border-[#102B24] bg-white">
        {/* Forest Poster Panel */}
        <div className="lg:col-span-5 stadium-turf text-white p-8 sm:p-10 flex flex-col justify-between gap-10 border-b lg:border-b-0 lg:border-r border-[#102B24]">
          <div className="flex items-center gap-3">
            <BrandMark />
            <span className="font-display text-xl font-extrabold uppercase tracking-wide text-white">
              KrikBuzz Live
            </span>
          </div>

          <div>
            <p className="font-display text-xs font-bold uppercase tracking-[0.2em] text-[#C8F169] mb-2">
              Fan Membership
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold uppercase tracking-tight leading-[0.94]">
              Claim Your Seat
              <br />
              <span className="text-[#C8F169]">In The Pavilion.</span>
            </h1>
            <ul className="mt-5 space-y-2 text-sm text-[#F4F1E8]/80">
              <li className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 bg-[#C8F169]" aria-hidden="true" />
                Live ball-by-ball WebSocket updates
              </li>
              <li className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 bg-[#C8F169]" aria-hidden="true" />
                Next-over run predictions &amp; leaderboards
              </li>
              <li className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 bg-[#C8F169]" aria-hidden="true" />
                Moderated fan chat &amp; Ask Match AI
              </li>
            </ul>
          </div>

          <p className="pt-5 border-t border-white/15 text-[11px] uppercase tracking-[0.14em] text-[#F4F1E8]/55">
            Free Fan Account
          </p>
        </div>

        {/* Registration Sheet */}
        <div className="lg:col-span-7 p-7 sm:p-10 lg:p-12">
          <div className="mb-6">
            <h2 className="font-display text-3xl font-extrabold uppercase tracking-tight text-[#102B24]">
              Create Account
            </h2>
            <p className="text-sm text-[#858B83] mt-1">
              All new signups join as fan members.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="signup-name"
                className="block font-display text-xs font-bold uppercase tracking-[0.14em] text-[#59605A] mb-1.5"
              >
                Full Name
              </label>
              <input
                id="signup-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Sharma"
                className={`w-full border bg-[#F4F1E8]/40 px-3.5 py-2.5 text-sm text-[#202522] placeholder:text-[#858B83] focus:bg-white focus:outline-none ${
                  fieldErrors.name
                    ? "border-[#FF7048]"
                    : "border-[#D5CFC0] focus:border-[#102B24]"
                }`}
              />
              {fieldErrors.name ? (
                <p className="text-xs font-medium text-[#C23B14] mt-1">{fieldErrors.name}</p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="signup-email"
                className="block font-display text-xs font-bold uppercase tracking-[0.14em] text-[#59605A] mb-1.5"
              >
                Email Address
              </label>
              <input
                id="signup-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className={`w-full border bg-[#F4F1E8]/40 px-3.5 py-2.5 text-sm text-[#202522] placeholder:text-[#858B83] focus:bg-white focus:outline-none ${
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
                htmlFor="signup-password"
                className="block font-display text-xs font-bold uppercase tracking-[0.14em] text-[#59605A] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="signup-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className={`w-full border bg-[#F4F1E8]/40 pl-3.5 pr-10 py-2.5 text-sm text-[#202522] placeholder:text-[#858B83] focus:bg-white focus:outline-none ${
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

            <div>
              <label
                htmlFor="signup-confirm"
                className="block font-display text-xs font-bold uppercase tracking-[0.14em] text-[#59605A] mb-1.5"
              >
                Confirm Password
              </label>
              <input
                id="signup-confirm"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                className={`w-full border bg-[#F4F1E8]/40 px-3.5 py-2.5 text-sm text-[#202522] placeholder:text-[#858B83] focus:bg-white focus:outline-none ${
                  fieldErrors.confirmPassword
                    ? "border-[#FF7048]"
                    : "border-[#D5CFC0] focus:border-[#102B24]"
                }`}
              />
              {fieldErrors.confirmPassword ? (
                <p className="text-xs font-medium text-[#C23B14] mt-1">{fieldErrors.confirmPassword}</p>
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
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              {submitting ? "Creating Account..." : "Join KrikBuzz Live"}
            </button>
          </form>

          <p className="text-sm text-[#59605A] mt-6 pt-5 border-t border-[#E9E4D7]">
            Already have an account?{" "}
            <Link
              to="/login"
              className="font-bold text-[#102B24] underline decoration-[#C8F169] decoration-2 underline-offset-4 hover:text-[#245C43]"
            >
              Log in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
