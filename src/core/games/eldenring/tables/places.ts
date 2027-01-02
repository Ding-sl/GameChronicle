/**
 * Names of the places, by map number: proper names only, from er-save-parser (MIT, © 2026 Daniel Zsebedits).
 * Two names joined by " & " share one map (12_07, 34_11 and 34_12 were completed).
 * See third-party/README.md.
 */
export const MAP_PLACES: Readonly<Record<string, string>> = {
  "10_00": "Stormveil Castle",
  "10_01": "Chapel of Anticipation",
  "11_00": "Leyndell, Royal Capital",
  "11_05": "Leyndell, Ashen Capital",
  "11_10": "Roundtable Hold",
  "12_01": "Ainsel River & Lake of Rot",
  "12_02": "Siofra River & Nokron, Eternal City",
  "12_03": "Deeproot Depths",
  "12_04": "Lake of Rot",
  "12_05": "Mohgwyn Palace",
  "12_07": "Siofra River & Nokron, Eternal City",
  "12_08": "Siofra River",
  "12_09": "Nokron, Eternal City",
  "13_00": "Crumbling Farum Azula",
  "14_00": "Academy of Raya Lucaria",
  "15_00": "Miquella's Haligtree",
  "16_00": "Volcano Manor",
  "18_00": "Stranded Graveyard",
  "19_00": "Elden Throne",
  "20_00": "Belurat, Tower Settlement",
  "20_01": "Enir-Ilim",
  "21_00": "Shadow Keep",
  "21_01": "Specimen Storehouse",
  "21_02": "Specimen Storehouse",
  "22_00": "Stone Coffin Fissure",
  "25_00": "Finger Birthing Grounds",
  "28_00": "Midra's Manse",
  "30_00": "Tombsward Catacombs",
  "30_01": "Impaler's Catacombs",
  "30_02": "Stormfoot Catacombs",
  "30_03": "Road's End Catacombs",
  "30_04": "Murkwater Catacombs",
  "30_05": "Black Knife Catacombs",
  "30_06": "Cliffbottom Catacombs",
  "30_07": "Wyndham Catacombs",
  "30_08": "Sainted Hero's Grave",
  "30_09": "Gelmir Hero's Grave",
  "30_10": "Auriza Hero's Grave",
  "30_11": "Deathtouched Catacombs",
  "30_12": "Unsightly Catacombs",
  "30_13": "Auriza Side Tomb",
  "30_14": "Minor Erdtree Catacombs",
  "30_15": "Caelid Catacombs",
  "30_16": "War-Dead Catacombs",
  "30_17": "Giant-Conquering Hero's Grave",
  "30_18": "Giants' Mountaintop Catacombs",
  "30_19": "Consecrated Snowfield Catacombs",
  "30_20": "Hidden Path to the Haligtree",
  "31_00": "Murkwater Cave",
  "31_01": "Earthbore Cave",
  "31_02": "Tombsward Cave",
  "31_03": "Groveside Cave",
  "31_04": "Stillwater Cave",
  "31_05": "Lakeside Crystal Cave",
  "31_06": "Academy Crystal Cave",
  "31_07": "Seethewater Cave",
  "31_09": "Volcano Cave",
  "31_10": "Dragonbarrow Cave",
  "31_11": "Sellia Hideaway",
  "31_12": "Cave of the Forlorn",
  "31_15": "Coastal Cave",
  "31_17": "Highroad Cave",
  "31_18": "Perfumer's Grotto",
  "31_19": "Sage's Cave",
  "31_20": "Abandoned Cave",
  "31_21": "Gaol Cave",
  "31_22": "Spiritcaller's Cave",
  "32_00": "Morne Tunnel",
  "32_01": "Limgrave Tunnels",
  "32_02": "Raya Lucaria Crystal Tunnel",
  "32_04": "Old Altus Tunnel",
  "32_05": "Altus Tunnel",
  "32_07": "Gael Tunnel",
  "32_08": "Sellia Crystal Tunnel",
  "32_11": "Yelough Anix Tunnel",
  "34_10": "Divine Tower of Limgrave",
  "34_11": "Carian Study Hall & Divine Tower of Liurnia",
  "34_12": "Sealed Tunnel & Divine Tower of West Altus",
  "34_13": "Divine Tower of Caelid",
  "34_14": "Divine Tower of East Altus",
  "34_15": "Isolated Divine Tower",
  "35_00": "Subterranean Shunning-Grounds",
  "39_20": "Ruin-Strewn Precipice",
  "40_00": "Fog Rift Catacombs",
  "40_01": "Scorpion River Catacombs",
  "40_02": "Darklight Catacombs",
  "41_00": "Belurat Gaol",
  "41_01": "Bonny Gaol",
  "41_02": "Lamenter's Gaol",
  "42_00": "Ruined Forge Lava Intake",
  "42_02": "Ruined Forge of Starfall Past",
  "42_03": "Taylew's Ruined Forge",
  "43_00": "Rivermouth Cave",
  "43_01": "Dragon's Pit",
  "45_00": "Royal Colosseum",
  "45_01": "Caelid Colosseum",
  "45_02": "Limgrave Colosseum",
};

