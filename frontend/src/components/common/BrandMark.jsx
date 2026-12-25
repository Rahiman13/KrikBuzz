export function BrandMark({ size = "md", inverse = false }) {
  const dim = size === "sm" ? "h-7 w-7" : "h-9 w-9";
  const bg = inverse ? "bg-[#102B24] text-[#C8F169]" : "bg-[#C8F169] text-[#102B24]";

  return (
    <span
      className={`inline-flex ${dim} shrink-0 items-center justify-center ${bg} relative overflow-hidden`}
      aria-hidden="true"
    >
      {/* Minimal cricket seam + wicket stumps motif */}
      <svg viewBox="0 0 36 36" className="w-full h-full p-1.5" fill="none">
        <path
          d="M11 28V11M18 28V8M25 28V11"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="square"
        />
        <path
          d="M8.5 11.5H27.5"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="square"
        />
        <circle
          cx="26.5"
          cy="24.5"
          r="5"
          fill="#FF7048"
          stroke={inverse ? "#102B24" : "#C8F169"}
          strokeWidth="1.5"
        />
      </svg>
    </span>
  );
}
