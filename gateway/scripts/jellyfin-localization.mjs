// Builds src/catalog/jellyfin-localization.json from a checkout of Jellyfin's sources: the
// parental rating systems (Emby.Server.Implementations/Localization/Ratings/*.json) and the
// language list (Localization/iso6392.txt) that Jellyfin's LocalizationManager embeds and reads
// for GetRatingScore and FindLanguageInfo, which no API exposes as such.
//
// Usage: node scripts/jellyfin-localization.mjs <jellyfin checkout> <tag>
//   (a checkout of github.com/jellyfin/jellyfin at the tag the server runs, e.g. v12.1)

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [src, tag] = process.argv.slice(2);
if (!src || !tag) throw new Error('usage: node scripts/jellyfin-localization.mjs <jellyfin checkout> <tag>');
const dir = join(src, 'Emby.Server.Implementations', 'Localization');

// Embedded resources are read in their manifest order; the files sort that way ("0-prefer" first).
const ratings = readdirSync(join(dir, 'Ratings')).filter((f) => f.endsWith('.json')).sort().map((file) => {
  const system = JSON.parse(readFileSync(join(dir, 'Ratings', file), 'utf8'));
  return {
    country: system.countryCode,
    // [rating string, score, sub-score], in file order: a later string replaces an earlier one.
    entries: (system.ratings ?? []).flatMap((r) => r.ratingStrings.map((s) => [s, r.ratingScore?.score ?? null, r.ratingScore?.subScore ?? null])),
  };
});

// LocalizationManager.LoadCultures: "T|B|two|name|native"; the display name is the 4th field.
const cultures = [];
for (const line of readFileSync(join(dir, 'iso6392.txt'), 'utf8').split(/\r?\n/)) {
  if (!line.trim()) continue;
  const parts = line.split('|');
  if (parts.length !== 5 || !parts[3].trim()) continue;
  const two = parts[2].trim() ? parts[2] : '';
  const name = two.includes('-') ? two : parts[3];
  cultures.push([name, parts[3], two, parts[1].trim() ? [parts[0], parts[1]] : [parts[0]]]);
}

const out = { source: `jellyfin ${tag}: Emby.Server.Implementations/Localization (Ratings/*.json, iso6392.txt)`, ratings, cultures };
writeFileSync(new URL('../src/catalog/jellyfin-localization.json', import.meta.url), `${JSON.stringify(out)}\n`);
console.log(`${ratings.length} rating systems, ${cultures.length} cultures`);
