/**
 * Starfield (Bethesda Game Studios, 2023). Saves remember every line of dialogue said and the
 * state of every quest; the game's own files give their texts. One partie per character, through
 * every universe. See docs/starfield.md.
 */
import { AppError } from "../../errors";
import { joinPath, type DirEntry, type Io } from "../../io";
import { FALLBACK_LANGUAGE, type Language } from "../../language";
import { canonicalChain, splitSessions } from "../../timeline";
import type { BackupReport, CharacterData, CharacterSummary, DialogueEntry, GameModule, ProgressItem, Quest, SaveInfo } from "../../types";
import { warn } from "../../warnings";
import { readCachedSaves } from "../bethesda/saveCache";
import { copySave } from "../copySave";
import { findSteamGame } from "../steam";
import { STARFIELD_COVERAGE } from "./coverage";
import { GameTexts } from "./gameTexts";
import { addTo } from "./lists";
import { HEADER_READ_BYTES, parseSaveName, readHeader, type SaveName } from "./saveFile";
import { readJournalState, readSaidLines, type JournalState, type PartlyRead, type SaidLines } from "./saveState";
import { defaultSettings, settingFields, STARFIELD_ID, type StarfieldSettings } from "./settings";
import { dialogueBySave, findDialogue, findJournal, findPassages, progressBySave, questsOf, type Reading, type ReadSave } from "./story";

export { STARFIELD_ID };

const STEAM_APP_ID = "1716740";
const STEAM_FOLDER = "Starfield";
const EXE = "Starfield.exe";
const DATA_FOLDER = "Data";
const PROBE = [DATA_FOLDER, "Starfield.esm"];
const EXTENSION = /\.sfs$/i;
/** Files touched more recently than this may still be written by the game. */
const SETTLE_MS = 15_000;

/** One save, live or backed up. Its name is unique, as it holds the date. */
interface FoundSave {
  name: SaveName;
  path: string;
  size: number;
}

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

async function savesIn(io: Io, dir: string): Promise<{ save: FoundSave; entry: DirEntry }[]> {
  return (await listDirSafe(io, dir)).flatMap((entry) => {
    const name = !entry.isDir && EXTENSION.test(entry.name) ? parseSaveName(entry.name.replace(EXTENSION, "")) : null;
    return name ? [{ save: { name, path: joinPath(dir, entry.name), size: entry.size }, entry }] : [];
  });
}

/** "Kreet - Kreet" for the surface of a place that has no other name. */
function placeOf(location: string): string | undefined {
  const [planet, place, ...rest] = location.replace(/\u00a0/g, " ").split(" - ").map((part) => part.trim());
  const parts = place === planet ? [planet, ...rest] : [planet, ...(place ? [place] : []), ...rest];
  return parts.join(" - ") || undefined;
}

/**
 * Hours played at each save, by its file. Another universe may count them from zero again, which
 * would pass for the return to an older save: they are then added to those before. What they are
 * added to is worked out at each passage: an older save may lead through the Unity again.
 */
function playtimes(saves: FoundSave[]): Map<string, number> {
  const shifts = new Map<number, number>();
  const out = new Map<string, number>();
  let previous: SaveName | undefined;
  for (const { name } of saves) {
    let shift = shifts.get(name.universe) ?? 0;
    if (previous && name.universe > previous.universe) {
      const isFromZero = name.playtimeSec < previous.playtimeSec;
      shift = (isFromZero ? out.get(previous.file) : shifts.get(previous.universe)) ?? 0;
    }
    shifts.set(name.universe, shift);
    out.set(name.file, name.playtimeSec + shift);
    previous = name;
  }
  return out;
}

/** The saves the playthrough went through, oldest first, without those of abandoned branches. */
function keptSaves(saves: FoundSave[]): FoundSave[] {
  const hours = playtimes(saves);
  const chain = canonicalChain(saves.map(({ name }) => ({ file: name.file, realTimeMs: name.realTimeMs, playtimeSec: hours.get(name.file) })));
  const kept = new Set(chain.map((s) => s.file));
  return saves.filter((s) => kept.has(s.name.file));
}

