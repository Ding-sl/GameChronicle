import { describe, expect, it } from "vitest";
import { progressItems } from "../src/core/games/control/quests";

// Stand-ins for the game's string table: the test checks which keys are used.
const TEXTS: Record<string, string> = {
  DQ_S1P1_WAKE_UP_TITLE: "Wake Up",
  DQ_S1P1_WAKE_UP_DESCRIPTION: "Wake up description",
  DQ_S1P1_WAKE_UP_END: "Wake up summary",
  DQ_S3P1A_TITLE: "Welcome",
  dq_s3p1c_rescue_mission: "Rescue",
  DQ_S3P1C_DESCRIPTION: "Rescue description",
  WQ_02_T_ID: "Body Hopper",
  WQ_02_END_1: "Ending one",
  WQ_02_END_3: "Ending three",
  APP_HEAT_T: "The Heat Resonant",
  OPCON_DOC_RESONANT_REPORT_HEAT_NAME: "Field report: RE-H",
  OPCON_DOC_RESONANT_REPORT_TKDEBRIS_NAME: "Field report: RE-D",
};
const textOf = (key: string) => TEXTS[key];
const items = (facts: string[]) => progressItems(new Set(facts), textOf);

describe("progressItems", () => {
  it("shows a quest under way with its description", () => {
    expect(items(["quests/wake_up/started_wake_up_quest"])).toEqual([
      { id: "quest:wake_up:started", text: "Quest under way: «Wake Up»", detail: "Wake up description", isOngoing: true },
    ]);
  });

  it("shows a completed quest with its ending summary, keeping the same id across saves", () => {
    expect(items(["quests/wake_up/started_wake_up_quest", "quests/outside_oh/completed_act_1"])).toEqual([
      { id: "quest:wake_up:completed", text: "Quest completed: «Wake Up»", detail: "Wake up summary" },
    ]);
  });

  it("picks the ending summary from the outcome fact", () => {
    const list = items([
      "quests/body_hopper/started_body_hopper_quest",
      "quests/body_hopper/completed_body_hopper_quest",
      "quests/body_hopper/outcomes/end_3",
    ]);
    expect(list).toEqual([{ id: "quest:body_hopper:completed", text: "Quest completed: «Body Hopper»", detail: "Ending three" }]);
  });

  it("lists choices and outcomes by their label", () => {
    const list = items(["quests/body_hopper/started_body_hopper_quest", "quests/body_hopper/warehouse/chose_help"]);
    expect(list[1]).toEqual({
      id: "fact:quests/body_hopper/warehouse/chose_help",
      text: "Choice or outcome recorded in «Body Hopper»: warehouse › chose help",
    });
  });

  it("does not start a quest from its explicit start fact's absence", () => {
    expect(items(["quests/rescue_mission/knows_about_hiss_building"])).toEqual([]);
  });

  it("ignores mere state flags when a quest has no start fact", () => {
    expect(items(["quests/evacuation/puzzle/machine_interact_would_fail"])).toEqual([]);
    expect(items(["quests/evacuation/talked_to_gate_rangers"])[0]).toMatchObject({ id: "quest:evacuation:started" });
  });

  it("ends a main quest without completion fact once a later part of the story starts", () => {
    const list = items(["quests/evacuation/talked_to_gate_rangers", "quests/rescue_mission/started_rescue_mission"]);
    expect(list.find((i) => i.id === "quest:evacuation:started")?.isOngoing).toBe(false);
    expect(list.find((i) => i.id === "quest:rescue_mission:started")?.isOngoing).toBe(true);
  });

  it("names defeated Resonants by their report designation", () => {
    expect(items(["quests/resonants/defeated_debris_resonant", "quests/resonants/defeated_heat_resonant"])).toEqual([
      { id: "fact:quests/resonants/defeated_debris_resonant", text: "Resonant defeated: RE-D" },
      { id: "fact:quests/resonants/defeated_heat_resonant", text: "Resonant defeated: RE-H (quest «The Heat Resonant»)" },
    ]);
  });

  it("leaves out tutorials, encounters, bounties and collectibles", () => {
    expect(items(["tutorials/x", "encounters/y", "bounties/z", "collectibles/w", "vending_machines/v"])).toEqual([]);
  });
});
