// When the app is served under a sub-path (for example http://server/agent), Next adds it to pages and
// links by itself, but not to addresses written by hand: those go through withBase.

export const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const withBase = (url: string) => (BASE && url.startsWith("/") && !url.startsWith(`${BASE}/`) ? BASE + url : url);
