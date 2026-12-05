/** Where the Chairman wants new clients from. Used in the browser too: keep free of server code. */
export type Target = { country: string; cities: string };

// name, internet ending, phone code, other ways an address names it
const LIST: [string, string, string, string[]?][] = [
  ["Canada", "ca", "1"],
  ["United States", "us", "1", ["USA", "U.S.A.", "United States of America"]],
  ["United Kingdom", "uk", "44", ["UK", "England", "Scotland", "Wales", "Great Britain", "Northern Ireland"]],
  ["Australia", "au", "61"],
  ["New Zealand", "nz", "64"],
  ["Ireland", "ie", "353"],
  ["Germany", "de", "49", ["Deutschland"]],
  ["Austria", "at", "43", ["Österreich"]],
  ["Switzerland", "ch", "41", ["Schweiz", "Suisse", "Svizzera"]],
  ["France", "fr", "33"],
  ["Netherlands", "nl", "31", ["Nederland"]],
  ["Belgium", "be", "32"],
  ["Italy", "it", "39", ["Italia"]],
  ["Spain", "es", "34", ["España"]],
  ["Portugal", "pt", "351"],
  ["Sweden", "se", "46", ["Sverige"]],
  ["Norway", "no", "47", ["Norge"]],
  ["Denmark", "dk", "45", ["Danmark"]],
  ["Finland", "fi", "358"],
  ["Poland", "pl", "48", ["Polska"]],
  ["Turkey", "tr", "90", ["Türkiye"]],
  ["United Arab Emirates", "ae", "971", ["UAE", "Dubai", "Abu Dhabi"]],
  ["Saudi Arabia", "sa", "966"],
  ["Qatar", "qa", "974"],
  ["Kuwait", "kw", "965"],
  ["Singapore", "sg", "65"],
  ["Malaysia", "my", "60"],
  ["Japan", "jp", "81"],
  ["South Korea", "kr", "82"],
  ["India", "in", "91"],
  ["Pakistan", "pk", "92"],
  ["Sri Lanka", "lk", "94"],
  ["Nepal", "np", "977"],
  ["Bangladesh", "bd", "880", ["Dhaka", "Chattogram", "Chittagong", "Sylhet"]],
  ["South Africa", "za", "27"],
  ["Nigeria", "ng", "234"],
  ["Kenya", "ke", "254"],
  ["Brazil", "br", "55", ["Brasil"]],
  ["Mexico", "mx", "52", ["México"]],
];

export const COUNTRIES = LIST.map(([name]) => name);

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (w: string) => new RegExp(`(?<![\\p{L}])${esc(w)}(?![\\p{L}])`, "giu");

/** The country with this name or one of its other names. "" = not known. */
export function countryNamed(text: string) {
  const t = text.trim().toLowerCase();
  return LIST.find(([name, , , other]) => [name, ...(other ?? [])].some((n) => n.toLowerCase() === t))?.[0] ?? "";
}

type Place = { address?: string; website?: string; email?: string; phone?: string };

/** Which country a business is in, from what was saved about it. "" = cannot tell. */
export function countryOf(lead: Place) {
  // an address ends with its country, so the last name in it wins
  let found = "";
  let at = -1;
  for (const [name, , , other] of LIST)
    for (const n of [name, ...(other ?? [])])
      for (const m of (lead.address ?? "").matchAll(word(n)))
        if (m.index > at) [found, at] = [name, m.index];
  if (found) return found;
  const hosts = [lead.website?.replace(/^https?:\/\//i, "").split(/[/?#:]/)[0], lead.email?.split("@")[1]];
  for (const h of hosts) {
    const end = h?.toLowerCase().split(".").pop();
    const hit = LIST.find(([, tld]) => tld === end);
    if (hit) return hit[0];
  }
  const phone = (lead.phone ?? "").replace(/[^\d+]/g, "").replace(/^00/, "+");
  // +1 is shared, so it tells nothing
  if (phone.startsWith("+")) return LIST.filter(([, , code]) => code !== "1" && phone.startsWith("+" + code)).sort((a, b) => b[2].length - a[2].length)[0]?.[0] ?? "";
  return "";
}

const cityList = (t: Target) => t.cities.split(",").map((c) => c.trim()).filter(Boolean);

export const targetText = (targets: Target[]) => targets.map((t) => (cityList(t).length ? `${t.country} (only these cities: ${cityList(t).join(", ")})` : t.country)).join("; ");

export const targetPrompt = (targets: Target[] = []) =>
  targets.length
    ? `\nWHERE TO FIND NEW CLIENTS (set by the Chairman; overrides any other place named anywhere): ${targetText(targets)}. Search for businesses only there and put the country and city in every search. The company's own office address is NOT a place to look for clients. Say the country and city when you delegate lead work.\n`
    : "";

/** Why this business is not one to approach. "" = fine. `said` is what the finder states about a new lead. */
export function outsideTarget(targets: Target[] | undefined, lead: Place, said?: { country?: string; city?: string }) {
  if (!targets?.length) return "";
  const allowed = targetText(targets);
  const seen = countryOf(lead);
  const claimed = said ? countryNamed(said.country ?? "") : "";
  if (said && !claimed) return `give the business's country (one of: ${allowed})`;
  const country = seen || claimed;
  if (!country) return "";
  const target = targets.find((t) => t.country === country);
  if (!target || (claimed && !targets.some((t) => t.country === claimed))) return `it is in ${target ? claimed : country}, and new clients are wanted only in ${allowed}`;
  const cities = cityList(target);
  const where = `${lead.address ?? ""} ${said?.city ?? ""}`.trim();
  // an old lead without an address cannot be judged by city
  if (cities.length && (where || said) && !cities.some((c) => word(c).test(where))) return `it is not in a wanted city of ${country} (${cities.join(", ")})`;
  return "";
}
