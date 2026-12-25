import { Link } from "react-router-dom";
import { BrandMark } from "../common/BrandMark";

export function Footer() {
  return (
    <footer className="bg-[#102B24] border-t border-[#245C43]/60 text-[#F4F1E8]/70 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <BrandMark size="sm" />
          <div>
            <p className="font-display text-lg font-extrabold uppercase tracking-wide text-white leading-none">
              KrikBuzz Live
            </p>
            <p className="text-xs text-[#F4F1E8]/55 mt-1">
              Real-time cricket broadcasting, AI commentary &amp; fan predictions.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-6 text-xs uppercase tracking-[0.12em]">
          <Link to="/" className="hover:text-[#C8F169] transition-colors">
            Matches
          </Link>
          <span className="text-[#F4F1E8]/40">© {new Date().getFullYear()} KrikBuzz</span>
        </div>
      </div>
    </footer>
  );
}
