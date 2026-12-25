import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <div className="max-w-xl mx-auto px-4 py-20 text-center">
      <p className="font-display text-8xl font-extrabold text-[#102B24] leading-none tabular-nums">
        4<span className="text-[#FF7048]">0</span>4
      </p>
      <h1 className="font-display text-3xl font-extrabold uppercase tracking-tight text-[#102B24] mt-3">
        Clean Bowled · Page Missing
      </h1>
      <p className="text-sm text-[#59605A] mt-2 mb-7">
        The link you followed doesn&apos;t lead to an active pitch or match centre.
      </p>
      <Link
        to="/"
        className="inline-flex items-center gap-2 px-6 py-3 bg-[#102B24] text-[#C8F169] font-display text-sm font-extrabold uppercase tracking-[0.14em] hover:bg-[#245C43] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        Back To Match Centre
      </Link>
    </div>
  );
}
