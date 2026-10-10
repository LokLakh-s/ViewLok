// The member's colour theme (asked 10/10/2026, as a music app's lib/theme.tsx): applied at start from this device, then
// taken from the account, so it is the same on every device. The account keeps it in Jellyfin's display preferences,
// in a record of ViewLok's own (id "lokview-theme": a POST replaces a whole record, so the home's layout, in
// "lokview-home", is never touched; lib/jellyfin/displayPreferences.ts). A new choice draws the screens again
// (`version`, the key of what is drawn: app/(app)/_layout.tsx).
//
// When a brick shares the member's look with their other apps (lib/sharedLook.ts, decided
// 14/10/2026), the colour theme is that look's unless ViewLok keeps its own. The account's
// record above is ViewLok's own theme: what shows in "one per app" mode, and whenever the shared look is out of reach.
// The first time the theme changes, the theme screen asks "everywhere or here only?": the theme shows meanwhile, and is
// saved with the answer. The shapes (corners, buttons) go with the theme (15/10/2026): the same switch and question,
// ViewLok's own kept in the same record.
//
// The language is the account's too (decided 15/10/2026): one for every device (and, with a shared look, every app),
// chosen on the Langue screen; "auto" is the device's. Not per app: it ignores the theme's switch.
//
// The font goes with the theme like the shapes (decided 15/10/2026; ui/fonts.ts draws it), ViewLok's own in the same
// record. The interface's size is the account's per kind of device (lib/deviceKind.ts), whatever ViewLok follows:
// this device takes its kind's (Affichage sets it), and a size chosen here before becomes its kind's.
//
// Without a shared look (or while it is out of reach), the language and the sizes are kept in ViewLok's own record
// (decided 09/12/2026 for the public version: « sur le compte »).

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { brickSharedLook } from '@/bricks/installed';
import { parseLangChoice, type LangChoice, type LookChange, type SharedLook } from './sharedLook';
import { displayPreferencesApi } from './jellyfin/displayPreferences';
import { jellyfin } from './jellyfin';
import { useSession } from './session';
import { onSiteBrand, siteAccent, siteBrandName } from './siteBrand';
import { persistentStore } from './storage';
import { ownLookBody, ownLookFromPrefs, THEME_PREFS_CLIENT, THEME_PREFS_ID, type OwnLook } from './themePrefs';
import { applyShape, applyTheme, DEFAULT_SHAPE, defaultTheme, parseShape, parseTheme, sameShape, sameTheme, type Shape, type ThemeChoice } from '@/ui/theme';
import { installWebStyles } from '@/ui/webStyles';
import { currentLang, deviceLang, setLang } from '@/i18n';
import { installFonts, loadFont, parseFont, type FontId } from '@/ui/fonts';
import { deviceKind } from './deviceKind';
import { setUiScaleChoice } from './uiScale';
import { readUiScaleChoice, type UiScaleChoice } from './uiScaleRules';

const LOCAL_KEY = 'lokview.theme';
const LOCAL_SHAPE_KEY = 'lokview.shape';
const LOCAL_LANG_KEY = 'lokview.lang';
const LOCAL_FONT_KEY = 'lokview.font';

export type { LangChoice } from './sharedLook';

/** The shared look, if a brick keeps one: read, or changed; null when there is none, or out of reach. */
const readLook = (own: ThemeChoice | null): Promise<SharedLook | null> => brickSharedLook()?.read(own) ?? Promise.resolve(null);
const changeLook = (c: LookChange): Promise<SharedLook | null> => brickSharedLook()?.change(c) ?? Promise.resolve(null);

const NO_OWN: OwnLook = { theme: null, shape: null, font: null, lang: null, sizes: {} };

function readLocal(): ThemeChoice | null {
  try {
    return parseTheme(JSON.parse(persistentStore.get(LOCAL_KEY) ?? 'null'));
  } catch {
    return null;
  }
}

function readLocalShape(): Shape | null {
  try {
    return parseShape(JSON.parse(persistentStore.get(LOCAL_SHAPE_KEY) ?? 'null'));
  } catch {
    return null;
  }
}

function readLocalFont(): FontId | null {
  return parseFont(persistentStore.get(LOCAL_FONT_KEY));
}

