// The Jellyfin accounts, as JellyCrowd asked IUserManager about them: names (its
// "resolveUserName", JC/PluginServiceRegistrator.cs:167-175), administrators
// (NotificationService.AdministratorIds, :258-279) and the list a poll's audience is drawn from
// (PollsController.Audience, :400-413). Read with the gateway's API key (GET /Users) and kept a
// minute: names and roles change rarely, and every caller's own name comes with its token.

import { normalizeId, type JellyfinClient, type JellyfinUser } from '../jellyfin.js';

export interface DirectoryUser {
  id: string;
  name: string;
  isAdmin: boolean;
  policy: JellyfinUser['Policy'];
}

export class UserDirectory {
  private cached: { users: DirectoryUser[]; expires: number } | null = null;
  private pending: Promise<DirectoryUser[]> | null = null;

  constructor(private readonly jellyfin: JellyfinClient, private readonly now: () => number = Date.now, private readonly ttlMs = 60_000) {}

  /** Every Jellyfin account, in Jellyfin's order. Throws when Jellyfin cannot answer. */
  async users(): Promise<DirectoryUser[]> {
    if (this.cached && this.cached.expires > this.now()) return this.cached.users;
    this.pending ??= this.jellyfin.listUsers().then(
      (list) => {
        const users = list.flatMap((u) => {
          const id = normalizeId(u.Id);
          return id ? [{ id, name: u.Name, isAdmin: u.Policy.IsAdministrator === true, policy: u.Policy }] : [];
        });
        this.cached = { users, expires: this.now() + this.ttlMs };
        return users;
      },
    ).finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  async find(userId: string): Promise<DirectoryUser | null> {
    return (await this.users()).find((u) => u.id === userId) ?? null;
  }

  /** The account's name, "Unknown" when there is none (JellyCrowd's resolver) or Jellyfin fails. */
  async name(userId: string): Promise<string> {
    try {
      return (await this.find(userId))?.name ?? 'Unknown';
    } catch {
      return 'Unknown';
    }
  }

  /** The administrators' ids; none when Jellyfin fails (NotificationService.cs:271-276). */
  async administrators(): Promise<string[]> {
    try {
      return (await this.users()).filter((u) => u.isAdmin).map((u) => u.id);
    } catch {
      return [];
    }
  }

  /** Forgets the list (after the gateway changed a user). */
  clear(): void {
    this.cached = null;
  }
}

/**
 * The server settings JellyCrowd read from IServerConfigurationManager: the metadata country
 * (ContentRestrictionService.cs:90) and language (LanguageCodes.cs:76), from
 * GET /System/Configuration, kept ten minutes.
 */
export class ServerSettings {
  private cached: { country: string; language: string; expires: number } | null = null;

  constructor(private readonly jellyfin: JellyfinClient, private readonly now: () => number = Date.now, private readonly ttlMs = 600_000) {}

  private async load(): Promise<{ country: string; language: string }> {
    if (this.cached && this.cached.expires > this.now()) return this.cached;
    const config = await this.jellyfin.systemConfiguration();
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    this.cached = { country: str(config.MetadataCountryCode), language: str(config.PreferredMetadataLanguage), expires: this.now() + this.ttlMs };
    return this.cached;
  }

  /** MetadataCountryCode ("" when unset). */
  async metadataCountry(): Promise<string> {
    return (await this.load()).country;
  }

  /** PreferredMetadataLanguage ("" when unset). */
  async metadataLanguage(): Promise<string> {
    return (await this.load()).language;
  }
}
