import { useCallback, useMemo, useRef, useState } from "react";
import type { Io } from "../core/io";
import { loadDismissed, saveDismissed } from "../core/store";
import { dismissThread, findDismissed, restoreThread, type DismissedThread, type Thread } from "../core/threads";

export interface DismissedControls {
  list: DismissedThread[];
  /** Replaces the list without saving (initial load). */
  load: (list: DismissedThread[]) => void;
  /** Reads the list again: an update may have changed it. */
  reload: () => Promise<void>;
  /** `isByTask`: its task was ticked off. */
  dismiss: (thread: Thread, isByTask?: boolean) => void;
  restore: (text: string) => void;
  /** Its task was reopened: puts back a thread that ticking it off had removed. */
  restoreByTask: (text: string) => void;
  /** Resolves once every change is on disk. */
  saved: () => Promise<void>;
}

/** Holds the threads removed from "Statut" and saves every change, one after the other. */
export function useDismissedThreads(
  io: Io,
  gameId: string,
  characterId: string,
  onError: (error: unknown) => void,
): DismissedControls {
  const [list, setList] = useState<DismissedThread[]>([]);
  const current = useRef<DismissedThread[]>([]);
  const saving = useRef<Promise<void>>(Promise.resolve());

  const load = useCallback((next: DismissedThread[]) => {
    current.current = next;
    setList(next);
  }, []);

  const saved = useCallback(() => saving.current, []);

  const reload = useCallback(async () => {
    await saving.current;
    const before = current.current;
    try {
      const stored = await loadDismissed(io, gameId, characterId);
      // Changed while it was being read: what was read is already old.
      if (current.current === before) load(stored);
    } catch (error) {
      onError(error);
    }
  }, [io, gameId, characterId, load, onError]);

  const commit = useCallback(
    (next: DismissedThread[]) => {
      load(next);
      saving.current = saving.current.then(() => saveDismissed(io, gameId, characterId, next)).catch(onError);
    },
    [io, gameId, characterId, load, onError],
  );

  return useMemo(
    () => ({
      list,
      load,
      reload,
      saved,
      dismiss: (thread, isByTask) => commit(dismissThread(current.current, thread, isByTask)),
      restore: (text) => commit(restoreThread(current.current, text)),
      restoreByTask: (text) => {
        if (findDismissed(current.current, text)?.isByTask) commit(restoreThread(current.current, text));
      },
    }),
    [list, load, reload, saved, commit],
  );
}
