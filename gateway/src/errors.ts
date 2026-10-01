// The error contract of the gateway: a stable code the apps translate, an HTTP status,
// and an English message for logs and tools. Body: { "Error": code, "Message": text }.

import type { FastifyReply } from 'fastify';
import { brand } from './brand/index.js';

export const ERRORS = {
  invalid_request: [400, 'The request is malformed (a sign-in: JSON with the ID token in its IdToken field).'],
  missing_client_info: [400, 'The Authorization header must give the Client, Device, DeviceId and Version.'],
  invalid_token: [401, 'The ID token was rejected.'],
  not_allowed: [403, 'Your account is not in a group allowed to sign in.'],
  no_account: [403, 'No Jellyfin user matches your account.'],
  account_disabled: [403, 'Your Jellyfin user is disabled.'],
  account_conflict: [403, 'This Jellyfin user is already linked to another account of the identity provider.'],
  remote_access_denied: [403, 'Your Jellyfin user may only sign in from the local network.'],
  outside_access_schedule: [403, 'Your Jellyfin user may not sign in at this time.'],
  sign_in_refused: [403, 'Jellyfin refused the sign-in.'],
  too_many_sessions: [403, 'Your Jellyfin user is signed in on as many devices as it may be: sign out on one of them.'],
  // Closing one of them to make room (POST /auth/oidc/close-session).
  unknown_session: [404, 'None of your sessions is open on this device.'],
  session_shared: [409, 'Another account is signed in on this device: sign out there.'],
  // Child accounts (kids/routes.ts).
  unauthorized: [401, 'The Jellyfin session is missing or no longer valid.'],
  forbidden: [403, 'This account may not do this.'],
  unknown_child: [404, 'No such child account.'],
  kids_library_unset: [409, 'The Enfants library has not been chosen yet.'],
  name_taken: [409, 'Jellyfin refused this name: it is taken or not allowed.'],
  not_a_child_candidate: [409, 'This user cannot become a child account.'],
  provider_username_taken: [409, 'This account already belongs to another child.'],
  lokview_inactive: [409, `${brand.name} does not act yet (LOKVIEW_ACTIVE off): the child accounts cannot be managed.`],
  // The parent code (kids/pin.ts).
  invalid_pin: [400, 'A parent code is 4 digits.'],
  pin_required: [409, 'Choose a parent code first: it protects going back to your profile.'],
  wrong_pin: [403, 'This is not the parent code.'],
  pin_locked: [429, 'Too many wrong codes: try again in a few minutes.'],
  not_handed_to_child: [409, 'This device is not handed to a child.'],
  not_found: [404, 'No such endpoint.'],
  rate_limited: [429, 'Too many sign-in attempts; try again later.'],
  internal_error: [500, 'Unexpected error.'],
  provider_unavailable: [503, 'The identity provider cannot be reached; try again later.'],
  jellyfin_unavailable: [503, 'Jellyfin cannot be reached; try again later.'],
} as const satisfies Record<string, readonly [number, string]>;

export type ErrorCode = keyof typeof ERRORS;

/**
 * A sign-in refused or failed with one of the contract's codes (already logged where it arose); `extra`: fields the
 * body carries besides Error and Message (too_many_sessions: the devices).
 */
export class SignInError extends Error {
  constructor(readonly code: ErrorCode, readonly extra?: Record<string, unknown>) {
    super(code);
    this.name = 'SignInError';
  }
}

/** The same, for the child accounts' endpoints: a refusal with one of the contract's codes. */
export { SignInError as ApiError };

export function errorBody(code: ErrorCode): { Error: ErrorCode; Message: string } {
  return { Error: code, Message: ERRORS[code][1] };
}

/** Answers with `code`'s status and body, `extra` alongside (a refusal for too many sessions lists the devices). */
export function sendError(reply: FastifyReply, code: ErrorCode, extra?: Record<string, unknown>): FastifyReply {
  return reply.code(ERRORS[code][0]).send({ ...extra, ...errorBody(code) });
}
