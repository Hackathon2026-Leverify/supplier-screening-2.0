"use client";
import Link from "next/link";
import { useState } from "react";
import { Radar } from "lucide-react";
import { changePassword, login, setupAdmin, signUp } from "@/app/actions";
import { useRun } from "./client";
import { btn, Field } from "./ui";
export function AuthForm({ mode, needsToken, forced }: { mode: "login" | "signup" | "setup" | "password"; needsToken?: boolean; forced?: boolean }) {
  const { run, pending } = useRun(), [err, setErr] = useState(""), [sent, setSent] = useState(false);
  const [title, sub, label] = { login: ["Sign in", "Welcome back.", "Sign in"], signup: ["Request an account", "An admin reviews every request before it opens.", "Send request"], setup: ["Create the admin account", "This first account can add everyone else.", "Create account"], password: ["Change your password", forced ? "Your password is temporary. Choose your own to continue." : "You will stay signed in here and be signed out everywhere else.", "Change password"] }[mode];
  return <main className="grid min-h-screen place-items-center px-4 py-10"><div className="w-full max-w-sm">
    <p className="mb-8 flex items-center gap-2.5 font-semibold"><Radar className="size-6 text-accent-soft" aria-hidden />Supplier Intelligence Hub</p>
    {sent ? <div role="status"><h1 className="text-2xl font-semibold tracking-tight">Request sent</h1><p className="mt-2 text-muted">An admin will review it. Once it is approved, sign in with the email and password you just chose. If you already have an account, sign in as usual.</p><Link href="/login" className={btn("primary", "mt-6 w-full py-2.5")}>Back to sign in</Link></div> : <>
    <h1 className="text-2xl font-semibold tracking-tight">{title}</h1><p className="mt-1 text-muted">{sub}</p>
    <form className="mt-6 space-y-4" onSubmit={(e) => {
      e.preventDefault(); setErr(""); const f = Object.fromEntries(new FormData(e.currentTarget)) as any;
      if (mode !== "login" && (f.password ?? f.next) !== f.repeat) { setErr("The two passwords do not match."); return; }
      run(() => (mode === "login" ? login(f) : mode === "signup" ? signUp(f) : mode === "setup" ? setupAdmin(f) : changePassword(f)), { done: () => (mode === "signup" ? setSent(true) : window.location.assign("/")), error: (r) => { setErr(r.error); return true; } });
    }}>
      {(mode === "setup" || mode === "signup") && <Field label="Your name"><input name="name" required maxLength={120} autoComplete="name" className="field" /></Field>}
      {mode !== "password" && <Field label="Email"><input name="email" type="email" required autoComplete="username" className="field" /></Field>}
      {mode === "signup" && <Field label="Contact number" hint="Include the country code."><input name="phone" type="tel" required minLength={7} maxLength={30} autoComplete="tel" placeholder="+1 201 555 0148" className="field" /></Field>}
      {mode === "password" && <Field label="Current password"><input name="current" type="password" required autoComplete="current-password" className="field" /></Field>}
      <Field label={mode === "password" ? "New password" : "Password"} hint={mode !== "login" ? "At least 10 characters." : undefined}><input name={mode === "password" ? "next" : "password"} type="password" required minLength={mode === "login" ? 1 : 10} autoComplete={mode === "login" ? "current-password" : "new-password"} className="field" /></Field>
      {mode !== "login" && <Field label="Repeat password"><input name="repeat" type="password" required autoComplete="new-password" className="field" /></Field>}
      {needsToken && <Field label="Setup token" hint="The SETUP_TOKEN value from your hosting settings."><input name="token" type="password" required className="field" /></Field>}
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}
      <button disabled={pending} className={btn("primary", "w-full py-2.5")}>{pending ? "One moment…" : label}</button>
    </form>
    {(mode === "login" || mode === "signup") && <p className="mt-6 text-sm text-muted">{mode === "login" ? "No account yet? " : "Already have an account? "}<Link className="lnk" href={mode === "login" ? "/signup" : "/login"}>{mode === "login" ? "Sign up" : "Sign in"}</Link></p>}</>}</div></main>;
}
