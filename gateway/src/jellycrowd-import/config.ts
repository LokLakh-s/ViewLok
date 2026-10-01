// JellyCrowd's configuration (JC/Configuration/PluginConfiguration.cs), from the XML file
// Jellyfin keeps (plugins/configurations/Jellyfin.Plugin.JellyCrowd.xml) or the JSON of
// GET /Plugins/{id}/Configuration, in the 1.5 or 1.6 shape: the settings ViewLok takes over
// (classed "LV", settings.ts), and the data it holds (overrides, groups, child accounts).
// A 1.5 configuration lacks the 13 fields 1.6 added (3-jellyfin-donnees-reglages §4.3): they
// keep ViewLok's defaults, which are JellyCrowd's.

import { coerce, DEFINITIONS, type SettingValue } from '../settings.js';
import { isNil, localName, parseXml, type XmlElement } from './xml.js';
import { guid, int, list, obj, optBool, realGuid, requestPeriod, text } from './values.js';

/**
 * Settings that stay with JellyCrowd (segments) or mean nothing to ViewLok (§5). Since step 2,
 * HiddenFromUsers, BrandingEnabled and BrandingDrawerLinks are ViewLok settings (settings.ts)
 * and carried: take the configuration from before JellyCrowd's sleep, which sets
 * HiddenFromUsers to true (the report notes it when it is).
 */
export const NOT_CARRIED = new Set([
  // J. Segments: JellyCrowd keeps them.
  'SkipOutroEnabled', 'SkipIntroEnabled', 'IntroAnalyzeSeconds', 'IntroAnalyzeTimeoutSeconds', 'IntroMinDurationSeconds',
  'IntroMinConfirmations', 'SegmentMinSeasonCoveragePercent', 'OutroAnalyzeMaxSeconds', 'OutroFingerprintSeconds', 'OutroAnalyzeTimeoutSeconds',
  'SegmentHwAccel', 'OutroMinCreditsSeconds', 'OutroMaxCreditsSeconds', 'OutroDarkFraction', 'OutroMinCreditRunSeconds', 'OutroMinBonusRunSeconds',
  'OutroMaxBonusGapSeconds', 'OutroMaxTrailingBonusSeconds', 'OutroMinTrailingSilenceSeconds', 'OutroSilenceEndToleranceSeconds',
  // The "webhook" and "script" download backends: not ported (decided 02/10).
  'DownloadWebhookUrl', 'DownloadWebhookHeaders', 'ScriptPath', 'ScriptArguments',
  // Without object for ViewLok.
  'GuideLinkUrl', 'HideNativeDrawerForNonAdmins', 'LocalIntrosForceCinemaMode', 'LocalIntrosWebOnly',
  'BrandingLogoUrl', 'BrandingFaviconUrl', 'BrandingDefaultAvatarUrl', 'BrandingBackgroundUrl', 'BrandingBackgroundColor',
  'BrandingAccentColor', 'BrandingFontFamily', 'BrandingFontUrl', 'BrandingCustomCss', 'BrandingPresetCompactEpisodes',
  'BrandingPresetDarkIndicators', 'BrandingPresetNarrowChannels', 'BrandingPresetHideBackdrop', 'BrandingPresetButtonTweaks',
]);

/** The data lists of the configuration (§5 E). */
const DATA_KEYS = new Set(['QuotaOverrides', 'UserGroups', 'ChildAccounts']);

/** Elements XmlSerializer writes as lists (their children are the items). */
const XML_LISTS = new Set([
  'QuotaOverrides', 'UserGroups', 'ChildAccounts', 'AnnouncementGroupIds', 'AutoApproveGenres', 'BrandingDrawerLinks',
  'Members', 'ParentIds', 'LibraryIds',
]);

export interface QuotaOverrideRow {
  userId: string;
  quotaBytes: number | null;
  canRequest: boolean | null;
  autoApprove: boolean | null;
  maxRequestsPerPeriod: number | null;
  pluginAccess: boolean | null;
}

export interface GroupRow {
  id: string;
  name: string;
  members: string[];
  quotaBytes: number | null;
  canRequest: boolean | null;
  autoApprove: boolean | null;
  maxRequestsPerPeriod: number | null;
  pluginAccess: boolean | null;
  libraryIds: string[];
}

export interface ChildRow {
  userId: string;
  parentIds: string[];
  maxAge: number;
}

export interface JellyCrowdConfig {
  format: 'xml' | 'json';
  /** ViewLok settings found, coerced; a key absent from the file is not here. */
  settings: Record<string, SettingValue>;
  /** Settings present but unusable, by key (the value is never kept: it may be a secret). */
  invalidSettings: string[];
  quotaOverrides: QuotaOverrideRow[];
  groups: GroupRow[];
  children: ChildRow[];
  counts: {
    notCarried: number;
    unknown: number;
    overridesInvalid: number;
    /** PluginAccess set on a member or group (carried since step 2). */
    pluginAccessSet: number;
    groupsInvalid: number;
    childrenInvalid: number;
    /** Members of 1.5 "child mode" groups made child accounts, as JellyCrowd 1.6 does at load. */
    childGroupMembersMigrated: number;
  };
}

/** XmlSerializer's element as a JSON-like value: text, null (xsi:nil), list or object. */
function fromXml(el: XmlElement): unknown {
  if (isNil(el)) return null;
  const name = localName(el.name);
  if (XML_LISTS.has(name)) return el.children.map((c) => (c.children.length > 0 ? fromXml(c) : (isNil(c) ? null : c.text)));
  if (el.children.length === 0) return el.text;
  const out: Record<string, unknown> = {};
  for (const child of el.children) out[localName(child.name)] = fromXml(child);
  return out;
}