/** Tiles of the open world (`<map>_<x>_<y>`) that lie in one area only. */
export const TILES_BY_AREA: Readonly<Record<string, string>> = {
  "Abyssal Woods":
    "61_50_42 61_51_42 61_52_41 61_52_42 61_52_43 61_53_41",
  "Altus Plateau":
    "60_36_51 60_37_51 60_38_51 60_38_52 60_38_53 60_39_50 60_39_51 60_39_52 60_39_54 60_40_50 60_40_51 60_40_52 60_40_53 60_40_54 60_40_55 60_41_50 60_41_51 60_41_52 60_41_53 60_41_54 60_41_55 60_42_54 60_42_55 60_43_54",
  "Ancient Ruins of Rauh":
    "61_46_48",
  "Bellum Highway":
    "60_36_48 60_37_49 60_38_48 60_38_49 60_39_49",
  "Caelid":
    "60_46_40 60_47_37 60_47_38 60_47_39 60_47_40 60_47_41 60_47_42 60_48_36 60_48_37 60_48_38 60_48_39 60_49_36 60_49_37 60_49_38 60_49_39 60_50_36 60_50_37 60_50_38 60_50_39 60_51_35 60_51_36 60_51_37 60_51_38 60_52_37 60_52_38 60_52_39 60_52_40 60_53_38 60_53_39",
  "Capital Outskirts":
    "60_42_50 60_42_51 60_42_52 60_42_53 60_43_50 60_43_51 60_43_52 60_43_53 60_44_52 60_44_53 60_45_51 60_45_52 60_45_53",
  "Cerulean Coast":
    "61_46_35 61_46_38 61_47_35 61_47_36 61_47_37 61_47_38 61_48_37 61_49_37 61_50_37",
  "Charo's Hidden Grave":
    "61_45_39",
  "Consecrated Snowfield":
    "60_46_55 60_46_57 60_47_55 60_47_56 60_47_57 60_47_58 60_48_54 60_48_55 60_48_56 60_48_57 60_48_58 60_49_54 60_49_55 60_49_56 60_49_57 60_50_55",
  "Enir-Ilim":
    "61_43_44 61_43_45 61_44_44",
  "Finger Ruins of Dheo":
    "61_53_45 61_53_46 61_53_47 61_54_45 61_54_46 61_54_47",
  "Finger Ruins of Rhia":
    "61_50_38 61_50_39 61_51_38 61_51_39",
  "Flame Peak":
    "60_51_52 60_51_53 60_51_54 60_52_52 60_52_53 60_52_54 60_53_52 60_53_53 60_53_54 60_54_53",
  "Foot of the Jagged Peak":
    "61_52_39",
  "Gravesite Plain":
    "61_44_41 61_44_43 61_45_40 61_45_41 61_45_42 61_45_43 61_45_44 61_46_41 61_46_42 61_46_44 61_47_42 61_47_43 61_47_44",
  "Greyoll's Dragonbarrow":
    "60_48_41 60_49_40 60_49_41 60_50_40 60_50_41 60_51_39 60_51_40 60_51_41 60_51_42 60_51_43 60_52_41 60_52_42 60_52_43",
  "Jagged Peak":
    "61_53_39 61_54_39 61_54_40 61_55_39",
  "Limgrave":
    "60_41_35 60_41_36 60_41_37 60_42_35 60_42_36 60_42_37 60_43_35 60_43_36 60_43_37 60_43_38 60_44_35 60_44_36 60_44_37 60_44_38 60_44_39 60_45_35 60_45_36 60_45_37 60_45_38 60_45_39 60_45_40 60_46_36 60_46_37 60_46_38",
  "Liurnia of the Lakes":
    "60_33_43 60_33_44 60_33_45 60_33_46 60_33_47 60_34_43 60_34_44 60_34_45 60_34_46 60_34_47 60_34_48 60_34_49 60_34_50 60_34_51 60_35_43 60_35_44 60_35_45 60_35_46 60_35_47 60_35_48 60_35_49 60_35_50 60_35_51 60_36_41 60_36_42 60_36_43 60_36_44 60_36_45 60_36_46 60_36_50 60_37_41 60_37_42 60_37_43 60_37_44 60_37_45 60_37_46 60_37_47 60_37_48 60_38_39 60_38_40 60_38_41 60_38_42 60_38_43 60_38_44 60_38_45 60_38_46 60_38_47 60_39_39 60_39_40 60_39_41 60_39_42 60_39_43 60_39_44 60_39_45 60_39_46 60_40_40",
  "Moonlight Altar":
    "60_33_40 60_33_41 60_34_41 60_35_41",
  "Mountaintops of the Giants":
    "60_48_51 60_49_52 60_49_53 60_51_55 60_51_56 60_51_57 60_51_58 60_52_55 60_52_56 60_52_57 60_52_58 60_53_55 60_53_57 60_53_58 60_54_55 60_54_56 60_54_57",
  "Mt. Gelmir":
    "60_35_52 60_35_53 60_35_54 60_36_52 60_36_53 60_36_54 60_37_53 60_37_54 60_37_55",
  "Rauh Base":
    "61_43_46 61_43_47 61_43_48 61_44_48 61_44_49 61_45_48 61_45_49 61_46_46 61_46_49 61_47_49 61_48_48",
  "Scadu Altus":
    "61_48_45 61_49_44 61_49_45 61_49_46 61_49_47 61_50_44 61_50_47 61_51_44 61_51_45 61_51_46 61_52_45 61_52_46",
  "Scaduview":
    "61_47_50 61_48_49 61_48_50 61_49_48 61_49_49 61_49_50 61_50_48 61_50_49 61_51_48 61_51_49 61_52_48 61_52_49 61_53_48 61_54_48",
  "Stormhill":
    "60_40_38 60_40_39 60_41_38 60_41_39 60_42_38 60_42_39 60_42_40 60_43_39 60_43_40",
  "Weeping Peninsula":
    "60_40_33 60_41_32 60_41_33 60_41_34 60_42_32 60_42_34 60_43_30 60_43_31 60_43_32 60_43_33 60_43_34 60_44_31 60_44_32 60_44_33 60_44_34 60_45_32 60_45_33 60_45_34",
};
