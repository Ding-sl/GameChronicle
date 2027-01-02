/**
 * Who speaks: the scripts only give a role (`HANDLIR_MIKOLAJ`). The game's tables name its
 * characters, and its role rules say which one plays a role. See
 * docs/kingdom-come-2.md#characters.
 */
import { warn } from "../../warnings";
import { childOf, descendants, parseXml, scanXml, type Attributes } from "../xml";
import type { ZipArchive } from "./zip";

const CHARACTERS = "Libs/Tables/skald/skald_character.xml";
const CHARACTER_ROLES = "Libs/Tables/skald/skald_character2role.xml";
/** One table per quest, `soul__<quest>.xml`, beside `soul.xml`. */
const SOUL_TABLE = /^libs\/tables\/rpg\/soul(?:__[^/]*)?\.xml$/;
const SOUL_FOLDER = "Libs/Tables/rpg/soul";
const ROLE_RULES = "Libs/Storm/roles/";
/** Selectors that only name characters; any other one leaves the choice open. */
const NAMING_SELECTORS = new Set(["hasName", "or", "and"]);
/** `BOHUTA_NPC`, `BOHUTA_PLAYER`: one character, whether the player plays them or not. */
const ROLE_SUFFIX = /_(?:NPC|PLAYER)$/;

function eachRow(xml: string, tag: string, visit: (row: Attributes) => void): void {
  scanXml(xml, {
    open(name, attributes) {
      if (name === tag) visit(attributes());
    },
    close: () => undefined,
  });
}

/** Soul (one body in the world) -> character. */
async function readSouls(tables: ZipArchive): Promise<Map<string, string>> {
  const characterOf = new Map<string, string>();
  for (const file of tables.list(SOUL_FOLDER).filter((name) => SOUL_TABLE.test(name))) {
    eachRow((await tables.readText(file)) ?? "", "soul", ({ soul_name: soul, skald_character_name: character }) => {
      if (soul && character) characterOf.set(soul, character);
    });
  }
  return characterOf;
}

/** Roles the rules give to one character only -> that character. */
async function readRoleRules(rules: ZipArchive, characterOf: Map<string, string>): Promise<Map<string, string>> {
  const candidates = new Map<string, Set<string | undefined>>();
  for (const file of rules.list(ROLE_RULES).filter((name) => name.endsWith(".xml"))) {
    try {
      const storm = parseXml((await rules.readText(file)) ?? "");
      for (const rule of descendants(storm, "rule")) addRule(rule, characterOf, candidates);
    } catch (error) {
      warn("names", "Kingdom Come role rules not read", error, file);
    }
  }
  const only = new Map<string, string>();
  for (const [role, characters] of candidates) {
    const [character] = characters;
    if (characters.size === 1 && character) only.set(role, character);
  }
  return only;
}

type Rule = ReturnType<typeof parseXml>;

function addRule(rule: Rule, characterOf: Map<string, string>, candidates: Map<string, Set<string | undefined>>): void {
  const roles = descendants(rule, "addRole").flatMap((r) => r.attributes.name ?? []);
  if (roles.length === 0) return;
  const selectors = childOf(rule, "selectors");
  const names = selectors ? descendants(selectors, "hasName").map((s) => characterOf.get(s.attributes.name)) : [];
  const isNaming = selectors !== undefined && names.length > 0 && isOnlyNaming(selectors);
  for (const role of roles) {
    const characters = candidates.get(role) ?? new Set();
    for (const character of isNaming ? names : [undefined]) characters.add(character);
    candidates.set(role, characters);
  }
}

const isOnlyNaming = (selectors: Rule): boolean =>
  selectors.children.every((s) => NAMING_SELECTORS.has(s.tag) && isOnlyNaming(s));

export class Characters {
  private constructor(
    /** Character -> text id of the name shown in the game. */
    private readonly nameIds: Map<string, string>,
    private readonly characterByRole: Map<string, string>,
  ) {}

  /** `tables`: `Tables.pak`; `rules`: `IPL_GameData.pak`, whose rules name most of the roles. */
  static async read(tables: ZipArchive, rules: ZipArchive | null): Promise<Characters> {
    const characters = await tables.readText(CHARACTERS);
    if (characters === null) throw new Error("Missing table of the characters");
    const nameIds = new Map<string, string>();
    const byRole = rules ? await readRoleRules(rules, await readSouls(tables)) : new Map<string, string>();
    eachRow(characters, "skald_character", (row) => {
      const { skald_character_name: character, master_role_name: role, ui_name_string_name: nameId } = row;
      if (!character) return;
      if (nameId) nameIds.set(character, nameId);
      if (role) byRole.set(role, character);
    });
    eachRow((await tables.readText(CHARACTER_ROLES)) ?? "", "skald_character2role", (row) => {
      if (row.role_name && !byRole.has(row.role_name)) byRole.set(row.role_name, row.skald_character_id);
    });
    return new Characters(nameIds, byRole);
  }

  /** Text id of the name of who plays this role; undefined for a role anyone can play. */
  nameIdOf(role: string): string | undefined {
    return this.exactNameId(role) ?? this.exactNameId(role.replace(ROLE_SUFFIX, ""));
  }

  private exactNameId(role: string): string | undefined {
    return this.nameIds.get(this.characterByRole.get(role) ?? "") ?? this.nameIds.get(`char_${role}`);
  }
}
