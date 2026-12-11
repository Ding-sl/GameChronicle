/**
 * Game progress from the world facts of a save: quests started and completed, choices and
 * outcomes, Resonants defeated. Facts are named by path (`quests/body_hopper/warehouse/
 * chose_help`); the quests' texts come from the game's string table. Tutorials, combat
 * encounters, bounties, collectibles and vending machines are left out on purpose. See
 * docs/control-resonant.md#progress.
 */
import type { ProgressItem } from "../../types";

type QuestKind = "main" | "resonant" | "rift" | "side" | "mini";

interface QuestDef {
  /** Fact folders under `quests/`; the first one names the quest in item ids. */
  folders: string[];
  kind: QuestKind;
  /** String table keys. */
  title: string;
  description?: string;
  /**
   * Facts (under `quests/`) that show the quest started. Without them, any fact of its
   * folders does, except mere state flags.
   */
  started?: string[];
  /** Fact (under `quests/`) set when the quest is completed. */
  completed?: string;
  /** Ending summary, when the quest has one. */
  end?: string;
  /** Ending summaries chosen by an outcome fact (under `quests/`), when it has several. */
  ends?: [fact: string, key: string][];
}

/**
 * The quests the chronicle follows, main story in story order. Mapping fact folders to
 * text keys was done by hand from the game's data (CONTROL Resonant 1.4.2); quests whose
 * completion fact is unknown only ever show as started.
 */
