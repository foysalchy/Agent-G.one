"use client";

import { COUNTRIES, type Target } from "@/lib/targets";

/** One or more countries, each with cities if only some are wanted. */
export default function TargetPicker({ value, onChange, disabled }: { value: Target[]; onChange: (v: Target[]) => void; disabled?: boolean }) {
  return (
    <div className="space-y-2">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">Find clients in</span>
        <select
          aria-label="Add a country"
          disabled={disabled}
          value=""
          onChange={(e) => e.target.value && onChange([...value, { country: e.target.value, cities: "" }])}
          className="rounded-lg border border-line bg-transparent px-2 py-1.5 text-sm"
        >
          <option value="">+ Add a country…</option>
          {COUNTRIES.filter((c) => !value.some((t) => t.country === c)).sort().map((c) => (
            <option key={c} value={c} className="text-zinc-900">{c}</option>
          ))}
        </select>
      </label>
      {!value.length && <p className="text-xs text-amber-600">No country chosen yet. Add at least one.</p>}
      {value.map((t) => (
        <div key={t.country} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="w-40 shrink-0">{t.country}</span>
          <input
            aria-label={`Cities in ${t.country}`}
            disabled={disabled}
            maxLength={300}
            value={t.cities}
            placeholder="All cities (or e.g. Toronto, Calgary)"
            onChange={(e) => onChange(value.map((x) => (x.country === t.country ? { ...x, cities: e.target.value } : x)))}
            className="min-w-0 flex-1 basis-48 rounded-lg border border-line px-3 py-1.5 text-sm"
          />
          {!disabled && (
            <button type="button" onClick={() => onChange(value.filter((x) => x.country !== t.country))} aria-label={`Remove ${t.country}`} className="rounded-md border border-line px-2 py-1 text-xs">Remove</button>
          )}
        </div>
      ))}
    </div>
  );
}
