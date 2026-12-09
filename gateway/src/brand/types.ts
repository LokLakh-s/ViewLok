// The server's brand: the name its notifications and its sessions bear, and its e-mails' colours. Two of them, as the
// app's (app/src/brand/, docs/VERSION-PUBLIQUE.md, decision 16): ViewLok, the public version (viewlok.ts), and ViewLok,
// the administrator's own (private/brand/). Which one this server bears: brand/index.ts, which the public export
// writes anew. The e-mails' banner is a file, assets/mail/banner.jpg, which the export replaces too.

/** A status pill's colours. */
export interface Pill {
  readonly bg: string;
  readonly text: string;
  readonly border: string;
}

export interface Brand {
  /** Its name: {brand} in the texts (notify/strings.ts), the e-mails' sender, the server's sessions in Jellyfin. */
  readonly name: string;
  /** What its requests to Wikimedia call it, with a way to reach who runs it. */
  readonly userAgent: string;
  /** Whether its administrator may set the site's own name, colour and pictures (site.ts); false: the brand is fixed. */
  readonly siteBrand: boolean;
  /** Where its apps are released on GitHub, "owner/repository" (releases.ts); null: the app knows where else. */
  readonly releases: string | null;
  /** The e-mails (notify/email.ts). */
  readonly mail: {
    readonly page: string;
    readonly card: string;
    readonly border: string;
    readonly ink: string;
    readonly text: string;
    readonly muted: string;
    readonly panel: string;
    /** The synopsis's edge. */
    readonly gold: string;
    /** The button, and the text on it. */
    readonly accent: string;
    readonly onAccent: string;
    /** Approved, available; refused, failed. */
    readonly good: Pill;
    readonly warn: Pill;
  };
}
