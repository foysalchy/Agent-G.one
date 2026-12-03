import { db } from "./db";

const NAMES = [
  "Alex", "Priya", "Sam", "Mei", "Omar", "Nadia", "Liam", "Zara", "Ravi", "Elena", "Tariq", "Sofia", "Jin", "Amara", "Noah",
  "Layla", "Kabir", "Maya", "Ethan", "Aisha", "Leo", "Hana", "Marco", "Ines", "Arjun", "Chloe", "Yusuf", "Lena", "Dev", "Nora",
  "Felix", "Anika", "Hugo", "Rina", "Theo", "Samira", "Jonas", "Tara", "Idris", "Mila", "Rafi", "Clara", "Kian", "Sana", "Ben",
  "Lucia", "Faisal", "Ivy", "Rohan", "Ella",
];

/** Picks a first name not yet used in the project (falls back to "Name 2" when the pool runs out). */
export function pickPersona(taken: Set<string>) {
  const free = NAMES.filter((n) => !taken.has(n.toLowerCase()));
  if (free.length) return free[Math.floor(Math.random() * free.length)];
  for (let i = 2; ; i++) {
    const n = `${NAMES[taken.size % NAMES.length]} ${i}`;
    if (!taken.has(n.toLowerCase())) return n;
  }
}

/** Gives every agent without a personal name one (used to backfill agents created before personas existed). */
export async function ensurePersonas(projectId: string) {
  const agents = await db.agent.findMany({ where: { projectId }, select: { id: true, persona: true }, orderBy: { createdAt: "asc" } });
  const taken = new Set(agents.filter((a) => a.persona).map((a) => a.persona.toLowerCase()));
  for (const a of agents.filter((x) => !x.persona)) {
    const p = pickPersona(taken);
    taken.add(p.toLowerCase());
    await db.agent.update({ where: { id: a.id }, data: { persona: p } });
  }
}
