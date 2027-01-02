/** Builders for Kingdom Come: Deliverance II files. Fictional quests, characters and lines only. */
import { deflateRawSync, deflateSync } from "node:zlib";
import { text, u16, u32, zstr } from "./skyrimFixtures";

export const SAVES = "H:\\Saved Games\\kingdomcome2\\saves";
export const GAME = "G:\\Kcd2";
export const BACKUPS = "A:\\backups\\kingdom-come-2";

/** A zip archive; files are deflated, but those whose name is in `stored`. */
export function zip(files: Record<string, string>, stored: string[] = []): Uint8Array {
  const body: number[] = [];
  const directory: number[] = [];
  for (const [name, content] of Object.entries(files)) {
    const data = text(content);
    const isStored = stored.includes(name);
    const packed = isStored ? data : [...deflateRawSync(Uint8Array.from(data))];
    const common = [...u16(0), ...u16(isStored ? 0 : 8), ...u32(0), ...u32(0), ...u32(packed.length), ...u32(data.length)];
    const extra = [1, 2, 3];
    directory.push(
      ...u32(0x02014b50), ...u16(20), ...u16(20), ...common, ...u16(text(name).length), ...u16(0), ...u16(0),
      ...u16(0), ...u16(0), ...u32(0), ...u32(body.length), ...text(name),
    );
    body.push(...u32(0x04034b50), ...u16(20), ...common, ...u16(text(name).length), ...u16(extra.length), ...text(name), ...extra);
    for (const byte of packed) body.push(byte);
  }
  const count = Object.keys(files).length;
  return Uint8Array.from([
    ...body, ...directory,
    ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(count), ...u16(count), ...u32(directory.length), ...u32(body.length), ...u16(0),
  ]);
}

export interface SaveFixture {
  /** Seconds since 1970. */
  time: number;
  hours: number;
  location?: string;
  /** Path of a dialogue -> its sequences played, with their time. */
  played?: Record<string, Record<string, number>>;
  /** Path of an objective -> its journal entries, with their time. */
  logs?: Record<string, Record<string, number>>;
  completed?: string[];
  failed?: string[];
}

interface TreeNode {
  content: string;
  nodes: Map<string, TreeNode>;
}

const newNode = (): TreeNode => ({ content: "", nodes: new Map() });

function nodeAt(root: TreeNode, path: string): TreeNode {
  let node = root;
  for (const name of path.split("/")) {
    if (!node.nodes.has(name)) node.nodes.set(name, newNode());
    node = node.nodes.get(name)!;
  }
  return node;
}

function nodeXml(name: string, { content, nodes }: TreeNode): string {
  const inner = [...nodes].map(([child, node]) => nodeXml(child, node)).join("\n");
  return `<_${name}>${content}${inner && `<Nodes>${inner}</Nodes>`}</_${name}>`;
}

export function treeXml({ played = {}, logs = {} }: Partial<SaveFixture>): string {
  const root = newNode();
  const list = (times: Record<string, number>, attribute: string) =>
    Object.entries(times).map(([name, time]) => `<${name} IsUsed="true" ${attribute}="${time}"/>`).join("");
  for (const [path, times] of Object.entries(played)) {
    nodeAt(root, path).content += `<Sequences>${list(times, "LastUsedTime")}</Sequences>`;
  }
  for (const [path, times] of Object.entries(logs)) nodeAt(root, path).content += `<Logs>${list(times, "UpdateTime")}</Logs>`;
  return `<Roots>${nodeXml("Barbora", root)}</Roots>`;
}

const nameList = (name: string, names: string[]) => {
  const items = names.flatMap(zstr);
  return [...zstr(name), 0, 0, ...u32(items.length + 4), ...u32(names.length), ...items];
};

