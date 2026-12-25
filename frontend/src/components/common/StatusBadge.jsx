const STATUS_CONFIG = {
  live: {
    label: "LIVE",
    dark: "bg-[#C8F169] text-[#102B24] border-[#C8F169]",
    light: "bg-[#102B24] text-[#C8F169] border-[#102B24]",
    dotDark: "bg-[#FF7048] animate-live-pulse",
    dotLight: "bg-[#C8F169] animate-live-pulse",
  },
  scheduled: {
    label: "UPCOMING",
    dark: "bg-[#245C43]/60 text-[#F4F1E8] border-[#3c7f61]",
    light: "bg-[#E9E4D7] text-[#245C43] border-[#C7C0B0]",
    dotDark: "bg-[#C8F169]",
    dotLight: "bg-[#245C43]",
  },
  completed: {
    label: "FINAL",
    dark: "bg-white/10 text-[#F4F1E8]/85 border-white/20",
    light: "bg-[#202522] text-[#F4F1E8] border-[#202522]",
    dotDark: "bg-[#858B83]",
    dotLight: "bg-[#858B83]",
  },
  paused: {
    label: "PAUSED",
    dark: "bg-[#FF7048]/20 text-[#FFB49F] border-[#FF7048]/50",
    light: "bg-[#FF7048]/12 text-[#B83B17] border-[#FF7048]/40",
    dotDark: "bg-[#FF7048]",
    dotLight: "bg-[#FF7048]",
  },
  archived: {
    label: "ARCHIVED",
    dark: "bg-white/10 text-[#CFC9B9] border-white/20",
    light: "bg-[#E9E4D7] text-[#59605A] border-[#C7C0B0]",
    dotDark: "bg-[#858B83]",
    dotLight: "bg-[#858B83]",
  },
};

export function StatusBadge({
  status = "scheduled",
  size = "sm",
  variant = "light",
  className = "",
}) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.scheduled;
  const tone = variant === "dark" ? cfg.dark : cfg.light;
  const dot = variant === "dark" ? cfg.dotDark : cfg.dotLight;
  const sizing =
    size === "xs"
      ? "px-2 py-0.5 text-[11px] tracking-[0.12em]"
      : "px-2.5 py-1 text-xs tracking-[0.14em]";

  return (
    <span
      className={`inline-flex items-center gap-1.5 border font-display font-bold uppercase leading-none ${sizing} ${tone} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}
