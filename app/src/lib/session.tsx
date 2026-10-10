// The app's session: signed in (a Jellyfin token), signed out, or on the way.
//
// Start-up, before any screen is shown:
//   1. the servers' addresses (lib/servers.ts), when the app was not built with them;
//   2. with an identity provider (bricks/types.ts, SignInSource), on the return of its sign-in: finish it (that page
//      reloaded, with nothing new from the provider, goes on to step 3);
//   3. else a stored session is checked with GET /Users/Me: valid, the app opens;
//   4. else a silent sign-in at the provider, if allowed: the page leaves and comes back to step 2;
//   5. else the sign-in screen: the provider's button, or the member's Jellyfin account (ui/signIn/).
// A token Jellyfin refuses later (401) ends the session and starts again at step 4.
// A profile switch (a child's profile, and back: lib/kids.ts) replaces the session, then the app
// starts again from it, nothing of the other profile kept on screen.
// A provider's sign-in refused for too many sessions keeps its ID token here, in memory only, with the member's devices:
// the sign-in screen offers to close one of them, then the same token signs in (21/10/2026).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { router } from 'expo-router';
import { brickSignIn } from '@/bricks/installed';
import { SignInFailure, type OpenDevice } from './auth/errors';
import type { FlowResult } from './auth/flow';
import { clearSession, readSession, sessionFromAuthResult, userOf, writeSession, type StoredSession } from './auth/session';
import { DEFAULT_RETURN, safeReturnPath } from './auth/returnPath';
import { sessionStore } from './auth/store';
import { isNative } from './platform';
import { servers } from './servers';
import { takeTestSession } from './testSession';
import { deviceInfo } from './device';
import { resetHomeLayout } from './homeLayout';
import { resetKeptFilters } from './search/keptFilters';
import { api, jellyfin, JellyfinError } from './jellyfin';
import type { AuthenticationResult } from './jellyfin/types';
import { buildAuthorizationHeader } from './jellyfin/header';

export type SessionStatus =
  /** Finding out (stored session, return of a sign-in). */
  | 'booting'
  /** The page is leaving for the identity provider. */
  | 'redirecting'
  | 'signedOut'
  | 'signedIn';

interface SessionState {
  status: SessionStatus;
  session: StoredSession | null;
  /** Why the last sign-in failed (a code of lib/auth/errors.ts), shown on the sign-in screen. */
  error: string | null;
  /** Where to go once signed in. */
  returnTo: string;
  /** Whether the app opened just after a sign-out everywhere (the sign-in screen says so). */
  signedOutEverywhere: boolean;
  /** "Se connecter": the identity provider's page (or straight back, if a session exists there); with a brick's sign-in only. */
  signIn(): void;
  /** Signed in with a Jellyfin account (ui/signIn/): the session it opened; false when incomplete. */
  signInWith(auth: AuthenticationResult): boolean;
  /** Signs out of the app only: the provider's session, if any, stays ("Se connecter" is then instant). */
  signOut(): Promise<void>;
  /** Signs out of the app and of the identity provider (every site that signs in with it). */
  signOutEverywhere(): Promise<void>;
  /** Replaces the session by another profile's (the gateway's answer), then opens the home again; false when incomplete. */
  switchSession(auth: AuthenticationResult): boolean;
  /** A sign-in refused for too many sessions: the member's devices, the least recently used first (else empty). */
  openDevices: OpenDevice[];
  /**
   * Closes the member's session on one of those devices, then signs in again; resolves with a failure's code (the
   * device left as it was), or null once signed in.
   */
  closeDevice(deviceId: string): Promise<string | null>;
}

const Ctx = createContext<SessionState | null>(null);
const NO_DEVICES: OpenDevice[] = [];

// The native app has no address bar: back to the home.
const currentPath = () => (isNative ? DEFAULT_RETURN : safeReturnPath(`${window.location.pathname}${window.location.search}`));

