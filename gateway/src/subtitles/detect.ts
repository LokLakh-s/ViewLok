// What a subtitle track's text says about it, when the file does not (asked 02/10/2026: about a third of the
// production's tracks carry no language, and many tracks for the deaf are flagged only in their title, or not at
// all). Pure functions over SubRip text, no network:
//   - the language: a non-Latin script when most letters are in it, else the most frequent short words of the
//     languages likely on the server, clearly ahead of the next; null when unsure;
//   - for the deaf and hard of hearing (SDH): enough cues describing sounds ("[DOOR CREAKS]", "(RIRES)") or naming
//     the speaker ("JOHN: ...").

/** ISO 639-2/B codes, as Jellyfin writes them. */
const SCRIPTS: [RegExp, string][] = [
  [/[Ѐ-ӿ]/gu, 'rus'],
  [/[؀-ۿ]/gu, 'ara'],
  [/[֐-׿]/gu, 'heb'],
  [/[Ͱ-Ͽ]/gu, 'gre'],
  [/[가-힯ᄀ-ᇿ]/gu, 'kor'],
  [/[぀-ヿ]/gu, 'jpn'],
  [/[一-鿿]/gu, 'chi'],
  [/[฀-๿]/gu, 'tha'],
];

/** Each language's most frequent short words in dialogue. */
const STOPWORDS: Record<string, string> = {
  fre: "je tu il elle nous vous ils est pas ne de la le les un une des et que qui ce ça c'est j'ai suis mais pour avec dans sur mon ton oui non bien tout rien quoi",
  eng: "i you he she we they it is are was the a an and to of that what this not don't i'm it's my your yes no just do have be with for on all know",
  spa: "yo tú él ella nosotros es está no el la los las un una y que qué de en por para con mi tu sí pero muy todo nada bien eso esto",
  ger: "ich du er sie wir ihr ist nicht das der die und ein eine zu mit auf es was ja nein mein dein aber auch so noch hier sind habe",
  ita: "io tu lui lei noi voi è non il lo la gli le un una e che di per con mi ti sì ma questo quello cosa sono bene tutto niente",
  por: "eu você ele ela nós é está não o a os as um uma e que de do da em para com meu sim mas isso isto tudo nada muito",
  dut: "ik jij je hij zij wij het is niet de een en dat van in op met wat ja nee maar mijn ook hier er zijn heb",
  swe: "jag du han hon vi det är inte en ett och att som på med vad ja nej men min här till har kan",
  dan: "jeg du han hun vi det er ikke en et og at som på med hvad ja nej men min her til har kan",
  pol: "ja ty on ona my jest nie to i w na że co się z do tak ale mój jak tylko już",
  tur: "ben sen o biz bir ve bu ne değil mi da de çok ama için var yok evet hayır",
  rum: "eu tu el ea noi este nu și în de la că ce un o pe cu da dar mai foarte",
};

const WORD_SETS: [string, Set<string>][] = Object.entries(STOPWORDS).map(([lang, words]) => [lang, new Set(words.split(' '))]);

/** The cues' text: SubRip's numbers and times out, markup out, one cue per entry. */
export function cueTexts(srt: string): string[] {
  return srt.replace(/\r/g, '').split(/\n\s*\n/)
    .map((block) => block.split('\n').filter((l) => !/^\d+$/.test(l.trim()) && !/-->/.test(l)).join('\n'))
    .map((t) => t.replace(/<[^>]*>/g, '').replace(/\{[^}]*\}/g, '').trim())
    .filter((t) => t.length > 0);
}

/** The language of the text (ISO 639-2/B), or null when unsure. */
export function detectLanguage(cues: string[]): string | null {
  const text = cues.slice(0, 600).join('\n');
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  if (letters < 40) return null;
  for (const [re, lang] of SCRIPTS) {
    const n = (text.match(re) ?? []).length;
    if (n / letters > 0.5) return lang === 'rus' && /[іїєґ]/u.test(text) ? 'ukr' : lang;
  }
  const counts = new Map<string, number>();
  for (const word of text.toLowerCase().replace(/[’`]/g, "'").split(/[^\p{L}']+/u)) {
    if (!word) continue;
    for (const [lang, set] of WORD_SETS) if (set.has(word)) counts.set(lang, (counts.get(lang) ?? 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const [first, second] = ranked;
  if (!first || first[1] < 12) return null;
  return !second || first[1] >= second[1] * 1.5 ? first[0] : null;
}

// A sound described ("[DOOR CREAKS]", "(sighs)", "(RIRES)"), or a speaker named at the start ("JOHN: ...").
const SOUND = /\[[^\]\n]{2,40}\]|\((?:[A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ' -]{1,38}|[a-zà-öø-ÿ][a-zà-öø-ÿ' -]{1,38})\)/u;
const SPEAKER = /^(?:- ?)?[A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ' .-]{1,24}:\s/mu;

/** Whether the text is for the deaf and hard of hearing: at least 8 % of its cues (and 5) describe sounds or name the speaker. */
export function looksHearingImpaired(cues: string[]): boolean {
  const sample = cues.slice(0, 600);
  const hits = sample.filter((c) => SOUND.test(c) || SPEAKER.test(c)).length;
  return hits >= 5 && hits / sample.length >= 0.08;
}
