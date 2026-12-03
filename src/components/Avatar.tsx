const COLORS = ["#d97757", "#6a9bcc", "#788c5d", "#b07ab8", "#c9a227", "#4f9d9d", "#c2607a", "#7c7fd1"];

export function colorFor(key: string) {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

/** Round initials badge so every agent looks like a colleague. */
export default function Avatar({ name, size = 28, working = false }: { name: string; size?: number; working?: boolean }) {
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <span
        className="inline-flex h-full w-full items-center justify-center rounded-full font-medium text-white"
        style={{ background: colorFor(name), fontSize: size * 0.4 }}
        aria-hidden
      >
        {name.slice(0, 1).toUpperCase()}
      </span>
      {working && <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 animate-pulse rounded-full border-2 border-white bg-emerald-500 dark:border-zinc-900" />}
    </span>
  );
}