/** Whether Jellyfin refused the token itself (not a server or network failure). */
const isRefusal = (e: unknown) => e instanceof JellyfinError && [400, 401, 403].includes(e.status);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>('booting');
  const [session, setSession] = useState<StoredSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [returnTo, setReturnTo] = useState(DEFAULT_RETURN);
  const [signedOutEverywhere, setSignedOutEverywhere] = useState(false);
  // The refused sign-in's token (never stored) and the devices it may close.
  const [blocked, setBlocked] = useState<{ idToken: string; returnTo: string; devices: OpenDevice[] } | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;

  const adopt = useCallback((s: StoredSession | null) => {
    sessionStore.set(s);
    setSession(s);
    if (s) writeSession(s); else clearSession();
  }, []);

  const signedOut = useCallback((code: string | null, to: string) => {
    adopt(null);
    setError(code);
    setReturnTo(to);
    setStatus('signedOut');
  }, [adopt]);

  /** A silent sign-in if one may be tried now, else the sign-in screen (with `code`, if any). */
  const silentOrSignedOut = useCallback(async (to: string, code: string | null) => {
    const flow = brickSignIn()?.flow;
    if (flow?.canTrySilent()) {
      setStatus('redirecting');
      try {
        await flow.start(to, { silent: true });
        return;
      } catch {
        // No crypto, no storage…: the button remains.
      }
    }
    signedOut(code, to);
  }, [signedOut]);

  /** The end of a provider's sign-in: its ID token traded for a Jellyfin session. */
  const finish = useCallback(async (result: FlowResult) => {
    const source = brickSignIn();
    if (!source) return;
    if (result.kind !== 'idToken') {
      signedOut(result.kind === 'error' ? result.code : null, result.returnTo);
      return;
    }
    setBlocked(null);
    try {
      const auth = await source.open(result.idToken, buildAuthorizationHeader(deviceInfo()));
      const s = sessionFromAuthResult(auth, result.idToken);
      if (!s) throw new SignInFailure('invalid_token');
      adopt(s);
      setError(null);
      setReturnTo(result.returnTo);
      setStatus('signedIn');
    } catch (e) {
      if (e instanceof SignInFailure && e.code === 'too_many_sessions' && e.devices.length) {
        setBlocked({ idToken: result.idToken, returnTo: result.returnTo, devices: e.devices });
      }
      signedOut(e instanceof SignInFailure ? e.code : 'network', result.returnTo);
    }
  }, [adopt, signedOut]);

  const closeDevice = useCallback(async (deviceId: string): Promise<string | null> => {
    const source = brickSignIn();
    if (!blocked || !source) return 'invalid_token';
    try {
      await source.close(blocked.idToken, deviceId);
    } catch (e) {
      return e instanceof SignInFailure ? e.code : 'network';
    }
    await finish({ kind: 'idToken', idToken: blocked.idToken, returnTo: blocked.returnTo });
    return null;
  }, [blocked, finish]);

  // Start-up (once).
  useEffect(() => {
    const flow = brickSignIn()?.flow;
    if (flow) setSignedOutEverywhere(flow.takeSignedOutEverywhere());
    void (async () => {
      await servers.start();
      // No address yet: the sign-in screen asks for it.
      if (servers.get().step !== 'ready') {
        signedOut(null, currentPath());
        return;
      }
      if (flow && await flow.isReturn()) {
        const result = await flow.complete();
        // Nothing new from the provider, but a session kept here (this page reloaded): it still counts.
        if (result.kind === 'idToken' || !readSession()) {
          await finish(result);
          return;
        }
      }
      // A test build's session, handed by its link (never in a published app).
      const handed = await takeTestSession();
      if (handed) writeSession(handed);
      const stored = readSession();
      if (stored) {
        sessionStore.set(stored);
        try {
          const me = await api.me(jellyfin);
          adopt({ ...stored, user: userOf(me) });
          setStatus('signedIn');
          return;
        } catch (e) {
          // A server or a network out of order does not end the session: screens say so.
          if (!isRefusal(e)) {
            adopt(stored);
            setStatus('signedIn');
            return;
          }
          adopt(null);
        }
      }
      await silentOrSignedOut(currentPath(), null);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A token refused while signed in: the session is over, sign in again (silently if possible).
  useEffect(() => sessionStore.onUnauthorized(() => {
    if (statusRef.current !== 'signedIn') return;
    statusRef.current = 'booting';
    adopt(null);
    void silentOrSignedOut(currentPath(), 'session_expired');
  }), [adopt, silentOrSignedOut]);

  const signIn = useCallback(() => {
    const flow = brickSignIn()?.flow;
    if (!flow) return;
    setStatus('redirecting');
    setError(null);
    setBlocked(null);
    setSignedOutEverywhere(false);
    flow.start(returnTo, { silent: false })
      // The native app's browser came back with the provider's answer (the web's page has left by then).
      .then(async () => { if (await flow.isReturn()) await finish(await flow.complete()); })
      .catch(() => signedOut('interrupted', returnTo));
  }, [returnTo, signedOut, finish]);

  const signInWith = useCallback((auth: AuthenticationResult) => {
    const s = sessionFromAuthResult(auth);
    if (!s) return false;
    adopt(s);
    setError(null);
    setStatus('signedIn');
    return true;
  }, [adopt]);

  const signOut = useCallback(async () => {
    // The server forgets the token; whatever it answers, this device forgets it too.
    await api.logout(jellyfin).catch(() => {});
    brickSignIn()?.flow.rememberSignOut();
    // The next member on this device starts from their own home layout.
    resetHomeLayout();
    resetKeptFilters();
    signedOut(null, DEFAULT_RETURN);
  }, [signedOut]);

  const signOutEverywhere = useCallback(async () => {
    const flow = brickSignIn()?.flow;
    if (!flow) return;
    const idToken = session?.idToken ?? null;
    await api.logout(jellyfin).catch(() => {});
    resetHomeLayout();
    resetKeptFilters();
    adopt(null);
    setStatus('redirecting');
    await flow.endSessionEverywhere(idToken);
    // The native app is still here once the browser closed: its sign-in screen, saying so.
    if (isNative) {
      setSignedOutEverywhere(flow.takeSignedOutEverywhere());
      signedOut(null, DEFAULT_RETURN);
    }
  }, [adopt, session, signedOut]);

  const switchSession = useCallback((auth: AuthenticationResult) => {
    // The ID token stays: it is still the provider's session of this browser ("Se déconnecter partout").
    const next = sessionFromAuthResult(auth, session?.idToken);
    if (!next) return false;
    resetHomeLayout();
    resetKeptFilters();
    adopt(next);
    // Everything shown belonged to the other profile: start again from the home.
    if (isNative) router.replace('/');
    else if (typeof window !== 'undefined' && window.location) window.location.assign('/');
    return true;
  }, [adopt, session]);

  const openDevices = useMemo(() => blocked?.devices ?? NO_DEVICES, [blocked]);
  const value = useMemo<SessionState>(
    () => ({ status, session, error, returnTo, signedOutEverywhere, signIn, signInWith, signOut, signOutEverywhere, switchSession, openDevices, closeDevice }),
    [status, session, error, returnTo, signedOutEverywhere, signIn, signInWith, signOut, signOutEverywhere, switchSession, openDevices, closeDevice],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}