export const QUESTS: QuestDef[] = [
  {
    folders: ["wake_up", "outside_oh", "conduit/surge"],
    kind: "main",
    title: "DQ_S1P1_WAKE_UP_TITLE",
    description: "DQ_S1P1_WAKE_UP_DESCRIPTION",
    started: ["wake_up/started_wake_up_quest"],
    completed: "outside_oh/completed_act_1",
    end: "DQ_S1P1_WAKE_UP_END",
  },
  { folders: ["evacuation"], kind: "main", title: "DQ_S3P1A_TITLE", description: "DQ_S3P1A_DESCRIPTION" },
  {
    folders: ["the_subway"],
    kind: "main",
    title: "DQ_S3P1B_THE_SUBWAY_TITLE",
    description: "DQ_S3P1B_THE_SUBWAY_DESCRIPTION",
    started: ["the_subway/started_quest"],
    completed: "the_subway/completed_subway_quest",
    end: "DQ_S3P1B_THE_SUBWAY_END_1",
  },
  {
    folders: ["rescue_mission"],
    kind: "main",
    title: "dq_s3p1c_rescue_mission",
    description: "DQ_S3P1C_DESCRIPTION",
    started: ["rescue_mission/started_rescue_mission"],
    completed: "rescue_mission/completed_rescue_mission",
    end: "DQ_S3P1C_END_01",
  },
  {
    folders: ["arish_debrief"],
    kind: "main",
    title: "DQ_S3P1D_ARISH_DEBRIEF_TITLE",
    description: "DQ_S3P1D_ARISH_DEBRIEF_DESCRIPTION",
  },
  {
    folders: ["cfd_preparations"],
    kind: "main",
    title: "DQ_S3P1E_CFD_PREPARATIONS_TITLE",
    description: "DQ_S3P1E_CFD_PREPARATIONS_DESCRIPTION",
    completed: "cfd_preparations/completed_cfd_preparations",
    end: "DQ_S3P1E_CFD_PREPARATIONS_END",
  },
  {
    folders: ["sinkhole"],
    kind: "main",
    title: "DQ_S3P2_THE_SINKHOLE_TITLE",
    description: "DQ_S3P2_THE_SINKHOLE_DESCRIPTION",
    completed: "sinkhole/completed_sinkhole_quest",
    end: "DQ_S3P2_THE_SINKHOLE_END",
  },
  {
    folders: ["cfd_disaster"],
    kind: "main",
    title: "DQ_S3P3_CFD_DISASTER_TITLE",
    description: "DQ_S3P3_CFD_DISASTER_DESCRIPTION",
    started: ["cfd_disaster/started_cfd_disaster_quest"],
    completed: "cfd_disaster/completed_cfd_disaster_quest",
    end: "DQ_S3P3_CFD_DISASTER_END",
  },
  {
    folders: ["anomaly"],
    kind: "main",
    title: "DQ_S3P4_TITLE",
    description: "DQ_S3P4_DESCRIPTION",
    started: ["anomaly/global/started_anomaly_quest"],
    completed: "anomaly/global/completed_anomaly_quest",
    end: "DQ_S3P4_END_01",
  },
  {
    folders: ["collapse"],
    kind: "main",
    title: "DQ_S3P6_COLLAPSE_MIDPOINT_TITLE",
    description: "DQ_S3P6_COLLAPSE_MIDPOINT_DESCRIPTION",
    started: ["collapse/started_collapse_quest"],
    completed: "collapse/completed_collapse_quest",
    end: "DQ_S3P6_COLLAPSE_MIDPOINT_END",
  },
  {
    folders: ["midpoint_entity_link"],
    kind: "main",
    title: "DQ_S3P7_THE_FIRST_ENTITY_LINK_TITLE",
    description: "DQ_S3P7_THE_FIRST_ENTITY_LINK_DESCRIPTION",
    started: ["midpoint_entity_link/started_midpoint_entity_link"],
    completed: "midpoint_entity_link/completed_midpoint_entity_link_quest",
    end: "DQ_S3P7_THE_FIRST_ENTITY_LINK_END",
  },
  {
    folders: ["sever_the_entity_links"],
    kind: "main",
    title: "DQ_S4P0_SEVER_THE_ENTITY_LINKS_TITLE",
    description: "DQ_S4P0_SEVER_THE_ENTITY_LINKS_DESCRIPTION",
    completed: "sever_the_entity_links/completed_all_entity_links",
    end: "DQ_S4P0_SEVER_THE_ENTITY_LINKS_END",
  },
  {
    folders: ["pattern_attack"],
    kind: "main",
    title: "DQ_S4P1_PATTERN_ATTACK_TITLE",
    description: "DQ_S4P1_PATTERN_ATTACK_DESCRIPTION",
    completed: "pattern_attack/completed_pattern_attack",
    end: "DQ_S4P1_PATTERN_ATTACK_END",
  },
  {
    folders: ["fight_to_the_core"],
    kind: "main",
    title: "DQ_S5P1_FIGHT_TO_THE_CORE_TITLE",
    description: "DQ_S5P1_FIGHT_TO_THE_CORE_TITLE_DESCRIPTION",
    started: ["fight_to_the_core/started_fight_to_the_core"],
    completed: "fight_to_the_core/completed_fight_to_the_core",
    end: "DQ_S5P1_FIGHT_TO_THE_CORE_TITLE_END",
  },
  {
    folders: ["final_fight"],
    kind: "main",
    title: "DQ_S5P3_FINAL_FIGHT_TITLE",
    description: "DQ_S5P3_FINAL_FIGHT_DESCRIPTION",
    completed: "final_fight/completed_final_fight",
    end: "DQ_S5P3_FINAL_FIGHT_END",
  },
  {
    folders: ["the_epilogue"],
    kind: "main",
    title: "DQ_S6_P1_EPILOGUE_TITLE",
    description: "DQ_S6_P1_EPILOGUE_DESCRIPTION",
  },
  {
    folders: ["app_heat"],
    kind: "resonant",
    title: "APP_HEAT_T",
    description: "APP_HEAT_DESCRIPTION",
    started: ["resonants/started_heat_resonant"],
    completed: "app_heat/completed_app_heat",
    end: "APP_HEAT_END",
  },
  {
    folders: ["app_mold"],
    kind: "resonant",
    title: "APP_MOLD_TITLE",
    description: "APP_MOLD_DESCRIPTION",
    started: ["resonants/started_mold_resonant"],
    completed: "app_mold/completed_app_mold",
    end: "APP_MOLD_END_NT_1",
  },
  {
    folders: ["app_astral"],
    kind: "resonant",
    title: "APP_ASTRAL_TITLE",
    description: "APP_ASTRAL_DESCRIPTION",
    started: ["resonants/started_astral_resonant"],
    completed: "app_astral/completed_app_astral",
    end: "APP_ASTRAL_END_NT_1",
  },
  {
    folders: ["app_dancer"],
    kind: "resonant",
    title: "APP_DANCER_TITLE",
    description: "APP_DANCER_DESCRIPTION",
    started: ["resonants/started_dancer_resonant"],
    completed: "app_dancer/completed_app_dancer",
    end: "APP_DANCER_END",
  },
  {
    folders: ["app_psychic"],
    kind: "resonant",
    title: "APP_PSYCHIC_TITLE",
    description: "APP_PSYCHIC_DESCRIPTION",
    started: ["resonants/started_psychic_resonant"],
    completed: "resonants/defeated_psychic_resonant",
    end: "APP_PSYCHIC_END",
  },
  {
    folders: ["con_broken_conduit"],
    kind: "rift",
    title: "APP_BROKEN_TITLE",
    description: "APP_BROKEN_DESCRIPTION",
    completed: "con_broken_conduit/completed_broken_conduit",
    end: "APP_BROKEN_END",
  },
  {
    folders: ["conduit/gravity"],
    kind: "rift",
    title: "APP_GRAVITY_TITLE",
    description: "APP_GRAVITY_DESCRIPTION",
    completed: "conduit/gravity/completed_conduit",
    end: "APP_GRAVITY_END",
  },
  {
    folders: ["conduit/reach"],
    kind: "rift",
    title: "APP_REACH_TITLE",
    description: "APP_REACH_DESCRIPTION",
    completed: "conduit/reach/completed_conduit",
    end: "APP_REACH_END",
  },
  {
    folders: ["body_hopper"],
    kind: "side",
    title: "WQ_02_T_ID",
    description: "WQ_02_DESCRIPTION",
    started: ["body_hopper/started_body_hopper_quest"],
    completed: "body_hopper/completed_body_hopper_quest",
    ends: [
      ["body_hopper/outcomes/end_1", "WQ_02_END_1"],
      ["body_hopper/outcomes/end_2", "WQ_02_END_2"],
      ["body_hopper/outcomes/end_3", "WQ_02_END_3"],
    ],
  },
  {
    folders: ["doomsday_prepper"],
    kind: "side",
    title: "WQ_03_DOOMSDAY_PREPPER_TITLE",
    description: "WQ_03_DOOMSDAY_PREPPER_DESCRIPTION",
  },
  {
    folders: ["langstons_cat"],
    kind: "side",
    title: "WQ_04_LANGSTONS_CAT_TITLE",
    description: "WQ_04_LANGSTONS_CAT_DESCRIPTION",
  },
  {
    folders: ["split_persons"],
    kind: "side",
    title: "WQ_05_SPLIT_PERSONS_TITLE",
    description: "WQ_05_SPLIT_PERSONS_DESCRIPTION",
    completed: "split_persons/completed_split_persons",
    end: "WQ_05_SPLIT_PERSONS_END_1",
  },
  {
    folders: ["karaoke_machine"],
    kind: "side",
    title: "WQ_06_KARAOKE_MACHINE_TITLE",
    description: "WQ_06_KARAOKE_MACHINE_DESCRIPTION",
    started: ["karaoke_machine/started_wq_06_karaoke_machine_quest"],
    completed: "karaoke_machine/completed_wq_06_karaoke_machine_quest",
    ends: [
      ["karaoke_machine/outcomes/saved_all_civilians", "WQ_06_KARAOKE_MACHINE_END_1"],
      ["karaoke_machine/outcomes/saved_some_civilians", "WQ_06_KARAOKE_MACHINE_END_2"],
      ["karaoke_machine/outcomes/all_civilians_died", "WQ_06_KARAOKE_MACHINE_END_3"],
    ],
  },
  {
    folders: ["paracriminals"],
    kind: "side",
    title: "WQ_07_PARACRIMINALS",
    description: "WQ_07_DESCRIPTION",
    started: ["paracriminals/started_quest"],
    completed: "paracriminals/completed_quest",
  },
  {
    folders: ["underhill"],
    kind: "side",
    title: "WQ_08_UNDERHILL_TITLE",
    description: "WQ_08_UNDERHILL_DESCRIPTION",
  },
  {
    folders: ["fra"],
    kind: "side",
    title: "WQ_09_FRA_TITLE",
    description: "WQ_09_FRA_DESCRIPTION",
    started: ["fra/started_fra_quest"],
    completed: "fra/completed_fra_quest",
    end: "WQ_09_FRA_END",
  },
  {
    folders: ["rhea_10_nightmare"],
    kind: "side",
    title: "WQ_10_RHEA_NIGHTMARE_TITLE",
    description: "WQ_10_RHEA_NIGHTMARE_DESCRIPTION",
    completed: "rhea_10_nightmare/_global/completed_rhea_nightmare",
    end: "WQ_10_NIGHTMARE_END_1",
  },
  {
    folders: ["rhea_10_trials"],
    kind: "side",
    title: "WQ_10_RHEA_TRIAL_TITLE",
    description: "WQ_10_RHEA_TRIAL_DESCRIPTION",
    completed: "rhea_10_trials/global/completed_rhea_trial_quest",
    end: "WQ_10_RHEA_TRIAL_END",
  },
  {
    folders: ["maintenance_protocol"],
    kind: "side",
    title: "WQ_11_MAINTENANCE_PROTOCOL",
    description: "WQ_11_DESCRIPTION",
    started: ["maintenance_protocol/started_wq_11_maintenance_protocol_quest"],
    completed: "maintenance_protocol/completed_wq_11_maintenance_protocol",
    end: "WQ_11_END_1",
  },
  {
    folders: ["ava_debrief"],
    kind: "side",
    title: "WQ_12_AVA_DEBRIEF_TITLE",
    description: "WQ_12_AVA_DEBRIEF_DESCRIPTION",
    started: ["ava_debrief/started_ava_debrief_quest"],
    completed: "ava_debrief/completed_ava_debrief_quest",
    end: "WQ_12_AVA_DEBRIEF_END",
  },
  {
    folders: ["panopticon_security"],
    kind: "side",
    title: "WQ_13_PANOPTICON_SECURITY_TITLE",
    description: "WQ_13_PANOPTICON_SECURITY_DESCRIPTION",
    started: ["panopticon_security/started_panopticon_security_quest"],
    completed: "panopticon_security/completed_panopticon_security_quest",
    end: "WQ_13_PANOPTICON_SECURITY_END_1",
  },
  {
    folders: ["mini_quests/polaroid_camera"],
    kind: "mini",
    title: "MQ_01_POLAROID_CAMERA_TITLE",
    description: "MQ_01_POLAROID_CAMERA_DESCRIPTION",
  },
  { folders: ["mini_quests/taxi"], kind: "mini", title: "MQ_02_TAXI_TITLE", description: "MQ_02_TAXI_DESCRIPTION" },
  { folders: ["mini_quests/mysterious_dog"], kind: "mini", title: "MQ_03_TITLE", description: "MQ_03_DESCRIPTION" },
  {
    folders: ["mini_quests/cartography"],
    kind: "mini",
    title: "MQ_05_CARTOGRAPHY_TITLE",
    description: "MQ_05_CARTOGRAPHY_DESCRIPTION",
    completed: "mini_quests/cartography/completed_all_instances",
    end: "MQ_05_CARTOGRAPHY_END",
  },
  {
    folders: ["mini_quests/testing_facilities"],
    kind: "mini",
    title: "MQ_06_TESTING_FACILITY_TITLE",
    description: "MQ_06_TESTING_FACILITY_DESCRIPTION",
  },
  { folders: ["mini_quests/avas_favorites"], kind: "mini", title: "MQ_07_TITLE", description: "MQ_07_DESCRIPTION" },
  {
    folders: ["mini_quests/popes_research"],
    kind: "mini",
    title: "MQ_09_POPES_RESEARCH_TITLE",
    description: "MQ_09_POPES_RESEARCH_DESCRIPTION",
  },
];

