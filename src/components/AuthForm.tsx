"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";

export default function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isLogin = mode === "login";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      await api(`/api/auth/${mode}`, "POST", Object.fromEntries(f));
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
      setBusy(false);
    }
  }

  const input = "w-full rounded-lg border border-line px-3.5 py-2.5 text-sm";
  const field = (label: string, el: React.ReactNode) => (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {el}
    </label>
  );
  return (
    <main className="mx-auto mt-16 w-full max-w-md px-4 pb-16">
      <h1 className="text-center text-3xl">{isLogin ? "Welcome back" : "Start your AI company"}</h1>
      <p className="mt-2 text-center text-sm text-zinc-500">{isLogin ? "Log in to see what your team has been doing." : "Create an account, pick a team and give it work."}</p>
      <section className="mt-8 rounded-lg border border-line">
        <form onSubmit={submit} className="space-y-4">
          {!isLogin && field("Your name", <input name="name" autoComplete="name" required className={input} />)}
          {field("Email", <input name="email" type="email" autoComplete="email" required className={input} />)}
          {field("Password", <input name="password" type="password" autoComplete={isLogin ? "current-password" : "new-password"} required minLength={isLogin ? 1 : 8} className={input} />)}
          {!isLogin && <p className="-mt-2 text-xs text-zinc-500">At least 8 characters.</p>}
          {error && <p className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
          <button disabled={busy} className="w-full rounded-md bg-zinc-900 px-3 py-2.5 text-sm font-medium text-white disabled:opacity-50">
            {busy ? "Please wait…" : isLogin ? "Log in" : "Create account"}
          </button>
        </form>
      </section>
      <p className="mt-5 text-center text-sm text-zinc-500">
        {isLogin ? "New here? " : "Already have an account? "}
        <Link href={isLogin ? "/register" : "/login"} className="font-medium text-accent hover:underline">
          {isLogin ? "Create an account" : "Log in"}
        </Link>
      </p>
    </main>
  );
}
