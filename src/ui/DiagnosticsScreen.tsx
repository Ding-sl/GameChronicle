import { useEffect, useRef, useState } from "react";
import {
  APP_SECTION,
  checkService,
  countByStatus,
  runDiagnostics,
  SERVICE_SECTION,
  type CheckInfo,
  type Section,
} from "../core/diagnostics";
import { diagnosticsReport } from "../core/diagnosticsReport";
import { createGames } from "../core/games";
import type { Io } from "../core/io";
import type { Language } from "../core/language";
import { resolveWriter, writerName } from "../core/services";
import type { AppConfig } from "../core/store";
import type { GameModule } from "../core/types";
import { CheckLine } from "./CheckLine";
import { errorText } from "./i18n";
import { useI18n } from "./i18n/context";

/** Signs Claude Code in; the user runs it themselves, the app never opens a terminal. */
const SIGN_IN_COMMAND = "claude auth login";

interface Props {
  io: Io;
  config: AppConfig;
  games: GameModule[];
  /** Ids of the enabled games. */
  enabled: string[];
  writingLanguage: Language;
  /** An update is running: the writing service is already at work. */
  isBusy: boolean;
  /** Opens the settings at the writing service. */
  onChooseModel: () => void;
  onOpenGameSettings: (game: GameModule) => void;
  onClose: () => void;
}

type Fix = "signIn" | "model" | "service" | "gameSettings";

/** What the user can do about a finding, beyond what its sentence says. */
function fixFor(info: CheckInfo): Fix | null {
  switch (info.code) {
    case "claudeFailed":
      if (info.cause === "signedOut") return "signIn";
      return info.cause === "unknownModel" ? "model" : null;
    case "serverFailed":
      return "service";
    case "folderMissing":
    case "noPartie":
      return "gameSettings";
    default:
      return null;
  }
}

/** Checks on demand that the writing service, the app's files and the enabled games work. */
export function DiagnosticsScreen({
  io,
  config,
  games,
  enabled,
  writingLanguage,
  isBusy,
  onChooseModel,
  onOpenGameSettings,
  onClose,
}: Props) {
  const { language, t } = useI18n();
  const [sections, setSections] = useState<Section[]>([]);
  /** Section being checked; null when nothing runs. */
  const [runningId, setRunningId] = useState<string | null>(null);
  const [isComplete, setIsComplete] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // Announce the new screen and start keyboard navigation from its top.
  useEffect(() => heading.current?.focus(), []);
  useEffect(() => () => controller.current?.abort(), []);

  const writer = resolveWriter(config);
  const isLocked = runningId !== null || isBusy;
  const gameOf = (id: string) => games.find((g) => g.id === id);
  const titleOf = (id: string) => {
    if (id === SERVICE_SECTION) return writerName(writer);
    return id === APP_SECTION ? t.diagnostics.app : (gameOf(id)?.name ?? id);
  };

  const start = (id: string) => {
    setRunningId(id);
    setStatus(t.diagnostics.checking(titleOf(id)));
  };
  const summarize = (done: Section[]) =>
    setStatus(t.diagnostics.done(countByStatus(done, "problem"), countByStatus(done, "warning")));

  /** Runs `check` unless something already runs; an error ends it, leaving the screen silences it. */
  const guarded = async (check: (signal: AbortSignal) => Promise<void>) => {
    if (isLocked) return;
    const abort = new AbortController();
    controller.current = abort;
    setError(null);
    try {
      await check(abort.signal);
    } catch (e) {
      if (abort.signal.aborted) return;
      setError(errorText(t, e));
      setStatus("");
    } finally {
      if (!abort.signal.aborted) setRunningId(null);
    }
  };

  const run = () =>
    guarded(async (signal) => {
      const done: Section[] = [];
      setSections([]);
      setIsComplete(false);
      await runDiagnostics(io, {
        writer,
        games: createGames(io, config, language),
        enabled,
        language: writingLanguage,
        signal,
        onStart: start,
        onSection: (section) => {
          done.push(section);
          setSections([...done]);
        },
      });
      setIsComplete(true);
      summarize(done);
    });

  const testConnection = () =>
    guarded(async (signal) => {
      start(SERVICE_SECTION);
      const service = await checkService(io, writer, signal);
      const next = sections.map((s) => (s.id === SERVICE_SECTION ? service : s));
      setSections(next);
      summarize(next);
    });

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(done);
    } catch {
      setStatus(t.diagnostics.copyFailed);
    }
  };
  const copyReport = () =>
    copy(
      diagnosticsReport(sections, {
        appVersion: io.appVersion ?? "?",
        date: new Date(),
        uiLanguage: language,
        writingLanguage,
        writer,
        homeDir: io.homeDir,
      }),
      t.diagnostics.reportCopied,
    );

  const fixButton = (fix: Fix, sectionId: string) => {
    if (fix === "signIn") {
      return (
        <button key={fix} className="ghost" onClick={() => copy(SIGN_IN_COMMAND, t.diagnostics.commandCopied)}>
          {t.diagnostics.copyCommand}
        </button>
      );
    }
    if (fix === "model" || fix === "service") {
      const label = fix === "model" ? t.diagnostics.chooseModel : t.diagnostics.setUpService;
      return <button key={fix} className="ghost" onClick={onChooseModel}>{label}</button>;
    }
    const game = gameOf(sectionId);
    return game && (
      <button
        key={fix}
        className="ghost"
        aria-label={t.games.settingsAria(game.name)}
        onClick={() => onOpenGameSettings(game)}
      >
        {t.characters.gameSettings}
      </button>
    );
  };

  return (
    <section className="settings diagnostics">
      <h1 ref={heading} tabIndex={-1}>{t.diagnostics.title}</h1>
      <p className="muted">{t.diagnostics.intro}</p>
      <div className="actions">
        {/* aria-disabled rather than disabled: the button keeps the focus while it works. */}
        <button aria-disabled={isLocked} onClick={run}>
          {isComplete ? t.diagnostics.runAgain : t.diagnostics.run}
        </button>
        {isComplete && (
          <button className="ghost" aria-describedby="report-help" onClick={copyReport}>
            {t.diagnostics.copyReport}
          </button>
        )}
        <button className="ghost" onClick={onClose}>{t.common.close}</button>
      </div>
      {isComplete && <p className="muted" id="report-help">{t.diagnostics.reportHelp}</p>}
      <p className="status" role="status">{isBusy && runningId === null ? t.diagnostics.busy : status}</p>
      {error && <p className="error" role="alert">{error}</p>}

      {sections.map(({ id, checks }) => {
        const fixes = new Set(checks.map((c) => fixFor(c.info)).filter((f): f is Fix => f !== null));
        const isService = id === SERVICE_SECTION;
        return (
          <section key={id} className="card" aria-labelledby={`diagnostics-${id}`}>
            <h2 id={`diagnostics-${id}`}>{titleOf(id)}</h2>
            <ul className="checks">
              {checks.map((check, i) => <li key={i}><CheckLine check={check} /></li>)}
            </ul>
            {(isService || fixes.size > 0) && (
              <div className="actions">
                {isService && (
                  <button className="ghost" aria-disabled={isLocked} onClick={testConnection}>
                    {t.diagnostics.testConnection}
                  </button>
                )}
                {[...fixes].map((fix) => fixButton(fix, id))}
              </div>
            )}
          </section>
        );
      })}
    </section>
  );
}