export function save(fixture: SaveFixture): Uint8Array {
  const { time, hours, location = "ui_countryside", completed = [], failed = [] } = fixture;
  const description = `Autosave|7|@quest|@objective|${location}|${time}|1403|${hours}|`;
  const header = text(
    `<?xml version="1.0"?>\n<C_SaveGameDescription SaveTime="${time}" PlayerId="0" UIDescription="${description}"><Mods/></C_SaveGameDescription>`,
  );
  const state = Uint8Array.from([
    0, 1, 2, ...text(treeXml(fixture)), 0,
    ...(completed.length > 0 ? nameList("UniqueQuestsCompleted", completed) : []),
    ...(failed.length > 0 ? nameList("UniqueQuestsFailed", failed) : []),
    0,
  ]);
  // The first block is stored as it is, the others compressed.
  const blocks: number[] = [];
  const blockSize = 200;
  for (let at = 0; at < state.length; at += blockSize) {
    const data = state.subarray(at, at + blockSize);
    const packed = deflateSync(data);
    if (at === 0) blocks.push(...u32(0xffffffff), ...u32(data.length), ...data);
    else blocks.push(...u32(packed.length), ...u32(data.length), ...packed);
  }
  return Uint8Array.from([...u32(0xffffffff), ...u32(header.length), ...header, ...blocks, ...text("0XBP"), ...Array(60).fill(0)]);
}

const skald = (content: string) => `<?xml version="1.0"?>\n<!-- a "note" <kept> -->\n<Database><Skald>${content}</Skald></Database>`;
const response = (role: string, id: string) => `<Response Role="${role}"><Text StringName="${id}" /></Response>`;
const sequence = (name: string, ...responses: string[]) =>
  `<Sequence Name="${name}"><Elements>${responses.join("")}</Elements></Sequence>`;
const enumLog = (type: string, id?: string) =>
  `<EnumLog Type="${type}" Name="${type}">${id ? `<Log StringName="${id}" />` : ""}</EnumLog>`;

const DIR = "Quests/Final/Barbora";

