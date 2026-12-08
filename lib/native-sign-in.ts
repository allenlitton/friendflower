"use client";

import { Capacitor } from "@capacitor/core";
import { SocialLogin } from "@capgo/capacitor-social-login";
import { supabaseBrowser } from "@/lib/supabase/client";

export type NativeProvider = "google" | "apple";

// Google Cloud -> Google Auth Platform -> Clients (project "Friend Flower"). Client IDs aren't secret.
// The reversed iOS one is also registered as a URL scheme in ios/App/App/Info.plist.
const GOOGLE_IOS_CLIENT_ID = "692494865633-rk87gtcm4qmjsvuc9fhb34kt1hbrv7sp.apps.googleusercontent.com";
const GOOGLE_WEB_CLIENT_ID = "692494865633-7g2f99djvluitl5kd80iq692el9atk70.apps.googleusercontent.com";

/**
 * True inside an iPhone app build that includes the native sign-in plugin.
 * Older builds of the app don't have it, so they keep email-only sign-in.
 */
export function nativeSignInAvailable() {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("SocialLogin");
}

let initialized: Promise<void> | null = null;
function initialize() {
  initialized ??= SocialLogin.initialize({
    apple: {},
    google: { iOSClientId: GOOGLE_IOS_CLIENT_ID, iOSServerClientId: GOOGLE_WEB_CLIENT_ID, mode: "online" },
  }).catch((e) => {
    initialized = null;
    throw e;
  });
  return initialized;
}

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Sign in with Google or Apple using the phone's own sign-in sheet. Resolves false if they closed it. */
export async function signInNatively(provider: NativeProvider): Promise<boolean> {
  await initialize();

  // Apple and Google put a fingerprint of this nonce in the token; Supabase checks it
  // against the original, so a stolen token can't be replayed.
  const rawNonce = crypto.randomUUID();
  const nonce = await sha256Hex(rawNonce);

  let idToken: string | null = null;
  let name: string | null = null;
  try {
    if (provider === "google") {
      const { result } = await SocialLogin.login({ provider: "google", options: { scopes: ["email", "profile"], nonce } });
      if (result.responseType !== "online") throw new Error("Google didn't send a sign-in token.");
      idToken = result.idToken;
    } else {
      const { result } = await SocialLogin.login({ provider: "apple", options: { scopes: ["email", "name"], nonce } });
      idToken = result.idToken;
      // Apple only shares their name the very first time they sign in.
      const { givenName, familyName } = result.profile;
      name = [givenName, familyName].filter(Boolean).join(" ") || null;
    }
  } catch (e) {
    if (isCancel(e)) return false;
    throw e;
  }
  if (!idToken) throw new Error("No sign-in token came back. Try again.");

  const supabase = supabaseBrowser();
  const { error } = await supabase.auth.signInWithIdToken({ provider, token: idToken, nonce: rawNonce });
  if (error) throw error;
  if (name) await supabase.auth.updateUser({ data: { full_name: name } }).catch(() => {});
  return true;
}

function isCancel(e: unknown) {
  const text = `${(e as { code?: unknown })?.code ?? ""} ${(e as { message?: unknown })?.message ?? ""}`.toLowerCase();
  return /cancel|1001|-5\b|dismiss/.test(text);
}
