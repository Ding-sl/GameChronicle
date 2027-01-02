import { groupChapters } from "../core/chapters";
import type { ChronicleView, EpisodeView } from "../core/chronicle";
import type { Language } from "../core/language";
import { visibleThreads } from "../core/threads";
import { episodePlaytimeSec } from "../core/timeline";
import { formatDate, formatDateTime, formatDuration, type Messages } from "./i18n";

/** Quotes a note line by line, so a note on several lines stays in its block. */
const quote = (text: string) => text.trim().split(/\r?\n/).map((line) => `> ${line}`).join("\n");

function episodeBlock(ep: EpisodeView, note: string | undefined, level: string, t: Messages, language: Language): string {
  const playtimeSec = episodePlaytimeSec(ep);
  const meta = [
    formatDate(ep.endRealMs, language),
    ...(playtimeSec !== undefined ? [t.episode.playtime(formatDuration(playtimeSec, t))] : []),
    ...(ep.levelStart !== undefined && ep.levelEnd !== undefined ? [t.episode.levels(ep.levelStart, ep.levelEnd)] : []),
    ...(ep.locations.length > 0 ? [ep.locations.join(" → ")] : []),
  ].join(" · ");
  return [
    `${level} ${t.todos.episodeOption(ep.number, ep.text?.title ?? t.chronicle.untitledInline)}`,
    `_${meta}_`,
    ep.text?.summary ?? "",
    note?.trim() ? quote(`**${t.exportFile.note}** ${note.trim()}`) : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * The chronicle as a Markdown document, in reading order (oldest first): "Statut",
 * then the episodes, under their chapters once there are two. Notes are quoted and marked
 * as the player's.
 */
export function chronicleMarkdown(view: ChronicleView, gameName: string, t: Messages, language: Language): string {
  const { character, chronicle, notes } = view;
  const parts = [
    `# ${t.exportFile.title(character.name, gameName)}`,
    `_${t.exportFile.exportedOn(formatDateTime(Date.now(), language))}_`,
  ];
  if (chronicle.status) {
    parts.push(`## ${t.chronicle.whereNow}`, chronicle.status.whereNow);
    const threads = visibleThreads(chronicle.status, view.dismissed);
    if (threads.length > 0) parts.push(threads.map(({ text }) => `- ${text}`).join("\n"));
  }
  const chapters = groupChapters(view.episodes);
  if (chapters.length > 1) {
    for (const chapter of chapters) {
      const text = chronicle.chapters?.[chapter.number];
      const first = chapter.episodes[0].number;
      const last = chapter.episodes[chapter.episodes.length - 1].number;
      parts.push(
        `## ${text ? t.chapters.titled(chapter.number, text.title) : t.chapters.number(chapter.number)}`,
        `_${t.chapters.range(first, last)}_`,
      );
      if (text) parts.push(text.summary);
      for (const ep of chapter.episodes) parts.push(episodeBlock(ep, notes[ep.id], "###", t, language));
    }
  } else {
    parts.push(`## ${t.chronicle.episodes}`);
    for (const ep of view.episodes) parts.push(episodeBlock(ep, notes[ep.id], "###", t, language));
  }
  return `${parts.join("\n\n")}\n`;
}

/** File name offered in the "Save as" dialog. */
export const exportFileName = (characterName: string) => `${characterName.trim() || "chronicle"}.md`;