/** One region, `valley`, with the quest `lostBell`, and one quest played as Father Godwin. */
export const SCRIPTS: Record<string, string> = {
  "Quests/Final/Barbora.xml": skald(`<Project Name="Barbora">
    <Definitions>
      <Definition File="Barbora\\valley.xml" /><Definition File="Barbora\\zoufalaObranaZaBohutu.xml" />
      <Definition File="Barbora\\utils\\shared.xml" />
    </Definitions>
    <Nodes><valley Name="valley" /><zoufalaObranaZaBohutu Name="lastStand" /><haggle Name="haggle" Namespace="shared" /></Nodes>
  </Project>`),
  [`${DIR}/valley.xml`]: skald(`<Folder Name="valley">
    <Definitions><Definition File="valley\\bell.xml" /><Definition File="valley\\places.xml" /></Definitions>
    <Nodes><lostBell Name="bell1" /><places Name="eventPlaces" /></Nodes>
  </Folder>`),
  [`${DIR}/valley/places.xml`]: skald(`<Folder Name="places">
    <Definitions><Definition File="places\\peddler.xml" /><Definition File="places\\herald.xml" /></Definitions>
    <Nodes><peddler Name="peddler" /><herald Name="herald" /></Nodes>
  </Folder>`),
  [`${DIR}/valley/places/peddler.xml`]: skald(
    `<FaderDialog Name="peddler"><Sequences>${sequence("seq1", response("HERALD_NPC", "d_peddler"))}${sequence("seq2", response("HERALD_NPC", "d_cart"))}</Sequences></FaderDialog>`,
  ),
  [`${DIR}/valley/places/herald.xml`]: skald(
    `<FaderDialog Name="herald"><Sequences>${sequence("seq1", response("HERALD_NPC", "d_road"))}</Sequences></FaderDialog>`,
  ),
  [`${DIR}/valley/bell.xml`]: skald(`<Quest Name="lostBell">
    <QuestName StringName="q_bell" />
    <Definitions>
      <Definition File="bell\\talkToBrynja.xml" /><Definition File="bell\\shout.xml" /><Definition File="bell\\village.xml" />
    </Definitions>
    <Objectives>
      <Objective Name="findBell"><LocalizedName StringName="o_find" />
        <Logs>${enumLog("Started", "l_find_started")}${enumLog("Completed", "l_find_done")}<Log Name="hint"><Log StringName="l_hint" /></Log></Logs>
      </Objective>
      <Objective Name="hangBell"><LocalizedName StringName="o_hang" />
        <Logs>${enumLog("Started", "l_hang_started")}${enumLog("Canceled")}</Logs>
      </Objective>
    </Objectives>
    <Nodes>
      <talkToBrynja Name="talk" /><shout Name="shout" /><findBell Name="find" /><hangBell Name="hang" />
      <talkToSmith Name="smith" Namespace="village" />
    </Nodes>
  </Quest>`),
  [`${DIR}/valley/bell/talkToBrynja.xml`]: skald(`<FaderDialog Name="talkToBrynja">
    <Sequences>
      ${sequence("seq1", response("BRYNJA", "d_hello"), response("HENRY", "d_answer"))}
      <Sequence Name="choice"><Elements><Decision><Sequences>
        ${sequence("seq2", response("BRYNJA_NPC", "d_bell"), response("WATCHMAN", "d_watch"))}
      </Sequences></Decision></Elements></Sequence>
      ${sequence("silent", response("BRYNJA", "d_laugh"))}
      ${sequence("seq3", response("HERALD_NPC", "d_news"))}
    </Sequences>
  </FaderDialog>`),
  [`${DIR}/valley/bell/shout.xml`]: skald(
    `<Dialog Name="shout"><Sequences>${sequence("seq1", response("BRYNJA", "d_shout"))}</Sequences></Dialog>`,
  ),
  // The definition has another name than its file.
  [`${DIR}/valley/bell/village.xml`]: skald(
    `<Folder Name="village"><Definitions><Definition File="village\\s1.xml" /></Definitions></Folder>`,
  ),
  [`${DIR}/valley/bell/village/s1.xml`]: skald(
    `<ForcedDialog Name="talkToSmith"><Sequences>${sequence("seq1", response("SMITH", "d_smith"))}</Sequences></ForcedDialog>`,
  ),
  [`${DIR}/zoufalaObranaZaBohutu.xml`]: skald(`<Quest Name="zoufalaObranaZaBohutu">
    <QuestName StringName="q_stand" />
    <Definitions><Definition File="stand\\pray.xml" /></Definitions>
    <Objectives><Objective Name="holdOn"><LocalizedName StringName="o_hold" /><Logs>${enumLog("Started", "l_hold")}</Logs></Objective></Objectives>
    <Nodes><pray Name="pray" /><holdOn Name="hold" /></Nodes>
  </Quest>`),
  [`${DIR}/stand/pray.xml`]: skald(
    `<FaderDialog Name="pray"><Sequences>${sequence("seq1", response("BOHUTA_PLAYER", "d_pray"))}</Sequences></FaderDialog>`,
  ),
  [`${DIR}/utils/shared.xml`]: skald(
    `<Folder Name="shared"><Definitions><Definition File="shared\\haggle.xml" /></Definitions></Folder>`,
  ),
  [`${DIR}/utils/shared/haggle.xml`]: skald(
    `<FaderDialog Name="haggle"><Sequences>${sequence("seq1", response("SMITH", "d_haggle"))}</Sequences></FaderDialog>`,
  ),
};

export const TABLES: Record<string, string> = {
  "Libs/Tables/skald/skald_character.xml": `<database><table name="skald_character"><rows>
    <skald_character skald_character_name="brynja" master_role_name="BRYNJA" ui_name_string_name="char_brynja" />
    <skald_character skald_character_name="ulf" ui_name_string_name="char_ulf" />
    <skald_character skald_character_name="char_HERALD" ui_name_string_name="char_herald" />
    <skald_character skald_character_name="BOHUTA" ui_name_string_name="char_godwin" />
  </rows></table></database>`,
  "Libs/Tables/skald/skald_character2role.xml": `<database><table><rows>
    <skald_character2role skald_character_id="BOHUTA" role_name="BOHUTA_PLAYER" />
  </rows></table></database>`,
  "Libs/Tables/rpg/soul.xml": `<database><table><rows>
    <soul soul_name="soul_ulf" skald_character_name="ulf" /><soul soul_name="soul_brynja" skald_character_name="brynja" />
  </rows></table></database>`,
};

