import { useEffect, useRef, useState } from "react";
import { testWriter, type Check } from "../core/diagnostics";
import type { Io } from "../core/io";
import { isServer, type Writer } from "../core/services";
import { CheckLine } from "./CheckLine";
import { Found } from "./Highlighted";
import { useI18n } from "./i18n/context";

interface Props {
  io: Io;
  /** Service and model the message is sent to; its model or address is empty when not entered yet. */
  writer: Writer;
  /** An update is running: the writing service is already at work. */
  isBusy: boolean;
  /** Called when the service answered. */
  onAnswer?: () => void;
}

/** "Tester la connexion": one short message to the writing service, and how it went. */
export function ConnectionTest({ io, writer, isBusy, onAnswer }: Props) {
  const { t } = useI18n();
  const [check, setCheck] = useState<Check | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const url = isServer(writer) ? writer.url : "";

  // Leaving the screen, or choosing another service or model, makes a pending answer pointless.
  useEffect(() => {
    setCheck(null);
    return () => controller.current?.abort();
  }, [writer.service, writer.model, url]);

  const isLocked = isTesting || isBusy || !writer.model || (isServer(writer) && !url);
  const test = async () => {
    if (isLocked) return;
    const abort = new AbortController();
    controller.current = abort;
    setIsTesting(true);
    setCheck(null);
    try {
      const result = await testWriter(io, writer, abort.signal);
      if (abort.signal.aborted) return;
      setCheck(result);
      if (result.status === "ok") onAnswer?.();
    } catch (error) {
      // testWriter rejects only when aborted: there is no one left to tell.
      if (!abort.signal.aborted) throw error;
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="connection-test">
      {/* aria-disabled rather than disabled: the button keeps the focus while it works. */}
      <button type="button" className="ghost" aria-disabled={isLocked} onClick={test}>
        <Found text={t.diagnostics.testConnection} />
      </button>
      <div role="status">
        {isTesting && <p className="muted">{t.diagnostics.testing}</p>}
        {!isTesting && isBusy && <p className="muted">{t.diagnostics.busy}</p>}
        {check && <CheckLine check={check} />}
      </div>
    </div>
  );
}