function readLocalLang(): LangChoice | null {
  return parseLangChoice(persistentStore.get(LOCAL_LANG_KEY));
}

/** Shows a language choice; whether the words change. */
function showLang(choice: LangChoice | null): boolean {
  const next = !choice || choice === 'auto' ? deviceLang() : choice;
  const changed = next !== currentLang();
  setLang(next);
  return changed;
}

function show(choice: ThemeChoice | null): void {
  applyTheme(choice);
  installWebStyles();
}

/** Before anything is drawn: the theme and shapes last used on this device. */
export function applySavedTheme(): void {
  show(readLocal());
  applyShape(readLocalShape());
  showLang(readLocalLang());
  installFonts();
}

export type ThemeSave = 'saving' | 'saved' | 'failed' | null;

/** A theme, shapes, or both, as chosen. */
type Choice = { theme?: ThemeChoice; shape?: Shape; font?: FontId };

interface Ctx {
  theme: ThemeChoice;
  /** Changes with each new theme: the key of what must be drawn again. */
  version: number;
  setTheme(choice: ThemeChoice): void;
  /** Corners and buttons, shared like the theme. */
  shape: Shape;
  setShape(s: Shape): void;
  /** How the last choice went on the account. */
  save: ThemeSave;
  /** Where the member stands with the shared look; null: none, or out of reach (ViewLok's own shows). */
  look: SharedLook | null;
  /** ViewLok's own theme and shapes. */
  ownTheme: ThemeChoice;
  ownShape: Shape;
  /** The account's language ('auto': the device's), for every app sharing the look. */
  lang: LangChoice;
  setLanguage(c: LangChoice): void;
  /** The interface's font, shared like the theme; ViewLok's own. */
  font: FontId;
  setFont(f: FontId): void;
  ownFont: FontId;
  /** The interface's size for this kind of device: the account's (Affichage). */
  setSize(c: UiScaleChoice): void;
  /** A theme or shapes chosen, waiting for "everywhere or here only?": shown, not saved yet. */
  pending: Choice | null;
  answer(scope: 'everywhere' | 'here'): void;
  /** The question left unanswered: the theme from before comes back. */
  cancelPending(): void;
  setFollows(follows: boolean): void;
  /** The launch notice dealt with; `perApp`: every app gets its own theme back. */
  dealtWithNotice(perApp: boolean): void;
}