const rule = (selectors: string, role: string) =>
  `<rule><selectors>${selectors}</selectors><operations><addRole name="${role}" /></operations></rule>`;
export const RULES: Record<string, string> = {
  "Libs/Storm/roles/village.xml": `<storm><rules>
    ${rule('<hasName name="soul_ulf" />', "SMITH")}
    ${rule('<or><hasName name="soul_ulf" /><hasName name="soul_brynja" /></or>', "WITNESS")}
    ${rule('<hasName name="soul_ulf" /><isGuard />', "WATCHMAN")}
  </rules></storm>`,
};

/** Id -> English, then French text. */
const TEXTS: Record<string, Record<string, [string, string]>> = {
  "text_ui_dialog.xml": {
    d_hello: ["The bell is gone &amp; nobody saw it.", "La cloche a disparu &amp; personne n'a rien vu."],
    d_answer: ["I will find it.", "Je la retrouverai."],
    d_bell: ["You found it!", "Tu l'as retrouvée !"],
    d_watch: ["About time.", ""],
    d_laugh: ["&lt;laughs&gt;", "Ha ha"],
    d_shout: ["Bell! Bell!", "La cloche ! La cloche !"],
    d_smith: ["I can mend it.", "Je peux la réparer."],
    d_pray: ["Give me strength.", "Donne-moi la force."],
    d_news: ["News from town!", "Des nouvelles de la ville !"],
    d_haggle: ["Good price.", "Bon prix."],
    d_peddler: ["They took my cart.", "Ils ont pris ma charrette."],
    d_cart: ["Help me push.", "Aidez-moi à pousser."],
    d_road: ["The road is closed.", "La route est fermée."],
  },
  "text_ui_quest.xml": {
    q_bell: ["The Lost Bell", "La cloche perdue"],
    q_stand: ["Last Stand", "Dernier rempart"],
    o_find: ["Find the bell", "Retrouver la cloche"],
    o_hang: ["Hang the bell", "Remettre la cloche"],
    o_hold: ["Hold on", "Tenir bon"],
    l_find_started: ["I must find the bell.", "Je dois retrouver la cloche."],
    l_find_done: ["I found the bell in the well.", "J'ai retrouvé la cloche dans le puits."],
    l_hint: ["Brynja speaks of a well.", "Brynja parle d'un puits."],
    l_hang_started: ["Now to hang it again.", "Il faut la remettre en place."],
    l_hold: ["Hold the gate.", "Tenir la porte."],
    location_mill: ["Old Mill", "Vieux Moulin"],
    ui_countryside: ["Countryside", "Campagne"],
  },
  "text_ui_soul.xml": {
    char_brynja: ["Brynja", "Brynja"],
    char_herald: ["Herald", "Héraut"],
    char_ulf: ["Ulf", "Ulf"],
    char_godwin: ["Godwin", "Godwin"],
  },
};

const textArchive = (language: 0 | 1) =>
  zip(
    Object.fromEntries(
      Object.entries(TEXTS).map(([table, rows]) => [
        table,
        `<Table>${Object.entries(rows)
          .map(([id, texts]) => `<Row><Cell>${id}</Cell><Cell>${texts[0]}</Cell><Cell>${texts[language]}</Cell></Row>`)
          .join("\n")}</Table>`,
      ]),
    ),
  );

/** The game's files, for `filesIo`. */
export const gameFiles = (): Record<string, Uint8Array> => ({
  [`${GAME}\\Data\\Scripts.pak`]: zip(SCRIPTS, [`${DIR}/valley.xml`]),
  [`${GAME}\\Data\\Tables.pak`]: zip(TABLES),
  [`${GAME}\\Data\\IPL_GameData.pak`]: zip(RULES),
  [`${GAME}\\Localization\\English_xml.pak`]: textArchive(0),
  [`${GAME}\\Localization\\French_xml.pak`]: textArchive(1),
  [`${GAME}\\Bin\\Build\\KingdomCome.exe`]: new Uint8Array([1]),
});
