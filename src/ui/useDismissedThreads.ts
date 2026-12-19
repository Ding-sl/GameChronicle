import { useCallback, useMemo, useRef, useState } from "react";
import type { Io } from "../core/io";
import { changeDismissed, settledDismissed } from "../core/store";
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
}

/** Holds the threads removed from "Statut"; every change is made to the stored list too. */
export function useDismissedThreads(
  io: Io,
  gameId: string,
  characterId: string,
  onError: (error: unknown) => void,
): DismissedControls {
  const [list, setList] = useState<DismissedThread[]>([]);
  const current = useRef<DismissedThread[]>([]);

  const load = useCallback((next: DismissedThread[]) => {
    current.current = next;
    setList(next);
  }, []);

  const reload = useCallback(async () => {
    const before = current.current;
    try {
      const stored = await settledDismissed(io, gameId, characterId);
      // Changed while it was being read: what was read is already old, and that change reloads too.
      if (current.current === before) load(stored);
    } catch (error) {
      onError(error);
    }
  }, [io, gameId, characterId, load, onError]);

  const commit = useCallback(
    (change: (list: DismissedThread[]) => DismissedThread[]) => {
      load(change(current.current));
      // Then what is really stored: a change that could not be saved must not look made.
      void changeDismissed(io, gameId, characterId, change).catch(onError).then(reload);
    },
    [io, gameId, characterId, load, reload, onError],
  );

  const restore = useCallback(
    (text: string) => {
      const now = new Date();
      commit((stored) => restoreThread(stored, text, now));
    },
    [commit],
  );

  return useMemo(
    () => ({
      list,
      load,
      reload,
      dismiss: (thread, isByTask) => {
        const now = new Date();
        commit((stored) => dismissThread(stored, thread, isByTask, now));
      },
      restore,
      restoreByTask: (text) => {
        if (findDismissed(current.current, text)?.isByTask) restore(text);
      },
    }),
    [list, load, reload, restore, commit],
  );
}
