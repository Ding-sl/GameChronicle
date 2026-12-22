import { Undo2, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { LEGACY_WRITING_LANGUAGE, type Language } from "../core/language";
import type { StoredStatus } from "../core/store";
import { dismissedThreads, visibleThreads, type Thread } from "../core/threads";
import { useI18n } from "./i18n/context";
import { IconButton } from "./IconButton";
import type { DismissedControls } from "./useDismissedThreads";

interface Props {
  status: StoredStatus | undefined;
  dismissed: DismissedControls;
  isInTodos: (thread: string) => boolean;
  onAddTodo: (thread: string) => void;
  announce: (message: string) => void;
}

/**
 * "Statut": where the player stands and the open threads, each of which can be copied to the
 * tasks or removed; the removed ones are folded below, to be put back. The focused button
 * leaves with its line: the focus then goes to the next line of the same list.
 */
export function StatusCard({ status, dismissed, isInTodos, onAddTodo, announce }: Props) {
  const { t } = useI18n();
  const scope = useId();
  const card = useRef<HTMLElement>(null);
  const summary = useRef<HTMLElement>(null);
  /** Where the focus goes once the line the player acted on has left its list. */
  const focusNext = useRef<(() => HTMLElement | null) | null>(null);

  useEffect(() => {
    focusNext.current?.()?.focus();
    focusNext.current = null;
  });

  if (!status) {
    return (
      <article className="card where-now">
        <h2>{t.chronicle.whereNow}</h2>
        <p className="muted">{t.chronicle.notWritten}</p>
      </article>
    );
  }

  const languageOf = ({ language }: { language?: Language }) => language ?? LEGACY_WRITING_LANGUAGE;
  const threads = visibleThreads(status, dismissed.list);
  const removed = dismissedThreads(dismissed.list);
  const removeId = (index: number) => `${scope}-remove-${index}`;
  const restoreId = (index: number) => `${scope}-restore-${index}`;

  const remove = (thread: Thread, index: number) => {
    const next = Math.min(index, threads.length - 2);
    focusNext.current = () => (next >= 0 ? document.getElementById(removeId(next)) : summary.current);
    dismissed.dismiss(thread);
    announce(t.chronicle.threadRemoved(thread.text));
  };
  const restore = (thread: string, index: number) => {
    const next = Math.min(index, removed.length - 2);
    // No other to put back: the focus follows this one, to the button that removes it.
    focusNext.current = () =>
      next >= 0
        ? document.getElementById(restoreId(next))
        : ([...(card.current?.querySelectorAll("button") ?? [])].find(
            (button) => button.getAttribute("aria-label") === t.chronicle.removeThreadAria(thread),
          ) ?? null);
    dismissed.restore(thread);
    announce(t.chronicle.threadRestored(thread));
  };

  return (
    <article className="card where-now" ref={card}>
      <h2>{t.chronicle.whereNow}</h2>
      <p lang={languageOf(status)}>{status.whereNow}</p>
      {threads.length > 0 && (
        <ul>
          {threads.map((thread, i) => {
            const { text } = thread;
            const isAdded = isInTodos(text);
            return (
              <li key={text}>
                <span lang={languageOf(thread)}>{text}</span>{" "}
                <span className="thread-actions">
                  {/* aria-disabled rather than disabled: the focused button must not lose focus. */}
                  <button
                    className="link thread-add"
                    aria-disabled={isAdded}
                    aria-label={isAdded ? t.chronicle.threadAddedAria(text) : t.chronicle.addThreadAria(text)}
                    onClick={() => {
                      if (!isAdded) onAddTodo(text);
                    }}
                  >
                    {isAdded ? t.chronicle.threadAdded : t.chronicle.addThread}
                  </button>
                  <IconButton
                    id={removeId(i)}
                    icon={X}
                    label={t.chronicle.removeThread}
                    name={t.chronicle.removeThreadAria(text)}
                    onClick={() => remove(thread, i)}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {removed.length > 0 && (
        <details className="threads-removed">
          <summary ref={summary}>{t.chronicle.removedThreads(removed.length)}</summary>
          <ul>
            {removed.map(({ text, language }, i) => (
              <li key={text}>
                <span lang={languageOf({ language })}>{text}</span>{" "}
                <IconButton
                  id={restoreId(i)}
                  icon={Undo2}
                  label={t.chronicle.restoreThread}
                  name={t.chronicle.restoreThreadAria(text)}
                  onClick={() => restore(text, i)}
                />
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
