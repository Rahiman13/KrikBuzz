import { AlertCircle, Inbox, Info } from "lucide-react";

const TONES = {
  error: {
    icon: AlertCircle,
    wrapper: "border-[#FF7048]/50 bg-[#FFF5F2]",
    iconWrap: "bg-[#FF7048] text-white",
    title: "text-[#202522]",
  },
  empty: {
    icon: Inbox,
    wrapper: "border-[#D5CFC0] bg-white",
    iconWrap: "bg-[#E9E4D7] text-[#245C43]",
    title: "text-[#202522]",
  },
  info: {
    icon: Info,
    wrapper: "border-[#245C43]/35 bg-[#EDF4F0]",
    iconWrap: "bg-[#245C43] text-[#C8F169]",
    title: "text-[#102B24]",
  },
};

export function StateMessage({
  tone = "empty",
  title,
  description,
  action,
  compact = false,
}) {
  const cfg = TONES[tone] || TONES.empty;
  const Icon = cfg.icon;

  return (
    <div
      className={`border text-center flex flex-col items-center justify-center ${cfg.wrapper} ${
        compact ? "p-6" : "p-10 sm:p-12"
      }`}
    >
      <div
        className={`w-10 h-10 flex items-center justify-center mb-3.5 ${cfg.iconWrap}`}
      >
        <Icon className="w-5 h-5" aria-hidden="true" />
      </div>
      {title ? (
        <h3 className={`font-display text-xl font-bold tracking-wide uppercase ${cfg.title}`}>
          {title}
        </h3>
      ) : null}
      {description ? (
        <p className="text-sm text-[#59605A] mt-1.5 max-w-md leading-relaxed">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