/** `overrides` come from the user's config; empty values fall back to the defaults. */
export function createStarfieldModule(paths: Pick<Io, "dataDir" | "homeDir">, overrides: Record<string, string> = {}): GameModule {
  const defaults = defaultSettings(paths);
  const settings: StarfieldSettings = {
    saveDir: overrides.saveDir?.trim() || defaults.saveDir,
    gameDir: overrides.gameDir?.trim() || defaults.gameDir,
    backupRoot: overrides.backupRoot?.trim() || defaults.backupRoot,
  };

  const gameDir = async (io: Io) => settings.gameDir || (await findSteamGame(io, STEAM_FOLDER, PROBE));

  async function openTexts(io: Io, language: Language): Promise<GameTexts> {
    const dir = await gameDir(io);
    const dataDir = dir && joinPath(dir, DATA_FOLDER);
    return GameTexts.open(io, dataDir && (await io.exists(joinPath(dataDir, PROBE[1]))) ? dataDir : null, language);
  }

  const backupDirs = async (io: Io) =>
    (await listDirSafe(io, settings.backupRoot)).filter((e) => e.isDir && /_[0-9A-F]{8}$/.test(e.name)).map((e) => joinPath(settings.backupRoot, e.name));

  /** The character may be named after its first saves: the folder keeps the name it was made with. */
  async function backupDirOf(io: Io, { characterId, characterName }: SaveName): Promise<string> {
    const existing = (await backupDirs(io)).find((dir) => dir.endsWith(`_${characterId}`));
    return existing ?? joinPath(settings.backupRoot, `${characterName.replace(/[<>:"/\\|?*]/g, "")}_${characterId}`);
  }

  /** Every save, backed up or still live, by character, oldest first. */
  async function allSaves(io: Io): Promise<Map<string, FoundSave[]>> {
    const found = new Map<string, FoundSave>();
    for (const { save } of await savesIn(io, settings.saveDir)) found.set(save.name.file, save);
    for (const dir of await backupDirs(io)) {
      for (const { save } of await savesIn(io, dir)) {
        const live = found.get(save.name.file);
        // The game may take the live one away at any moment; a copy of another size was cut short.
        if (!live || live.size === save.size) found.set(save.name.file, save);
      }
    }
    const byCharacter = new Map<string, FoundSave[]>();
    for (const save of [...found.values()].sort((a, b) => a.name.realTimeMs - b.name.realTimeMs)) {
      addTo(byCharacter, save.name.characterId, save);
    }
    return byCharacter;
  }

  // A save never changes under the same name.
  const locations = new Map<string, string | undefined>();
  async function locationOf(io: Io, { name, path }: FoundSave): Promise<string | undefined> {
    if (!locations.has(name.file)) {
      try {
        locations.set(name.file, placeOf((await readHeader(await io.readBytes(path, HEADER_READ_BYTES))).location));
      } catch (error) {
        warn("saves", "Starfield save header not read", error, path);
      }
    }
    return locations.get(name.file);
  }

  async function summary(io: Io, saves: FoundSave[]): Promise<CharacterSummary> {
    const latest = saves[saves.length - 1];
    return {
      id: latest.name.characterId,
      name: latest.name.characterName,
      level: latest.name.level,
      location: await locationOf(io, latest),
      lastPlayedMs: latest.name.realTimeMs,
      saveCount: saves.length,
    };
  }

  /**
   * What `parse` finds in each save, kept in the app's data; those it cannot read are left out,
   * with a warning. `retry` has those whose file could not be read this time. `partly`: the warning
   * for those read but for some records, given again each time as the files are not read again.
   */
  async function readEach<T extends PartlyRead>(
    io: Io,
    cacheName: string,
    saves: FoundSave[],
    parse: (bytes: Uint8Array) => Promise<T>,
    partly: string,
  ): Promise<{ results: ReadSave<T>[]; retry: Set<string> }> {
    const notUnderstood = new Set<string>();
    const states = await readCachedSaves(
      io,
      cacheName,
      new Map(saves.map(({ name, path }) => [name.file, path])),
      (bytes, file) =>
        parse(bytes).catch((error: unknown) => {
          notUnderstood.add(file);
          throw error;
        }),
      { area: "saves", message: "Starfield save not read" },
    );
    const results = saves.flatMap(({ name: { file, universe } }) => {
      const state = states.get(file);
      if (state?.notUnderstood) warn("saves", partly, new Error("Records not understood"), file);
      return state ? [{ file, universe, state }] : [];
    });
    return { results, retry: new Set(saves.map((s) => s.name.file).filter((file) => !states.has(file) && !notUnderstood.has(file))) };
  }

  const readJournalStates = (io: Io, characterId: string, saves: FoundSave[]) =>
    readEach(io, `starfield-journal-${characterId}.json`, saves, readJournalState, "Starfield places read in part");

  /** The dialogue up to each save; null when the game's files cannot be read. */
  async function histories(io: Io, saves: ReadSave<SaidLines>[], language: Language): Promise<Map<string, DialogueEntry[]> | null> {
    try {
      const texts = await openTexts(io, language);
      await findDialogue(texts, saves.map((s) => s.state));
      await texts.save();
      return dialogueBySave(saves, texts);
    } catch (error) {
      warn("texts", "Starfield's files not read: no dialogue", error);
      return null;
    }
  }

  async function journalTexts(io: Io, saves: ReadSave<JournalState>[], language: Language): Promise<GameTexts> {
    const texts = await openTexts(io, language);
    await findJournal(texts, saves.map((s) => s.state));
    await texts.save();
    return texts;
  }

  return {
    id: STARFIELD_ID,
    name: "Starfield",
    tagline: {
      fr: "Les conversations, les quêtes et les mondes visités",
      en: "The conversations, the quests and the worlds visited",
      "zh-CN": "对话、任务与到访的世界",
      ru: "Разговоры, задания и посещённые миры",
      es: "Las conversaciones, las misiones y los mundos visitados",
      "pt-BR": "As conversas, as missões e os mundos visitados",
    },
    coverage: STARFIELD_COVERAGE,
    settingFields: settingFields(defaults),
    async resolveFolders(io) {
      return { ...settings, gameDir: await gameDir(io) };
    },
    processNames: [EXE],
    steamAppIds: [STEAM_APP_ID],
    installDir: gameDir,

    async detect(io) {
      return (await savesIn(io, settings.saveDir)).length > 0 || (await gameDir(io)) !== null;
    },

    backupFolders: backupDirs,

    async listCharacters(io) {
      const characters: CharacterSummary[] = [];
      for (const saves of (await allSaves(io)).values()) characters.push(await summary(io, saves));
      return characters.sort((a, b) => b.lastPlayedMs - a.lastPlayedMs);
    },

    async backup(io, characterId): Promise<BackupReport> {
      const live = (await savesIn(io, settings.saveDir)).filter(({ save }) => save.name.characterId === characterId);
      const latest = (await allSaves(io)).get(characterId)?.pop();
      if (!latest) throw new AppError({ code: "noSaves", characterId });
      const backupDir = await backupDirOf(io, latest.name);
      const existing = new Map((await listDirSafe(io, backupDir)).map((e) => [e.name, e.size]));
      const now = Date.now();
      let copied = 0;
      let skipped = 0;
      for (const { save, entry } of live) {
        const isWanted = now - entry.mtimeMs > SETTLE_MS && existing.get(entry.name) !== entry.size;
        if (isWanted && (await copySave(io, save.path, joinPath(backupDir, entry.name), entry))) copied++;
        else skipped++;
      }
      return { copied, skipped, backupDir };
    },

    async loadCharacter(io, characterId, language = FALLBACK_LANGUAGE): Promise<CharacterData> {
      const found = (await allSaves(io)).get(characterId);
      if (!found) throw new AppError({ code: "noSaves", characterId });
      const { results, retry } = await readEach(io, `starfield-lines-${characterId}.json`, found, readSaidLines, "Starfield quests read in part: the order of the conversations may be wrong");
      const stateOf = new Map(results.map((r) => [r.file, r.state]));
      const hours = playtimes(found);
      const saves = found.map(({ name }): SaveInfo => ({
        file: name.file,
        realTimeMs: name.realTimeMs,
        playtimeSec: hours.get(name.file),
        level: name.level,
        location: placeOf(stateOf.get(name.file)?.location ?? ""),
      }));
      // The saves of abandoned branches tell nothing.
      const kept = keptSaves(found).map((s) => s.name);
      const isKept = new Set(kept.map((name) => name.file));
      const chain = saves.filter((s) => isKept.has(s.file));
      const readingOf = async ({ file }: SaveName): Promise<Reading> => (stateOf.has(file) ? "read" : retry.has(file) ? "locked" : "damaged");
      const { sureUntil } = await findPassages(kept, readingOf);
      const historyBySave = (await histories(io, results.filter((r) => isKept.has(r.file)), language)) ?? new Map<string, DialogueEntry[]>();
      // A save that could not be read this time may change the order of its session's dialogue.
      const waiting = new Set(splitSessions(chain).filter((session) => session.some((s) => retry.has(s.file))).flat());
      // Nor is it known then what is new in another universe.
      for (const save of chain.slice(sureUntil)) waiting.add(save);
      return {
        character: await summary(io, found),
        saves: saves.map((s) => (historyBySave.has(s.file) && !waiting.has(s) ? s : { ...s, isDialogueUnreadable: true })),
        historyBySave,
      };
    },

    async readJournals(io, characterId, saveFiles, language): Promise<Map<string, Quest[]>> {
      const wanted = new Set(saveFiles);
      const found = ((await allSaves(io)).get(characterId) ?? []).filter((s) => wanted.has(s.name.file));
      const { results: saves } = await readJournalStates(io, characterId, found);
      const texts = await journalTexts(io, saves, language);
      return new Map(saves.map(({ file, state }) => [file, questsOf(state, texts, language)]));
    },

    async readProgress(io, characterId, saveFiles, language): Promise<Map<string, ProgressItem[]>> {
      const ends = new Set(saveFiles);
      const found = (await allSaves(io)).get(characterId) ?? [];
      const kept = keptSaves(found).map((save) => ({ save, universe: save.name.universe }));
      const { around, sureUntil } = await findPassages(kept, async ({ save }): Promise<Reading> => {
        const { results, retry } = await readJournalStates(io, characterId, [save]);
        return results.length > 0 ? "read" : retry.size > 0 ? "locked" : "damaged";
      });
      const wanted = new Set([...found.filter((s) => ends.has(s.name.file)), ...around.map((p) => p.save)]);
      for (const { save } of kept.slice(sureUntil)) wanted.delete(save);
      const { results: saves } = await readJournalStates(io, characterId, found.filter((s) => wanted.has(s)));
      return progressBySave(saves, ends, await journalTexts(io, saves, language));
    },
  };
}
