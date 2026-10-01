// The administrator's announcement, as JellyCrowd's header shows it (Web/header.js): an
// icon in the bar, tinted for a warning or an alert, with a red dot while the member has
// not opened this announcement yet (the text last opened is kept on the device), and a
// panel with the text and the polls. The text is light markdown (renderAnnouncementMarkdown):
// [text](url) links (http, https, mailto), **bold**, __underline__, *italic* or _italic_,
// ~~struck~~, "- " or "* " list items, line breaks. Turned here into styled runs.

import { htmlRuns, type Run } from './markup';
import type { Announcement } from './settings';

export type AnnouncementBlock = { kind: 'line'; runs: Run[] } | { kind: 'list'; items: Run[][] };

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** header.js, mdEmphasis: on escaped text, links already set aside. */
function emphasis(s: string): string {
  return s
    .replace(/~~(.+?)~~/g, '<s>$1</s>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.+?)__/g, '<u>$1</u>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/_(.+?)_/g, '<em>$1</em>');
}

/** One line of the announcement as runs (header.js, mdInline). */
export function inlineRuns(line: string): Run[] {
  const links: string[] = [];
  let s = escape(line).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label: string, url: string) => {
    if (!/^(https?:\/\/|mailto:)/i.test(url)) return m;
    links.push(`<a href="${url.replace(/"/g, '%22')}">${emphasis(label)}</a>`);
    return `@@LVLINK${links.length - 1}@@`;
  });
  s = emphasis(s).replace(/@@LVLINK(\d+)@@/g, (_m, i: string) => links[Number(i)] ?? '');
  return htmlRuns(s, { mailto: true });
}

/** The announcement as lines and lists (header.js, renderAnnouncementMarkdown). */
export function announcementBlocks(text: string): AnnouncementBlock[] {
  const blocks: AnnouncementBlock[] = [];
  let list: Run[][] | null = null;
  for (const line of text.split(/\r?\n/)) {
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      (list ??= []).push(inlineRuns(bullet[1]!));
      continue;
    }
    if (list) {
      blocks.push({ kind: 'list', items: list });
      list = null;
    }
    blocks.push({ kind: 'line', runs: inlineRuns(line) });
  }
  if (list) blocks.push({ kind: 'list', items: list });
  return blocks;
}

/** Where the last opened announcement is kept (per device, as header.js keeps it). */
export const SEEN_ANNOUNCEMENT_KEY = 'lokview.announcementSeen';

/** Whether this announcement is new to the member: not the one they last opened. */
export const isNewAnnouncement = (a: Announcement | null, seen: string | null) => !!a && a.text.trim() !== (seen ?? '');
