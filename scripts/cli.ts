/**
 * Command-line access to the same core as the app.
 *
 *   npm run cli -- characters
 *   npm run cli -- episodes <characterId>          (timeline only, no backup, no LLM)
 *   npm run cli -- transcript <characterId> <n>    (what the model receives for episode n)
 *   npm run cli -- update <characterId> [--full]   (backup + writing, like the app)
 *
 * --data <dir> overrides the data folder (default: the app's, in %APPDATA%).
 * --game <id> picks the game (default: skyrim-se; also control-resonant, crimson-desert).
 */
import { join } from "node:path";
import { loadView, updateChronicle } from "../src/core/chronicle";
import { createGames } from "../src/core/games";
import { resolveLanguages } from "../src/core/language";
import { episodePrompt } from "../src/core/prompts";
import { resolveWriter } from "../src/core/services";
import { loadConfig } from "../src/core/store";
import { visibleThreads } from "../src/core/threads";
import { episodePlaytimeSec } from "../src/core/timeline";
import { createNodeIo } from "./nodeIo";

const APP_IDENTIFIER = "dev.local.gamechronicle";

async function main() {
  const args = process.argv.slice(2);
  const dataFlag = args.indexOf("--data");
  const dataDir = dataFlag >= 0 ? args[dataFlag + 1] : join(process.env.APPDATA ?? "", APP_IDENTIFIER);
  const io = createNodeIo(dataDir);
  const config = await loadConfig(io);
  // Same rule as the app: unset in the config, the language follows the system's.
  const { uiLanguage, writingLanguage } = resolveLanguages(config, [Intl.DateTimeFormat().resolvedOptions().locale]);
  const gameFlag = args.indexOf("--game");
  const gameId = gameFlag >= 0 ? args[gameFlag + 1] : "skyrim-se";
  const game = createGames(io, config, uiLanguage).find((g) => g.id === gameId);
  if (!game) throw new Error(`Unknown game: ${gameId}`);
  const flagged = new Set([dataFlag, gameFlag].filter((i) => i >= 0).flatMap((i) => [i, i + 1]));
  const [command, characterId, extra] = args.filter((_, i) => !flagged.has(i));

  if (command === "characters") {
    for (const c of await game.listCharacters(io)) {
      console.log(`${c.id}  ${c.name.padEnd(14)} niv. ${c.level ?? "-"}  ${c.location}  (${c.saveCount} sauvegardes, ${new Date(c.lastPlayedMs).toLocaleString("fr-FR")})`);
    }
  } else if (command === "episodes") {
    const view = await loadView(io, game, characterId, writingLanguage);
    for (const ep of view.episodes) {
      const playtimeSec = episodePlaytimeSec(ep);
      const played = playtimeSec === undefined ? "-" : `+${Math.round(playtimeSec / 60)} min`;
      console.log(`#${ep.number} ${new Date(ep.startRealMs).toLocaleString("fr-FR")} → ${new Date(ep.endRealMs).toLocaleTimeString("fr-FR")}  ${played}  niv. ${ep.levelStart ?? "-"}→${ep.levelEnd ?? "-"}  ${ep.saves.length} sauv.  ${ep.entries.length} dialogues  ${ep.progressNew?.length ?? 0} progrès  ${ep.isUnreadable ? "illisible" : ep.isOutdated ? "à écrire" : "à jour"}  | ${ep.locations.join(" → ")}`);
    }
  } else if (command === "transcript") {
    const view = await loadView(io, game, characterId, writingLanguage);
    const ep = view.episodes[Number(extra) - 1];
    console.log(episodePrompt(game.name, view.character, ep, { chapters: [], episodes: [] }, view.notes[ep.id], writingLanguage));
  } else if (command === "update") {
    const view = await updateChronicle(io, game, characterId, {
      full: args.includes("--full"),
      writer: resolveWriter(config),
      language: writingLanguage,
      onProgress: (p) => console.error(JSON.stringify(p)),
    });
    for (const ep of view.episodes) {
      console.log(`\n## Épisode ${ep.number} — ${ep.text?.title}\n${ep.text?.summary}`);
    }
    const { status } = view.chronicle;
    console.log(`\n## Statut\n${status?.whereNow}`);
    for (const { text } of status ? visibleThreads(status, view.dismissed) : []) console.log(`- ${text}`);
  } else {
    console.error("Commandes : characters | episodes <id> | transcript <id> <n> | update <id> [--full]");
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
