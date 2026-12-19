import type { Progress } from "../core/chronicle";
import { formatElapsed, type Messages } from "./i18n";

/** What an update is doing, or what it did, in a sentence. */
export function progressLabel(p: Progress, t: Messages): string {
  switch (p.step) {
    case "backup":
      return t.chronicle.progressBackup;
    case "episode":
      return t.chronicle.progressEpisode(p.number, p.total);
    case "chapter":
      return t.chronicle.progressChapter(p.number);
    case "status":
      return t.chronicle.progressStatus;
    case "postponed":
      return t.chronicle.progressPostponed(p.backup.copied);
    case "done":
      // No copy of the saves: the player corrected an episode.
      if (!p.backup) {
        return p.wroteStatus ? t.chronicle.progressCorrectionDone(formatElapsed(p.durationMs, t)) : t.chronicle.correctionSaved;
      }
      if (p.written > 0) return t.chronicle.progressDone(p.written, p.backup.copied, formatElapsed(p.durationMs, t));
      if (p.wroteStatus) return t.chronicle.progressStatusDone(p.backup.copied, formatElapsed(p.durationMs, t));
      return t.chronicle.progressUpToDate(p.backup.copied);
  }
}