/** The value of a setting read from text (XML) or JSON, in the setting's own type. */
function settingValue(key: string, raw: unknown): unknown {
  const def = DEFINITIONS.find((d) => d.key === key)!;
  if (def.kind === 'links') return linksValue(raw);
  if (typeof raw !== 'string') {
    if (def.kind === 'enum' && key === 'RequestPeriod') return requestPeriod(raw) ?? raw;
    return raw;
  }
  switch (def.kind) {
    case 'bool':
      return optBool(raw) ?? raw;
    case 'int':
    case 'bytes':
      return int(raw) ?? raw;
    case 'enum':
      return key === 'RequestPeriod' ? (requestPeriod(raw) ?? raw) : raw;
    case 'datetime':
      return raw.trim() ? raw : null;
    default:
      return raw;
  }
}

/** Drawer links as XmlSerializer writes them: every field as text (JC/Models/DrawerLink.cs). */
function linksValue(raw: unknown): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.map((item) => {
    const o = obj(item);
    if (!o) return item;
    const newTab = typeof o.NewTab === 'string' ? optBool(o.NewTab) ?? o.NewTab : o.NewTab;
    return { Name: o.Name ?? '', Url: o.Url ?? '', Icon: o.Icon ?? '', NewTab: newTab ?? false };
  });
}

/** Reads a configuration file's text: XML (starts with "<") or JSON. */
export function readJellyCrowdConfig(source: string): JellyCrowdConfig {
  const trimmed = source.replace(/^﻿/, '').trimStart();
  const format: 'xml' | 'json' = trimmed.startsWith('<') ? 'xml' : 'json';
  const root = format === 'xml' ? fromXml(parseXml(trimmed)) : JSON.parse(trimmed);
  const values = obj(root);
  if (!values) throw new Error('the configuration is not an object');

  const result: JellyCrowdConfig = {
    format,
    settings: {},
    invalidSettings: [],
    quotaOverrides: [],
    groups: [],
    children: [],
    counts: { notCarried: 0, unknown: 0, overridesInvalid: 0, pluginAccessSet: 0, groupsInvalid: 0, childrenInvalid: 0, childGroupMembersMigrated: 0 },
  };

  for (const [key, raw] of Object.entries(values)) {
    if (DATA_KEYS.has(key)) continue;
    if (NOT_CARRIED.has(key)) {
      result.counts.notCarried++;
      continue;
    }
    if (!DEFINITIONS.some((d) => d.key === key)) {
      result.counts.unknown++;
      continue;
    }
    const coerced = coerce(key, settingValue(key, raw));
    if ('problem' in coerced) result.invalidSettings.push(key);
    else result.settings[key] = coerced.value;
  }

  for (const raw of list(values.QuotaOverrides)) {
    const o = obj(raw);
    const userId = realGuid(o?.UserId);
    if (!o || !userId) {
      result.counts.overridesInvalid++;
      continue;
    }
    const pluginAccess = optBool(o.PluginAccess);
    if (pluginAccess !== null) result.counts.pluginAccessSet++;
    result.quotaOverrides.push({
      userId,
      quotaBytes: int(o.QuotaBytes),
      canRequest: optBool(o.CanRequest),
      autoApprove: optBool(o.AutoApprove),
      maxRequestsPerPeriod: int(o.MaxRequestsPerPeriod),
      pluginAccess,
    });
  }

  const children = new Map<string, ChildRow>();
  for (const raw of list(values.ChildAccounts)) {
    const c = obj(raw);
    const userId = realGuid(c?.UserId);
    if (!c || !userId) {
      result.counts.childrenInvalid++;
      continue;
    }
    // A child is never their own parent (JC/Services/ChildAccountPolicy.cs:41-47). The age is
    // kept as stored: the server never checks it (2-membres §6.5).
    const parentIds = [...new Set(list(c.ParentIds).flatMap((p) => realGuid(p) ?? []))].filter((p) => p !== userId);
    if (!children.has(userId)) children.set(userId, { userId, parentIds, maxAge: Math.max(0, int(c.MaxAge) ?? 0) });
  }

  for (const raw of list(values.UserGroups)) {
    const g = obj(raw);
    const id = realGuid(g?.Id);
    if (!g || !id || result.groups.some((x) => x.id === id)) {
      result.counts.groupsInvalid++;
      continue;
    }
    const pluginAccess = optBool(g.PluginAccess);
    if (pluginAccess !== null) result.counts.pluginAccessSet++;
    const members = [...new Set(list(g.Members).flatMap((m) => realGuid(m) ?? []))];
    // 1.5 child groups: their members become child accounts with the group's age and no
    // parent, unless already children (JC/Plugin.cs:27-39, ChildAccountPolicy.cs:66-82).
    if (optBool(g.ChildMode) === true) {
      for (const m of members) {
        if (children.has(m)) continue;
        children.set(m, { userId: m, parentIds: [], maxAge: Math.max(0, int(g.ChildMaxAge) ?? 0) });
        result.counts.childGroupMembersMigrated++;
      }
    }
    result.groups.push({
      id,
      name: text(g.Name),
      members,
      quotaBytes: int(g.QuotaBytes),
      canRequest: optBool(g.CanRequest),
      autoApprove: optBool(g.AutoApprove),
      maxRequestsPerPeriod: int(g.MaxRequestsPerPeriod),
      pluginAccess,
      libraryIds: list(g.LibraryIds).flatMap((l) => (typeof l === 'string' && l.trim() ? [guid(l) ?? l.trim()] : [])),
    });
  }
  result.children = [...children.values()];
  return result;
}