const ThemeCtx = createContext<Ctx | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const [theme, setLocal] = useState<ThemeChoice>(() => readLocal() ?? defaultTheme());
  const [shape, setLocalShape] = useState<Shape>(() => readLocalShape() ?? DEFAULT_SHAPE);
  const [version, setVersion] = useState(0);
  const [save, setSave] = useState<ThemeSave>(null);
  const [look, setLook] = useState<SharedLook | null>(null);
  // ViewLok's own record on the account, as read (null: not read yet).
  const [own, setOwn] = useState<OwnLook | null>(null);
  const ownTheme = own?.theme ?? defaultTheme();
  const ownShape = own?.shape ?? DEFAULT_SHAPE;
  const ownFont = own?.font ?? 'system';
  const [lang, setLangState] = useState<LangChoice>(() => readLocalLang() ?? 'auto');
  const [font, setFontState] = useState<FontId>(() => readLocalFont() ?? 'system');
  const [pending, setPending] = useState<{ choice: Choice; before: { theme: ThemeChoice; shape: Shape; font: FontId } } | null>(null);

  const apply = useCallback((choice: ThemeChoice) => {
    show(choice);
    persistentStore.set(LOCAL_KEY, JSON.stringify(choice));
    setLocal(choice);
    setVersion((v) => v + 1);
  }, []);

  const applyShapes = useCallback((s: Shape) => {
    applyShape(s);
    persistentStore.set(LOCAL_SHAPE_KEY, JSON.stringify(s));
    setLocalShape(s);
    setVersion((v) => v + 1);
  }, []);

  const applyLang = useCallback((c: LangChoice) => {
    persistentStore.set(LOCAL_LANG_KEY, c);
    setLangState(c);
    if (showLang(c)) setVersion((v) => v + 1);
  }, []);

  const applyFont = useCallback((f: FontId) => {
    persistentStore.set(LOCAL_FONT_KEY, f);
    setFontState(f);
    // Drawn again once its files are there.
    void loadFont(f).then((ok) => { if (ok) setVersion((v) => v + 1); });
  }, []);

  // The site's brand read anew (lib/siteBrand.ts): its name in the texts, its colour for who never picked a theme, the
  // whole drawn again. A picture alone redraws only where it shows (useSiteBrand).
  useEffect(() => {
    let seen = `${siteBrandName()}|${siteAccent()}`;
    return onSiteBrand(() => {
      const now = `${siteBrandName()}|${siteAccent()}`;
      if (now === seen) return;
      seen = now;
      if (!readLocal()) {
        const next = defaultTheme();
        show(next);
        setLocal(next);
      }
      setVersion((v) => v + 1);
    });
  }, []);

  // This device's font from before, once its files are there (the first frame: the system's).
  useEffect(() => {
    const f = readLocalFont();
    if (f && f !== 'system') void loadFont(f).then((ok) => { if (ok) setVersion((v) => v + 1); });
  }, []);

  /** What shows: the shared theme, shapes and font while ViewLok follows them, else ViewLok's own. */
  const showLook = useCallback((t: ThemeChoice | null, s: Shape | null, f: FontId | null = null) => {
    if (t && !sameTheme(t, readLocal())) apply(t);
    if (s && !sameShape(s, readLocalShape())) applyShapes(s);
    if (f && f !== (readLocalFont() ?? 'system')) applyFont(f);
  }, [apply, applyShapes, applyFont]);

  // The account's choice, made on another device (or in another app sharing the look), wins over this device's (none
  // saved there yet: this device's stays): the shared look while ViewLok follows it, else ViewLok's own.
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    let gone = false;
    displayPreferencesApi.get(jellyfin, THEME_PREFS_ID, userId, THEME_PREFS_CLIENT, controller.signal).then(async (prefs) => {
      const mine = ownLookFromPrefs(prefs);
      const found = await readLook(mine.theme);
      if (gone) return;
      setOwn(mine);
      setLook(found);
      showLook(found?.follows ? found.general : mine.theme, found?.follows ? found.shape : mine.shape, found?.follows ? found.font : mine.font);
      // The account's language: the shared look's, else ViewLok's own; neither: this device's last one stays.
      const lang = found ? found.lang : mine.lang;
      if (lang && lang !== (readLocalLang() ?? 'auto')) applyLang(lang);
    }, () => {});
    return () => {
      gone = true;
      controller.abort();
    };
  }, [userId, showLook, applyLang]);

  /** ViewLok's own record on the account, changed (one record: all written). */
  const saveRecord = useCallback((patch: Partial<OwnLook>) => {
    const next = { ...(own ?? NO_OWN), ...patch };
    setOwn(next);
    if (!userId) return;
    setSave('saving');
    displayPreferencesApi.update(jellyfin, THEME_PREFS_ID, userId, THEME_PREFS_CLIENT, ownLookBody(next))
      .then(() => setSave('saved'), () => setSave('failed'));
  }, [userId, own]);

  /** ViewLok's own theme, shapes and font, on the account (the three written together). */
  const saveOwn = useCallback((c: Choice) => {
    saveRecord({ theme: c.theme ?? ownTheme, shape: c.shape ?? ownShape, font: c.font ?? ownFont });
  }, [saveRecord, ownTheme, ownShape, ownFont]);

  /** A change of the shared look; its answer kept (null: out of reach). */
  const change = useCallback(async (c: LookChange): Promise<SharedLook | null> => {
    setSave('saving');
    const after = await changeLook(c);
    setSave(after ? 'saved' : 'failed');
    if (after) setLook(after);
    return after;
  }, []);

  const choose = useCallback((c: Choice) => {
    if (c.theme) apply(c.theme);
    if (c.shape) applyShapes(c.shape);
    if (c.font) applyFont(c.font);
    if (!look?.follows) {
      saveOwn(c);
      return;
    }
    // The first time, while ViewLok follows the shared look: shown, saved with the answer.
    if (!look.asked) {
      setPending((p) => ({ choice: { ...p?.choice, ...c }, before: p?.before ?? { theme, shape, font } }));
      return;
    }
    // The shared look refused or went away: kept as ViewLok's own, so nothing is lost.
    void change(c).then((after) => { if (!after) saveOwn(c); });
  }, [apply, applyShapes, applyFont, look, theme, shape, font, saveOwn, change]);

  const setTheme = useCallback((choice: ThemeChoice) => choose({ theme: choice }), [choose]);
  const setShape = useCallback((s: Shape) => choose({ shape: s }), [choose]);
  const setFont = useCallback((f: FontId) => choose({ font: f }), [choose]);

  const answer = useCallback((scope: 'everywhere' | 'here') => {
    if (!pending) return;
    const c = pending.choice;
    setPending(null);
    setLook((l) => (l ? { ...l, asked: true } : l));
    if (scope === 'here') {
      // ViewLok keeps what it shows, the theme, the shapes and the font.
      saveOwn({ theme, shape, font });
      void change({ follows: false, asked: true });
    } else {
      void change({ ...c, asked: true }).then((after) => { if (!after) saveOwn(c); });
    }
  }, [pending, theme, shape, font, saveOwn, change]);

  const cancelPending = useCallback(() => {
    if (!pending) return;
    if (pending.choice.theme) apply(pending.before.theme);
    if (pending.choice.shape) applyShapes(pending.before.shape);
    if (pending.choice.font) applyFont(pending.before.font);
    setPending(null);
  }, [pending, apply, applyShapes, applyFont]);

  const setLanguage = useCallback((c: LangChoice) => {
    applyLang(c);
    if (look) void change({ lang: c });
    else saveRecord({ lang: c });
  }, [applyLang, change, look, saveRecord]);

  /** The account's size for this kind of device: the shared look's, else ViewLok's own record. */
  const saveSize = useCallback((size: UiScaleChoice) => {
    const kind = deviceKind();
    if (look) void changeLook({ size: { kind, size } }).then((after) => { if (after) setLook(after); });
    else saveRecord({ sizes: { ...(own?.sizes ?? {}), [kind]: size } });
  }, [look, own, saveRecord]);

  const setSize = useCallback((c: UiScaleChoice) => {
    setUiScaleChoice(c);
    saveSize(c);
  }, [saveSize]);

  // This device in step with the account's size for its kind, once the account is read; a size chosen here before
  // becomes its kind's.
  const accountSizes = look ? look.sizes : own ? own.sizes : null;
  useEffect(() => {
    if (!accountSizes) return;
    const account = accountSizes[deviceKind()];
    const here = readUiScaleChoice();
    if (account === undefined) {
      if (here !== 'auto') saveSize(here);
    } else if (account !== here) setUiScaleChoice(account);
  }, [accountSizes]); // eslint-disable-line react-hooks/exhaustive-deps

  const setFollows = useCallback((follows: boolean) => {
    void change({ follows }).then((after) => {
      if (after) showLook(after.follows ? after.general : ownTheme, after.follows ? after.shape : ownShape, after.follows ? after.font : ownFont);
    });
  }, [change, showLook, ownTheme, ownShape, ownFont]);

  const dealtWithNotice = useCallback((perApp: boolean) => {
    setLook((l) => (l ? { ...l, noticed: true } : l));
    void change(perApp ? { noticed: true, mode: 'per-app' } : { noticed: true }).then((after) => {
      if (after && perApp) showLook(ownTheme, ownShape, ownFont);
    });
  }, [change, showLook, ownTheme, ownShape, ownFont]);

  const value = useMemo(() => ({
    theme, version, setTheme, shape, setShape, lang, setLanguage, font, setFont, ownFont, setSize, save, look, ownTheme, ownShape,
    pending: pending?.choice ?? null, answer, cancelPending, setFollows, dealtWithNotice,
  }), [theme, version, setTheme, shape, setShape, lang, setLanguage, font, setFont, ownFont, setSize, save, look, ownTheme, ownShape, pending, answer,
    cancelPending, setFollows, dealtWithNotice]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export function useTheme(): Ctx {
  const v = useContext(ThemeCtx);
  if (!v) throw new Error('useTheme outside ThemeProvider');
  return v;
}