/** Resonants defeated, named by the game's field report on each ("…: ER-C"). */
export const RESONANTS: { fact: string; report: string; quest?: string }[] = [
  { fact: "resonants/defeated_debris_resonant", report: "OPCON_DOC_RESONANT_REPORT_TKDEBRIS_NAME" },
  { fact: "resonants/defeated_heat_resonant", report: "OPCON_DOC_RESONANT_REPORT_HEAT_NAME", quest: "app_heat" },
  { fact: "resonants/defeated_mold_resonant", report: "OPCON_DOC_RESONANT_REPORT_MOLD_NAME", quest: "app_mold" },
  { fact: "resonants/defeated_astral_resonant", report: "OPCON_DOC_RESONANT_REPORT_ASTRAL_NAME", quest: "app_astral" },
  { fact: "resonants/defeated_dancer_resonant", report: "OPCON_DOC_RESONANT_REPORT_DANCER_NAME", quest: "app_dancer" },
  { fact: "resonants/defeated_psychic_resonant", report: "OPCON_DOC_RESONANT_REPORT_PSYCHIC_NAME", quest: "app_psychic" },
];

/** Leaf names of facts that record a choice or an outcome. */
const OUTCOME = /^(chose_|outcome_[a-z0-9]+$|end_\d+$|saved_|let_|returned_with_|all_civilians_died$|all_but_one_died$)/;
/** Leaf names of facts that are mere state, set before the quest is under way. */
const STATE_FLAG = /would_fail|^setup_|_active$/;

