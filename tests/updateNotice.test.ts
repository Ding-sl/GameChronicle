import { describe, expect, it } from "vitest";
import type { Progress } from "../src/core/chronicle";
import { noticeSettings, type NoticeSettings } from "../src/core/notices";
import type { Notice, NoticeIo, NoticeProgress } from "../src/io/notifications";
import { MESSAGES } from "../src/ui/i18n";
import { createUpdateNotice } from "../src/ui/updateNotice";

const t = MESSAGES.en;
const backup = { copied: 1, skipped: 0, backupDir: "" };
const ALL_ON: NoticeSettings = { started: true, done: true, failed: true };

type Call = ["show", Notice] | ["update", string, NoticeProgress] | ["hide", string];

/** A notice for Brynja's chronicle; `inView` says whether the window is seen, call by call. */
function setup(settings: NoticeSettings = ALL_ON, inView: boolean | (() => boolean) = false) {
  const calls: Call[] = [];
  const io: NoticeIo = {
    show: async (notice) => void calls.push(["show", notice]),
    update: async (tag, progress) => void calls.push(["update", tag, progress]),
    hide: async (tag) => void calls.push(["hide", tag]),
  };
  const notice = createUpdateNotice({
    io,
    settings,
    t,
    tag: "update-1",
    target: { gameId: "skyrim-se", gameName: "Skyrim", characterId: "0A1B2C3D", partyName: "Brynja" },
    isInView: typeof inView === "function" ? inView : () => inView,
  });
  /** The calls, once the chained ones have run. */
  const sent = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    return calls;
  };
  return { notice, sent };
}

const episode = (number: number, total: number): Progress => ({ step: "episode", number, total });
const done = (written: number, wroteStatus = written > 0): Progress => ({
  step: "done",
  written,
  wroteStatus,
  durationMs: 1000,
  backup,
});

describe("noticeSettings", () => {
  it("turns every notification on until the user turns one off", () => {
    expect(noticeSettings({})).toEqual(ALL_ON);
    expect(noticeSettings({ notifications: { started: false } })).toEqual({ ...ALL_ON, started: false });
  });
});

describe("createUpdateNotice", () => {
  it("shows the start with a bar, moves it, then replaces it with the end", async () => {
    const { notice, sent } = setup();
    notice.progress({ step: "backup" });
    notice.progress(episode(2, 4));
    notice.progress(done(3));
    expect(await sent()).toEqual([
      ["show", { tag: "update-1", title: "Skyrim — Brynja", body: t.notices.started, progress: { value: null, status: t.chronicle.progressBackup } }],
      ["update", "update-1", { value: 0.25, status: t.chronicle.progressEpisode(2, 4) }],
      ["show", { tag: "update-1", title: "Skyrim — Brynja", body: "3 episodes written", progress: undefined }],
    ]);
  });

  it("shows nothing while the window is in view", async () => {
    const { notice, sent } = setup(ALL_ON, true);
    notice.progress({ step: "backup" });
    notice.progress(done(1));
    notice.failed(new Error("x"));
    expect(await sent()).toEqual([]);
  });

  it("takes the start away when the window comes back into view before the end", async () => {
    let inView = false;
    const { notice, sent } = setup(ALL_ON, () => inView);
    notice.progress({ step: "backup" });
    inView = true;
    notice.progress(done(1));
    expect((await sent()).map((c) => c[0])).toEqual(["show", "hide"]);
  });

  it("starts showing the bar once the window goes out of view", async () => {
    let inView = true;
    const { notice, sent } = setup(ALL_ON, () => inView);
    notice.progress({ step: "backup" });
    inView = false;
    notice.progress(episode(1, 2));
    expect((await sent()).map((c) => c[0])).toEqual(["show"]);
  });

  it("shows the start as soon as the window leaves view, between two steps", async () => {
    let inView = true;
    const { notice, sent } = setup(ALL_ON, () => inView);
    notice.refresh();
    notice.progress(episode(3, 4));
    inView = false;
    notice.refresh();
    notice.refresh();
    expect(await sent()).toEqual([
      ["show", expect.objectContaining({ body: t.notices.started, progress: { value: 0.5, status: t.chronicle.progressEpisode(3, 4) } })],
    ]);
  });

  it("says when its update is over, and no longer shows a start afterwards", async () => {
    let ends = 0;
    const calls: string[] = [];
    const notice = createUpdateNotice({
      io: {
        show: async () => void calls.push("show"),
        update: async () => void calls.push("update"),
        hide: async () => void calls.push("hide"),
      },
      settings: { ...ALL_ON, done: false },
      t,
      tag: "update-3",
      target: { gameId: "g", gameName: "G", characterId: "c", partyName: "P" },
      isInView: () => true,
      onEnd: () => ends++,
    });
    notice.progress({ step: "backup" });
    notice.progress(done(1));
    notice.cancelled();
    notice.refresh();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ends).toBe(1);
    expect(calls).toEqual([]);
  });

  it("says when there was nothing new only over a start it showed", async () => {
    const shown = setup();
    shown.notice.progress({ step: "backup" });
    shown.notice.progress(done(0));
    expect((await shown.sent())[1]).toMatchObject(["show", { body: t.notices.upToDate }]);

    const quiet = setup({ ...ALL_ON, started: false });
    quiet.notice.progress({ step: "backup" });
    quiet.notice.progress(done(0));
    expect(await quiet.sent()).toEqual([]);
  });

  it("follows each setting", async () => {
    const noEnd = setup({ ...ALL_ON, done: false });
    noEnd.notice.progress({ step: "backup" });
    noEnd.notice.progress(done(2));
    expect((await noEnd.sent()).map((c) => c[0])).toEqual(["show", "hide"]);

    const endOnly = setup({ ...ALL_ON, started: false });
    endOnly.notice.progress({ step: "backup" });
    endOnly.notice.progress(done(0, true));
    expect(await endOnly.sent()).toEqual([["show", expect.objectContaining({ body: t.notices.statusDone })]]);

    const noFailure = setup({ ...ALL_ON, started: false, failed: false });
    noFailure.notice.failed(new Error("x"));
    expect(await noFailure.sent()).toEqual([]);
  });

  it("tells a failure, and takes a stopped update's notification away", async () => {
    const failed = setup();
    failed.notice.failed(new Error("x"));
    expect((await failed.sent())[0]).toMatchObject(["show", { title: "Skyrim — Brynja" }]);

    const stopped = setup();
    stopped.notice.progress({ step: "backup" });
    stopped.notice.cancelled();
    stopped.notice.progress(done(1));
    expect((await stopped.sent()).map((c) => c[0])).toEqual(["show", "hide"]);
  });

  it("keeps going when Windows refuses a notification", async () => {
    const calls: string[] = [];
    const notice = createUpdateNotice({
      io: {
        show: async () => {
          calls.push("show");
          throw new Error("refused");
        },
        update: async () => void calls.push("update"),
        hide: async () => void calls.push("hide"),
      },
      settings: ALL_ON,
      t,
      tag: "update-2",
      target: { gameId: "g", gameName: "G", characterId: "c", partyName: "P" },
      isInView: () => false,
    });
    notice.progress({ step: "backup" });
    notice.progress(episode(1, 2));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual(["show", "update"]);
  });
});
