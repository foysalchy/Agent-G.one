const PATHS = {
  upload: "M12 15.5V4.5M7.5 9 12 4.5 16.5 9M4.5 15v4.5h15V15",
  home: "M3 11.5 12 4l9 7.5M5.5 10v9.5h4.5v-5.5h4v5.5h4.5V10",
  chat: "M4 5.5h16v10H9l-5 4v-14Z",
  meeting: "M3.5 7h11v10h-11zM14.500 10.500l6-3v9l-6-3",
  team: "M9 11a3.2 3.200 0 1 0 0-6.400 3.200 3.200 0 0 0 0 6.400ZM3 19.5c.6-3.4 3-5 6-5s5.400 1.600 6 5M16 11.200a2.700 2.700 0 1 0-.8-5.300M17 14.700c2.200.4 3.600 2 4 4.800",
  sparkle: "M12 3.500l2 6 6 2.500-6 2.500-2 6-2-6-6-2.500 6-2.500 2-6Z",
  code: "M8.500 7 3.500 12l5 5M15.500 7l5 5-5 5",
  folder: "M3.500 6.500h6l2 2.500h9v9.500h-17z",
  mail: "M3.500 6h17v12h-17zM4 7l8 6 8-6",
  target: "M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17ZM12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7Z",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5ZM9 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z",
  plus: "M12 5v14M5 12h14",
  arrow: "M5 12h14M13 6l6 6-6 6",
  trash: "M5 7h14M10 4h4M7 7l1 13h8l1-13M10 11v5M14 11v5",
  logout: "M14 4.500H5.500v15H14M10 12h10M17 8.500l3.500 3.500-3.500 3.500",
  check: "M5 12.500l4.500 4.500L19 7.500",
} as const;

export type IconName = keyof typeof PATHS;

export default function Icon({ name, className = "h-4 w-4" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}