/** Text of a key in the string table; undefined when the game has none. */
export type TextOf = (key: string) => string | undefined;

const leafOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const label = (path: string) => path.replace(/_/g, " ").replace(/\//g, " › ");

function factsIn(facts: Set<string>, folder: string): string[] {
  const prefix = `quests/${folder}/`;
  return [...facts].filter((f) => f.startsWith(prefix));
}

function hasStarted(quest: QuestDef, facts: Set<string>): boolean {
  if (quest.started) return quest.started.some((f) => facts.has(`quests/${f}`));
  return quest.folders.some((folder) => factsIn(facts, folder).some((f) => !STATE_FLAG.test(leafOf(f))));
}

/** The part after the last colon of a report name ("…: ER-C" → "ER-C"). */
function designation(reportName: string): string {
  const parts = reportName.split(/[:：]\s*/);
  return parts[parts.length - 1].trim() || reportName.trim();
}

/**
 * Progress items of one save from its true facts (paths). Item texts are English with the
 * game's names in the string table's language; ids only depend on the facts.
 */
export function progressItems(facts: Set<string>, textOf: TextOf): ProgressItem[] {
  const items: ProgressItem[] = [];
  const titleOf = (quest: QuestDef) => textOf(quest.title)?.trim() || quest.folders[0];
  const startedMain: boolean[] = [];

  for (const quest of QUESTS) {
    const id = quest.folders[0];
    const isStarted = hasStarted(quest, facts);
    const isCompleted = quest.completed !== undefined && facts.has(`quests/${quest.completed}`);
    if (quest.kind === "main") startedMain.push(isStarted || isCompleted);
    if (!isStarted && !isCompleted) continue;
    const title = titleOf(quest);
    if (isCompleted) {
      const endKey = quest.ends?.find(([fact]) => facts.has(`quests/${fact}`))?.[1] ?? quest.end;
      const detail = endKey ? textOf(endKey) : undefined;
      items.push({ id: `quest:${id}:completed`, text: `Quest completed: «${title}»`, ...(detail ? { detail } : {}) });
    } else {
      const detail = quest.description ? textOf(quest.description) : undefined;
      items.push({
        id: `quest:${id}:started`,
        text: `Quest under way: «${title}»`,
        ...(detail ? { detail } : {}),
        isOngoing: true,
      });
    }
    const endFacts = new Set(quest.ends?.map(([fact]) => `quests/${fact}`));
    for (const folder of quest.folders) {
      for (const fact of factsIn(facts, folder)) {
        if (endFacts.has(fact) || !OUTCOME.test(leafOf(fact))) continue;
        items.push({
          id: `fact:${fact}`,
          text: `Choice or outcome recorded in «${title}»: ${label(fact.slice(`quests/${folder}/`.length))}`,
        });
      }
    }
  }

  // A main quest without a known completion fact is no longer under way once a later
  // part of the story has started. Nothing more is said about it.
  const mains = QUESTS.filter((q) => q.kind === "main");
  for (const item of items) {
    if (!item.isOngoing) continue;
    const index = mains.findIndex((q) => item.id === `quest:${q.folders[0]}:started`);
    if (index >= 0 && mains[index].completed === undefined && startedMain.slice(index + 1).some(Boolean)) {
      item.isOngoing = false;
    }
  }

  for (const resonant of RESONANTS) {
    if (!facts.has(`quests/${resonant.fact}`)) continue;
    const report = textOf(resonant.report);
    const quest = QUESTS.find((q) => q.folders[0] === resonant.quest);
    const name = report ? designation(report) : leafOf(resonant.fact).replace(/_/g, " ");
    items.push({
      id: `fact:quests/${resonant.fact}`,
      text: `Resonant defeated: ${name}${quest ? ` (quest «${titleOf(quest)}»)` : ""}`,
    });
  }
  return items;
}
