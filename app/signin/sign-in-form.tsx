"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ErrorNote, PrimaryButton } from "@/components/ui";
import { readRememberedEmail, rememberEmail } from "@/lib/remembered-email";
import { WebOnly } from "./web-only";
import { nativeSignInAvailable, signInNatively, type NativeProvider } from "@/lib/native-sign-in";

const noSubscribe = () => () => {};

export function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") ?? "/";
  // null until they type, so the saved email shows without a flash of mismatch.
  const [typed, setEmail] = useState<string | null>(null);
  const savedEmail = useSyncExternalStore(noSubscribe, readRememberedEmail, () => "");
  const email = typed ?? savedEmail;
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  // The iPhone app signs in with the phone's own Apple/Google sheets; browsers use the Google redirect below.
  const inApp = useSyncExternalStore(noSubscribe, nativeSignInAvailable, () => false);
  const [error, setError] = useState(params.get("error") === "link" ? "That sign-in link has expired. Try again." : "");

  useEffect(() => {
    // The home-screen app can reopen on this page after you've signed in.
    // Re-checking sends you straight into the app if you're still signed in.
    const recheck = () => { if (document.visibilityState === "visible") router.refresh(); };
    document.addEventListener("visibilitychange", recheck);
    return () => document.removeEventListener("visibilitychange", recheck);
  }, [router]);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await supabaseBrowser().auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${location.origin}/auth/confirm?next=${encodeURIComponent(next)}` },
    });
    // The review account can always go on to the code step, even if Supabase won't send another email yet.
    const isReview = error
      ? await fetch("/auth/review", { method: "POST", body: JSON.stringify({ email }) }).then((r) => r.json(), () => ({})).then((d) => !!d.review, () => false)
      : false;
    setBusy(false);
    if (error && !isReview) return setError(error.message);
    rememberEmail(email);
    setStep("code");
  }

  async function signInWithGoogle() {
    setBusy(true);
    setError("");
    // Sends them to Google, then back to /auth/confirm, which swaps the code for a session.
    const { error } = await supabaseBrowser().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${location.origin}/auth/confirm?next=${encodeURIComponent(next)}` },
    });
    if (error) {
      setBusy(false);
      setError(error.message);
    }
  }

  async function signInInApp(provider: NativeProvider) {
    setBusy(true);
    setError("");
    try {
      if (!(await signInNatively(provider))) return setBusy(false);
    } catch (e) {
      setBusy(false);
      return setError(e instanceof Error && e.message ? e.message : "Couldn't sign in. Try again.");
    }
    router.replace(next.startsWith("/") && !next.startsWith("//") ? next : "/");
    router.refresh();
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await supabaseBrowser().auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    // The App Store review account signs in with a fixed code instead (see app/auth/review).
    const reviewOk = error
      ? await fetch("/auth/review", { method: "POST", body: JSON.stringify({ email, code }) }).then((r) => r.ok, () => false)
      : false;
    setBusy(false);
    if (error && !reviewOk) return setError("That code didn't work. Check the latest email and try again.");
    router.replace(next.startsWith("/") ? next : "/");
    router.refresh();
  }

  if (step === "code") {
    return (
      <form onSubmit={verify} className="flex flex-col gap-2.5">
        <div className="text-[16.2px] leading-normal text-muted">
          We sent a code to <span className="text-text">{email}</span>. Enter it here, or tap the link in the email.
          It can take a minute — check spam too.
        </div>
        <input className="field text-center font-display !text-[28px] tracking-[.3em]" inputMode="numeric" autoComplete="one-time-code"
          maxLength={10} placeholder="······" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus />
        <ErrorNote>{error}</ErrorNote>
        <PrimaryButton type="submit" disabled={busy || code.length < 6}>{busy ? "checking…" : "sign in"}</PrimaryButton>
        <button type="button" className="text-[15px] font-semibold text-pink" onClick={() => { setStep("email"); setCode(""); }}>
          Use a different email
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={sendCode} className="flex flex-col gap-2.5">
      <input className="field" type="email" autoComplete="email" placeholder="you@example.com" required
        value={email} onChange={(e) => setEmail(e.target.value)} />
      <ErrorNote>{error}</ErrorNote>
      <PrimaryButton type="submit" disabled={busy || !email.includes("@")}>{busy ? "sending…" : "continue with email"}</PrimaryButton>
      {/* Google refuses to sign people in from inside an app's embedded browser, so this is web-only. */}
      <WebOnly>
        <div className="flex items-center gap-3 text-[13.8px] text-faint">
          <span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" />
        </div>
        <button type="button" onClick={signInWithGoogle} disabled={busy}
          className="flex h-[50px] w-full items-center justify-center gap-2.5 rounded-[14px] bg-white text-[16.8px] font-semibold text-[#1f1f1f] transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-45">
          <GoogleG />
          Continue with Google
        </button>
      </WebOnly>
      {inApp && (
        <>
          <div className="flex items-center gap-3 text-[13.8px] text-faint">
            <span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" />
          </div>
          <button type="button" onClick={() => signInInApp("apple")} disabled={busy}
            className="flex h-[50px] w-full items-center justify-center gap-2.5 rounded-[14px] bg-white text-[16.8px] font-semibold text-black transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-45">
            <AppleLogo />
            Continue with Apple
          </button>
          <button type="button" onClick={() => signInInApp("google")} disabled={busy}
            className="flex h-[50px] w-full items-center justify-center gap-2.5 rounded-[14px] bg-white text-[16.8px] font-semibold text-[#1f1f1f] transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-45">
            <GoogleG />
            Continue with Google
          </button>
        </>
      )}
      <p className="text-center text-[13.8px] leading-normal text-faint">
        By continuing you agree to our <a href="/terms" className="text-pink underline">Terms</a> and
        {" "}<a href="/privacy" className="text-pink underline">how we handle your data</a>.
      </p>
    </form>
  );
}

function AppleLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M16.37 12.6c-.02-2.2 1.8-3.26 1.88-3.31-1.02-1.5-2.62-1.7-3.19-1.73-1.35-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.1 8.79.73 1.06 1.6 2.25 2.74 2.2 1.1-.04 1.52-.71 2.85-.71 1.33 0 1.7.71 2.87.69 1.19-.02 1.94-1.08 2.66-2.15.84-1.23 1.19-2.42 1.2-2.48-.03-.01-2.3-.88-2.28-3.54zM14.2 6.1c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.54 1.31-.56.65-1.05 1.69-.92 2.68.97.07 1.96-.49 2.56-1.23z" />
    </svg>
  );
}

function GoogleG() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
      <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}
