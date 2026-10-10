// What an identity provider's sign-in must provide, for a brick that replaces the Jellyfin sign-in with one
// (bricks/types.ts, SignInSource). It ends with an ID token, which the brick trades for a Jellyfin session; the way to
// get the token is each platform's: a page that leaves and comes back, the phone's browser, a code shown on a TV.

export type FlowResult =
  /** A fresh ID token, to hand to the gateway at once (its maximum age is minutes). */
  | { kind: 'idToken'; idToken: string; returnTo: string }
  /** No session at the provider (a silent attempt): show the sign-in screen, no error. */
  | { kind: 'signedOut'; returnTo: string }
  /** The sign-in failed: a code from auth/errors.ts (or the provider's own). */
  | { kind: 'error'; code: string; returnTo: string };

export interface SignInFlow {
  /** Whether the app opened on the return of a sign-in (web: on /auth/callback; the native app asks the system). */
  isReturn(): boolean | Promise<boolean>;
  /** Completes that sign-in. */
  complete(): Promise<FlowResult>;
  /** Whether a sign-in without showing anything may be tried now. */
  canTrySilent(): boolean;
  /**
   * Starts a sign-in; on the web the page leaves for the provider and comes back to the app; the native app's ends
   * once the provider answered (or the browser closed), isReturn() then true.
   */
  start(returnTo: string, options: { silent: boolean }): Promise<void>;
  /** A deliberate sign-out: no silent sign-in again for the rest of the session. */
  rememberSignOut(): void;
  /**
   * A sign-out everywhere: the provider ends its own session too (every site that signs in
   * with it), then the app opens again on its sign-in screen. On the web the page leaves; the native app waits for
   * the browser to come back.
   */
  endSessionEverywhere(idToken: string | null): void | Promise<void>;
  /** Whether the app opens just after a sign-out everywhere (said once, then forgotten). */
  takeSignedOutEverywhere(): boolean;
}
