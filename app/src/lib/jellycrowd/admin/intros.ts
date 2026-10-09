// The intros' videos, for an administrator (Administration › Réglages › Apparence; the server: gateway/src/intros/):
// the list, a video sent with its progress, turned on or off, moved, removed. What a file must be is checked here
// first, as the server checks it again: an MP4 or a WebM of INTRO_MAX_BYTES at most, that this browser can play.

import type { JellyfinClient } from '../../jellyfin/client';
import { sessionStore } from '../../auth/store';
import { jellyfinUrl } from '../../config';
import { deviceInfo } from '../../device';
import { buildAuthorizationHeader } from '../../jellyfin/header';
import { crowdTarget } from '../../serverRoute';

export interface IntroAdminDto {
  Id: string;
  Name: string;
  Type: string;
  Size: number;
  DurationSeconds?: number | null;
  Enabled: boolean;
  AddedAt: string;
}

/** GET Intros: every video, in their order, and the limits. */
export interface IntrosAdminView {
  /** The server keeps files (a data folder is given). */
  Editable: boolean;
  MaxBytes: number;
  MaxCount: number;
  Intros: IntroAdminDto[];
}

type Signal = AbortSignal | undefined;
const JC = '/JellyCrowd';

export const introsAdminApi = {
  list: (c: JellyfinClient, signal?: Signal) => c.request<IntrosAdminView>('GET', `${JC}/Intros`, { signal }),
  /** On or off, and/or one place up or down. */
  update: (c: JellyfinClient, id: string, change: { Enabled?: boolean; Move?: 'up' | 'down' }) =>
    c.request<IntrosAdminView>('POST', `${JC}/Intros/${encodeURIComponent(id)}`, { body: change }),
  remove: (c: JellyfinClient, id: string) => c.request<IntrosAdminView>('POST', `${JC}/Intros/${encodeURIComponent(id)}/Remove`),
};

/** The files offered when picking one. */
export const INTRO_ACCEPT = 'video/mp4,video/webm,video/quicktime,.mp4,.m4v,.mov,.webm';
const EXTENSIONS = ['mp4', 'm4v', 'mov', 'webm'];

/** Why a picked file cannot be an intro, before anything is sent; null: it may. */
export function introFileProblem(file: { name: string; size: number }, view: Pick<IntrosAdminView, 'MaxBytes' | 'MaxCount' | 'Intros' | 'Editable'>):
  'notEditable' | 'full' | 'type' | 'size' | null {
  if (!view.Editable) return 'notEditable';
  if (view.Intros.length >= view.MaxCount) return 'full';
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (!ext || !EXTENSIONS.includes(ext)) return 'type';
  if (file.size <= 0 || file.size > view.MaxBytes) return 'size';
  return null;
}

/** "0:12", "1:05:00": a video's length. */
export function introLength(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !(seconds > 0)) return null;
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** Why the server refused a video, by its answer's status; null: another failure (the network…). */
export function introRefusal(status: number): 'notEditable' | 'full' | 'type' | 'size' | null {
  if (status === 403) return 'notEditable';
  if (status === 409) return 'full';
  if (status === 413) return 'size';
  if (status === 415 || status === 400) return 'type';
  return null;
}

export class IntroUploadError extends Error {
  constructor(readonly status: number) {
    super(`the server answered ${status} to the intro`);
    this.name = 'IntroUploadError';
  }
}

/**
 * Sends a video (POST Intros, its bytes as the body), telling its progress from 0 to 1; the list as the server keeps it
 * now. A refusal throws an IntroUploadError (its status), the network a TypeError.
 */
export async function uploadIntro(file: File, durationSeconds: number | null, onProgress: (share: number) => void): Promise<IntrosAdminView> {
  const target = await crowdTarget(jellyfinUrl(), `${JC}/Intros`);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${target.base}${target.path}`);
    xhr.setRequestHeader('Authorization', buildAuthorizationHeader(deviceInfo(), sessionStore.token()));
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-Intro-Name', encodeURIComponent(file.name));
    if (durationSeconds !== null) xhr.setRequestHeader('X-Intro-Duration', String(durationSeconds));
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status === 401) sessionStore.reportUnauthorized();
      if (xhr.status < 200 || xhr.status >= 300) return reject(new IntroUploadError(xhr.status));
      try {
        resolve(JSON.parse(xhr.responseText) as IntrosAdminView);
      } catch {
        reject(new IntroUploadError(xhr.status));
      }
    };
    xhr.onerror = () => reject(new TypeError('network'));
    xhr.send(file);
  });
}

/**
 * Whether this browser plays the file, and its length: read from its header by a <video> that never plays it. Null:
 * it cannot (a codec it does not read: HEVC, an MKV renamed…).
 */
export function readIntroFile(file: File): Promise<{ durationSeconds: number | null } | null> {
  if (typeof document === 'undefined') return Promise.resolve({ durationSeconds: null });
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    const done = (r: { durationSeconds: number | null } | null) => {
      URL.revokeObjectURL(url);
      v.removeAttribute('src');
      resolve(r);
    };
    const timer = setTimeout(() => done({ durationSeconds: null }), 15_000);
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => {
      clearTimeout(timer);
      // A video track this browser cannot decode leaves no picture size.
      done(v.videoWidth > 0 ? { durationSeconds: Number.isFinite(v.duration) ? v.duration : null } : null);
    };
    v.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    v.src = url;
  });
}
