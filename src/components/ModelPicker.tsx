"use client";

import { useState } from "react";

export type Provider = "anthropic" | "openai" | "deepseek" | "gemini";
export type AiInfo = {
  providers: Record<Provider, { configured: boolean; hint: string; fromEnv: boolean }>;
  defaultModel: string;
  image: { provider: "openai" | "gemini"; model?: string } | null;
  suggested: Record<Provider, string[]>;
  names: Record<Provider, string>;
  help: Record<Provider, string>;
  use?: Record<string, number>;
};

export const PROVIDER_LIST: Provider[] = ["anthropic", "openai", "deepseek", "gemini"];
export const SHORT: Record<Provider, string> = { anthropic: "Claude", openai: "OpenAI", deepseek: "DeepSeek", gemini: "Gemini" };

/** Cheap models for research/SEO/content-style roles, the default model for leaders and engineers. */
export function suggestFor(role: string, ai: AiInfo): string {
  const light = /research|seo|content|writer|copy|social|email|marketer|analyst|assistant|inbox|files|auditor|proposal/i.test(role);
  if (!light) return ai.defaultModel;
  if (ai.providers.gemini.configured) return "gemini:gemini-3.5-flash-lite";
  if (ai.providers.deepseek.configured) return "deepseek:deepseek-chat";
  if (ai.providers.openai.configured) return "openai:gpt-4.1-mini";
  return ai.defaultModel;
}

export function split(value: string): { provider: Provider; model: string } {
  const i = value.indexOf(":");
  if (i > 0 && (PROVIDER_LIST as string[]).includes(value.slice(0, i))) return { provider: value.slice(0, i) as Provider, model: value.slice(i + 1) };
  return { provider: "anthropic", model: value };
}

// plain names for the dropdown; an id that is not listed is shown as it is
const MODEL_LABEL: Record<string, string> = {
  "claude-haiku-5-5": "Haiku 5.5 (cheapest, fast)",
  "claude-sonnet-5-5": "Sonnet 5.5 (balanced)",
  "claude-opus-5-5": "Opus 5.5 (strong)",
  "claude-fable-5-2": "Fable 5.2 (strongest, costly)",
  "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite (cheapest)",
  "gemini-3.1-flash-lite": "Gemini 3.1 Flash-Lite (cheap)",
  "gemini-3.8-flash": "Gemini 3.8 Flash (stronger)",
  "gemini-3.1-pro-preview": "Gemini 3.1 Pro preview (strongest)",
  "gpt-4.1": "GPT-4.1 (balanced)",
  "gpt-4.1-mini": "GPT-4.1 mini (cheap)",
  "gpt-4o": "GPT-4o",
  "gpt-4o-mini": "GPT-4o mini (cheap)",
  "deepseek-chat": "DeepSeek Chat (cheap)",
};
const OTHER = "__other";

/** Choose which AI (provider + model) an agent uses. Providers without a key are marked. */
export default function ModelPicker({ value, onChange, ai, disabled, compact }: { value: string; onChange: (v: string) => void; ai: AiInfo; disabled?: boolean; compact?: boolean }) {
  const { provider, model } = split(value);
  const cls = `rounded-md border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900 ${compact ? "text-xs" : "text-sm py-2"}`;
  const known = ai.suggested[provider];
  // typing an id by hand is only for models that are not in the list yet
  const [typing, setTyping] = useState(false);
  return (
    <span className="flex flex-wrap items-center gap-1">
      <select
        value={provider}
        disabled={disabled}
        onChange={(e) => {
          setTyping(false);
          const p = e.target.value as Provider;
          onChange(`${p}:${ai.suggested[p][0]}`);
        }}
        className={cls}
        aria-label="AI provider"
      >
        {PROVIDER_LIST.map((p) => (
          <option key={p} value={p}>{SHORT[p]}{ai.providers[p].configured ? "" : " (no key)"}</option>
        ))}
      </select>
      {typing ? (
        <input
          autoFocus
          defaultValue={model}
          disabled={disabled}
          onBlur={(e) => {
            const v = e.target.value.trim();
            setTyping(false);
            if (v && v !== model) onChange(`${provider}:${v}`);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            }
          }}
          className={cls + (compact ? " w-40" : " w-56")}
          aria-label="Model id"
          placeholder="type the model id"
        />
      ) : (
        <select value={model} disabled={disabled} onChange={(e) => (e.target.value === OTHER ? setTyping(true) : onChange(`${provider}:${e.target.value}`))} className={cls + (compact ? " max-w-44" : " max-w-72")} aria-label="Model">
          {!known.includes(model) && <option value={model}>{MODEL_LABEL[model] ?? model}</option>}
          {known.map((m) => <option key={m} value={m}>{MODEL_LABEL[m] ?? m}</option>)}
          <option value={OTHER}>Other model…</option>
        </select>
      )}
      {!ai.providers[provider].configured && <span className="text-[11px] text-amber-700">no {SHORT[provider]} key yet</span>}
    </span>
  );
}
