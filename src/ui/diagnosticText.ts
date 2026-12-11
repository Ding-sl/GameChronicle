import type { CheckInfo } from "../core/diagnostics";
import { AppError, errorDetail } from "../core/errors";
import type { Language } from "../core/language";
import type { Warning } from "../core/warnings";
import { errorText, formatDateTime, formatElapsed, type Messages } from "./i18n";

/** Failures listed under a check; a broken folder can fail once per file. */
const MAX_DETAILS = 20;

/** What a check found, as a sentence in the interface language. */
export function checkText(t: Messages, language: Language, info: CheckInfo): string {
  const texts = t.diagnostics.checks;
  switch (info.code) {
    case "claudeInstalled":
      return texts.claudeInstalled(info.version);
    case "claudeMissing":
      return texts.claudeMissing;
    case "claudeAnswers":
      return texts.claudeAnswers(info.model, formatElapsed(info.durationMs, t));
    case "claudeNoAnswer":
      return texts.claudeNoAnswer(info.seconds);
    case "claudeFailed":
      if (!info.cause) return texts.claudeFailed;
      return info.cause === "unknownModel"
        ? texts.claudeCauses.unknownModel(info.model)
        : texts.claudeCauses[info.cause];
    case "serverAnswers":
      return texts.serverAnswers(info.server, info.model, formatElapsed(info.durationMs, t));
    case "serverNoAnswer":
      return texts.serverNoAnswer(info.server, info.seconds);
    case "serverFailed":
      return errorText(t, info.error);
    case "appFiles":
      return texts.appFiles(info.count);
    case "appFileUnreadable":
      return texts.appFileUnreadable(info.path);
    case "folderFound":
      return texts.folderFound(info.label[language], info.path);
    case "folderMissing":
      return info.path === null
        ? texts.folderNotDetected(info.label[language])
        : texts.folderMissing(info.label[language], info.path);
    case "backupLatest":
      return texts.backupLatest(formatDateTime(info.dateMs, language));
    case "backupNone":
      return texts.backupNone;
    case "noPartie":
      return texts.noPartie;
    case "partieRead":
      return texts.partieRead(info.name, info.saves, info.episodes);
    case "partieUnreadable":
      return texts.partieUnreadable(errorText(t, info.error));
    case "partlyRead":
      return texts.areas[info.area];
    case "checkFailed":
      return texts.checkFailed(errorText(t, info.error));
  }
}

const warningText = ({ message, subject, error }: Warning) =>
  `${message}${subject ? `: ${subject}` : ""} (${errorDetail(error)})`;

/** The technical side of a check (English, as the errors come), when it has one. */
export function checkDetails(info: CheckInfo): string[] {
  switch (info.code) {
    case "claudeMissing":
    case "claudeFailed":
    case "appFileUnreadable":
      return info.detail ? [info.detail] : [];
    case "serverFailed":
      return info.error instanceof AppError && "detail" in info.error.info ? [info.error.info.detail] : [];
    case "partlyRead":
      return [...new Set(info.warnings.map(warningText))].slice(0, MAX_DETAILS);
    default:
      return [];
  }
}
