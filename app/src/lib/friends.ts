// Friends (asked 19/10/2026, decided 20/10/2026): ViewLok's own, by code as in a music app (gateway/src/social/friends.ts).
// Nobody sees anybody by default; a code given makes two friends, both ways. What it opens: the friends' names on
// the reviews, what they like and watch when they show it (a title's « Aimé par… · Vu par… », the home page's « Tes
// amis regardent »), a title recommended to them, watching together. ViewLok's server only, never a child.

import type { Href } from 'expo-router';
import type { JellyCrowdClient } from './jellycrowd/client';

export interface FriendDto {
  UserId: string;
  Name: string;
  Since: string;
}

export interface FriendsMineDto {
  /** "K7M2Q-X9PAB". */
  Code: string;
  Friends: FriendDto[];
  /** What the member shows their friends. */
  Sharing: { Likes: boolean; Watched: boolean };
}

export interface FriendsOnTitleDto {
  Liked: { UserId: string; Name: string }[];
  Watched: { UserId: string; Name: string }[];
}

/** « Tes amis regardent »: a title of the library, who watched it, the latest first. */
export interface FriendsWatchingDto {
  MediaType: 'movie' | 'tv';
  TmdbId: number;
  /** The movie's or the series' Jellyfin item. */
  ItemId: string;
  Title: string;
  Friends: string[];
  LastAt: string;
}

export interface RecommendBody {
  MediaType: 'movie' | 'tv';
  TmdbId: number;
  Title: string;
  PosterPath?: string | null;
  /** The title's item in the library, when it is there: the friend's bell opens it. */
  ItemId?: string | null;
}

export const friendsApi = {
  mine: (c: JellyCrowdClient, signal?: AbortSignal) => c.get<FriendsMineDto>('/Friends/Mine', undefined, signal),
  add: (c: JellyCrowdClient, code: string) => c.post<{ UserId: string; Name: string }>('/Friends', { Code: code }),
  newCode: (c: JellyCrowdClient) => c.post<{ Code: string }>('/Friends/Code', {}),
  remove: (c: JellyCrowdClient, userId: string) => c.post<void>(`/Friends/${encodeURIComponent(userId)}/Remove`, {}),
  sharing: (c: JellyCrowdClient, change: { Likes?: boolean; Watched?: boolean }) => c.post<{ Likes: boolean; Watched: boolean }>('/Friends/Sharing', change),
  onTitle: (c: JellyCrowdClient, mediaType: string, tmdbId: number, signal?: AbortSignal) =>
    c.get<FriendsOnTitleDto>(`/Friends/Title/${encodeURIComponent(mediaType)}/${tmdbId}`, undefined, signal),
  watching: (c: JellyCrowdClient, signal?: AbortSignal) => c.get<FriendsWatchingDto[]>('/Friends/Watching', undefined, signal),
  /** « Regarder ensemble »: the friend's bell joins this SyncPlay group on this item. */
  invite: (c: JellyCrowdClient, userId: string, body: { GroupId: string; ItemId: string; Title: string }) =>
    c.post<void>(`/Friends/${encodeURIComponent(userId)}/Invite`, body),
  /** 204; 409 when already recommended to that friend today. */
  recommend: (c: JellyCrowdClient, userId: string, title: RecommendBody) => c.post<void>(`/Friends/${encodeURIComponent(userId)}/Recommend`, title),
};

/** A code as typed or pasted: its 10 letters and digits ("k7m2q x9pab" → "K7M2QX9PAB"); null when it is not one. */
export function readFriendCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === 10 ? code : null;
}

/** The friends page, and the link that makes the one who opens it a friend (a code in the address). */
export const friendsHref = '/settings/friends' as Href;
export const friendLink = (origin: string, code: string) => `${origin.replace(/\/$/, '')}/settings/friends?code=${encodeURIComponent(code)}`;

/** « Aimé par Bob et Emma · Vu par Chloé »: the names, the first ones then "+N"; null when nobody. */
export function friendsLine(on: FriendsOnTitleDto, t: (key: 'liked' | 'watched', names: string) => string, max = 3): string | null {
  const names = (list: { Name: string }[]) => {
    const shown = list.slice(0, max).map((x) => x.Name);
    return list.length > max ? `${shown.join(', ')} +${list.length - max}` : shown.join(', ');
  };
  const parts = [on.Liked.length ? t('liked', names(on.Liked)) : null, on.Watched.length ? t('watched', names(on.Watched)) : null].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}
