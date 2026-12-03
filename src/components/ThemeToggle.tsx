"use client";

/** Dark is the default; the choice is remembered in this browser only. */
export default function ThemeToggle() {
  function flip() {
    const el = document.documentElement;
    const next = el.dataset.theme === "light" ? "dark" : "light";
    el.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {}
  }
  return (
    <button type="button" onClick={flip} aria-label="Switch between dark and light" title="Dark / light" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line text-zinc-400 hover:text-foreground">
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" stroke="none" />
      </svg>
    </button>
  );
}
