// Providers do not expose your prepaid balance through their APIs, so cost is an ESTIMATE from token counts.
// Claude prices come from .env (PRICE_IN_PER_MTOK / PRICE_OUT_PER_MTOK, default 3/15). The other prices below are approximate
// public list prices (USD per million tokens) and can change: check your provider's pricing page for exact numbers.
export const PRICE_IN = Number(process.env.PRICE_IN_PER_MTOK ?? 3);
export const PRICE_OUT = Number(process.env.PRICE_OUT_PER_MTOK ?? 15);

const TABLE: [RegExp, number, number][] = [
  [/^anthropic:claude-haiku-5-5/, 0.1, 0.5],
  [/^anthropic:claude-sonnet-5-5/, 2, 10],
  [/^anthropic:claude-opus-5-5/, 4, 20],
  [/^anthropic:claude-fable-5-2/, 8, 40],
  [/^openai:gpt-4\.1-mini/, 0.4, 1.6],
  [/^openai:gpt-4\.1-nano/, 0.1, 0.4],
  [/^openai:gpt-4\.1/, 2, 8],
  [/^openai:gpt-4o-mini/, 0.15, 0.6],
  [/^openai:gpt-4o/, 2.5, 10],
  [/^openai:/, 2, 8],
  [/^deepseek:/, 0.27, 1.1],
  [/^gemini:gemini-3\.5-flash-lite/, 0.3, 2.5],
  [/^gemini:gemini-3\.1-flash-lite/, 0.25, 1.5],
  [/^gemini:gemini-3\.[68]-flash/, 1.5, 7.5], // price from 2027 (half until then)
  [/^gemini:gemini-3\.1-pro/, 2, 12],
  [/^gemini:gemini-2\.5-flash-lite/, 0.1, 0.4],
  [/^gemini:gemini-2\.5-flash/, 0.3, 2.5],
  [/^gemini:gemini-2\.5-pro/, 1.25, 10],
  [/^gemini:gemini-2\.0-flash/, 0.1, 0.4],
  [/^gemini:/, 0.5, 3],
];

export function priceOf(model: string): [number, number] {
  const m = model.includes(":") ? model : `anthropic:${model}`;
  for (const [re, i, o] of TABLE) if (re.test(m)) return [i, o];
  return [PRICE_IN, PRICE_OUT];
}

export const costUsd = (tokensIn: number, tokensOut: number) => (tokensIn * PRICE_IN + tokensOut * PRICE_OUT) / 1_000_000;

/** Cost of one call with a specific model ("provider:model"). */
export function callCost(model: string, tokensIn: number, tokensOut: number) {
  const [i, o] = priceOf(model);
  return (tokensIn * i + tokensOut * o) / 1_000_000;
}

// Approximate price per generated image (USD)
export const IMAGE_COST: Record<string, number> = { openai: 0.04, gemini: 0.067 };
