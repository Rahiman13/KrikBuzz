import { Loader2 } from "lucide-react";

export function Spinner({ size = "md", label = "Loading...", variant = "light", className = "" }) {
  const sizeClass =
    size === "sm" ? "w-4 h-4" : size === "lg" ? "w-7 h-7" : "w-5 h-5";
  const textColor = variant === "dark" ? "text-[#C8F169]" : "text-[#245C43]";
  const labelColor = variant === "dark" ? "text-[#F4F1E8]/80" : "text-[#858B83]";

  return (
    <div
      className={`inline-flex items-center gap-2.5 ${className}`}
      role="status"
      aria-live="polite"
    >
      <Loader2 className={`${sizeClass} animate-spin ${textColor}`} />
      {label ? (
        <span className={`text-sm font-medium ${labelColor}`}>{label}</span>
      ) : null}
    </div>
  );
}

export function MatchCardSkeleton() {
  return (
    <div className="border border-[#D5CFC0] bg-white p-5 animate-pulse">
      <div className="flex items-center justify-between mb-5">
        <div className="h-5 w-16 bg-[#E9E4D7]" />
        <div className="h-4 w-10 bg-[#E9E4D7]" />
      </div>
      <div className="space-y-3.5 mb-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 bg-[#E9E4D7]" />
            <div className="h-4 w-28 bg-[#E9E4D7]" />
          </div>
          <div className="h-6 w-14 bg-[#E9E4D7]" />
        </div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 bg-[#E9E4D7]" />
            <div className="h-4 w-24 bg-[#E9E4D7]" />
          </div>
          <div className="h-4 w-12 bg-[#E9E4D7]" />
        </div>
      </div>
      <div className="pt-3 border-t border-[#E9E4D7] flex justify-between">
        <div className="h-3.5 w-36 bg-[#E9E4D7]" />
        <div className="h-3.5 w-14 bg-[#E9E4D7]" />
      </div>
    </div>
  );
}
