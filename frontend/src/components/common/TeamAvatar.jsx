import { getTeamInitials } from "../../utils/formatters";

const LIGHT_CRESTS = [
  "bg-[#102B24] text-[#C8F169] border-[#102B24]",
  "bg-[#245C43] text-[#F4F1E8] border-[#245C43]",
  "bg-[#202522] text-[#FFFFFF] border-[#202522]",
  "bg-[#FF7048] text-[#FFFFFF] border-[#E05832]",
  "bg-[#1C4736] text-[#C8F169] border-[#1C4736]",
  "bg-[#3B423D] text-[#F4F1E8] border-[#3B423D]",
];

const DARK_CRESTS = [
  "bg-[#C8F169] text-[#102B24] border-[#C8F169]",
  "bg-[#245C43] text-[#F4F1E8] border-[#3d8062]",
  "bg-[#FFFFFF] text-[#102B24] border-[#FFFFFF]",
  "bg-[#FF7048] text-[#FFFFFF] border-[#FF7048]",
  "bg-[#183E32] text-[#C8F169] border-[#2e6c53]",
];

const hashName = (name = "") => {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % 997;
  }
  return Math.abs(hash);
};

export function TeamAvatar({ name, size = "md", variant = "light" }) {
  const initials = getTeamInitials(name);
  const palette = variant === "dark" ? DARK_CRESTS : LIGHT_CRESTS;
  const colorClasses = palette[hashName(name) % palette.length];
  const sizes = {
    sm: "w-8 h-8 text-xs",
    md: "w-10 h-10 text-sm",
    lg: "w-12 h-12 sm:w-14 sm:h-14 text-base sm:text-lg",
  };

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center border font-display font-extrabold tracking-wide uppercase leading-none ${
        sizes[size] || sizes.md
      } ${colorClasses}`}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
