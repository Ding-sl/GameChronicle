//! Which files of a backup folder set by the user may go to the recycle bin one by one: the
//! copies the app makes, known by their whole path below that folder. Such a folder may hold
//! anything, the game's own saves included. A game that is not listed has none.

struct Layout {
    /// Id of the game's module: its files are looked for in its own backup folder only.
    game: &'static str,
    /// Copies its story may do without (`unneededCopies` in its module). See `is_match`.
    unneeded: &'static [&'static str],
    /// Its other copies: only what is left of one cut short may go.
    kept: &'static [&'static str],
}

/// The names each module gives to its copies (`backup` in src/core/games/<game>/).
const LAYOUTS: &[Layout] = &[
    Layout {
        game: "skyrim-se",
        unneeded: &[
            "{name}_{id}/saves/{name}_{id}_{n}_{name}_{n}_{n}_{n}_{n}.ess",
            "{name}_{id}/saves/{name}_{id}_{n}_{name}_{n}_{n}_{n}_{n}.skse",
        ],
        kept: &[
            "{name}_{id}/DialogueHistory/{name}_{id}_{n}_{name}_{n}_{n}_{n}_{n}.json",
            "{name}_{id}/ConversationHistory/{name}_{id}_{n}_{name}_{n}_{n}_{n}_{n}.json",
        ],
    },
    Layout {
        game: "control-resonant",
        unneeded: &[],
        kept: &[
            "slot-{n}/{name}_{n}-header",
            "slot-{n}/{name}_{n}-persi-global",
            "slot-{n}/{name}_{n}-bundle-container",
            "slot-{n}/{name}_{n}-player",
        ],
    },
    Layout {
        game: "crimson-desert",
        unneeded: &["kliff/slot{n}_{s}-save.save", "kliff/slot{n}_{s}-lobby.save"],
        kept: &[],
    },
    Layout {
        game: "star-wars-galactic-racer",
        unneeded: &["shade/{s}-GriffinRun.{n}.{n}.sav"],
        kept: &["shade/{s}-GriffinSave.{n}.sav"],
    },
    Layout { game: "mass-effect-legendary-edition", unneeded: &[], kept: &["ME{n}-{name}/{s}-{name}.pcsav"] },
    Layout {
        game: "kingdom-come-2",
        unneeded: &["playline{n}/{name}_{s}.whs"],
        kept: &["playline{n}/{name}_{s}.unknown.whs"],
    },
    Layout {
        game: "mortal-shell-2",
        unneeded: &[],
        kept: &["slot-{n}/{s}-WorldState_{n}.sav", "slot-{n}-ng{n}/{s}-WorldState_{n}.sav"],
    },
    Layout { game: "stellar-blade", unneeded: &[], kept: &["run-{n}/{s}-StellarBladeSave.sav"] },
];

/// Whether `text` is, from end to end, what `pattern` says, whatever the case:
/// `{n}` digits, `{s}` a time in seconds (10 digits), `{hex}` hexadecimal digits, `{id}` 8 of
/// them, the same ones each time it comes back, `{name}` anything within one folder or file name.
fn is_match(pattern: &str, text: &str, known_id: Option<&str>) -> bool {
    let Some((token, rest)) = pattern.strip_prefix('{').and_then(|p| p.split_once('}')) else {
        let (mut expected, mut found) = (pattern.chars(), text.chars());
        return match (expected.next(), found.next()) {
            (None, None) => true,
            (Some(a), Some(b)) => a.eq_ignore_ascii_case(&b) && is_match(expected.as_str(), found.as_str(), known_id),
            _ => false,
        };
    };
    let (is_part, length): (fn(char) -> bool, Option<usize>) = match token {
        "n" => (|c| c.is_ascii_digit(), None),
        "s" => (|c| c.is_ascii_digit(), Some(10)),
        "hex" => (|c| c.is_ascii_hexdigit(), None),
        "id" => (|c| c.is_ascii_hexdigit(), Some(8)),
        "name" => (|c| c != '/', None),
        _ => return false,
    };
    text.char_indices().take_while(|(_, c)| is_part(*c)).enumerate().any(|(i, (at, c))| {
        if length.is_some_and(|length| length != i + 1) {
            return false;
        }
        let (part, after) = text.split_at(at + c.len_utf8());
        if token != "id" {
            return is_match(rest, after, known_id);
        }
        known_id.is_none_or(|id| id.eq_ignore_ascii_case(part)) && is_match(rest, after, Some(part))
    })
}

/// The copy a file was to become, when its name ends as `staging_file` makes it (`lib.rs`).
fn staged_copy(path: &str) -> Option<&str> {
    let is_number = |text: &str| !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit());
    let (copy, stamp) = path.strip_suffix(".tmp")?.rsplit_once('.')?;
    let (process, nanos) = stamp.split_once('-')?;
    (is_number(process) && is_number(nanos)).then_some(copy)
}

/// `below`: the path from the backup folder of `game`, its parts separated by `/`.
pub fn may_go(game: &str, below: &str) -> bool {
    LAYOUTS.iter().filter(|layout| layout.game == game).any(|layout| {
        let is_one_of = |patterns: &[&str], path: &str| patterns.iter().any(|pattern| is_match(pattern, path, None));
        is_one_of(layout.unneeded, below)
            || staged_copy(below).is_some_and(|copy| is_one_of(layout.unneeded, copy) || is_one_of(layout.kept, copy))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAVE: &str = "Save1_0A1B2C3D_0_4272796E6A61_Inn_Cell_000101_20261201100000_3_1";
    const CUT_SHORT: &str = ".1234-1790000000000000000.tmp";

    #[test]
    fn copies_a_story_may_do_without_can_go() {
        for (game, file) in [
            ("skyrim-se", format!("Brynja_0A1B2C3D/saves/{SAVE}.ess")),
            ("skyrim-se", format!("Bryn_ja_0a1b2c3d/saves/{SAVE}.SKSE")),
            ("crimson-desert", "kliff/slot100_1790000000-save.save".into()),
            ("crimson-desert", "kliff/slot0_1790000000-lobby.save".into()),
            ("star-wars-galactic-racer", "shade/1790000000-GriffinRun.0.6.sav".into()),
            ("kingdom-come-2", "playline0/autosave012_1790000000.whs".into()),
        ] {
            assert!(may_go(game, &file), "{file}");
            assert!(may_go(game, &format!("{file}{CUT_SHORT}")), "{file}");
            assert!(!may_go("another-game", &file), "{file}");
        }
    }

    #[test]
    fn of_the_other_copies_only_what_was_cut_short_can_go() {
        for (game, file) in [
            ("skyrim-se", format!("Brynja_0A1B2C3D/DialogueHistory/{SAVE}.json")),
            ("skyrim-se", format!("Brynja_0A1B2C3D/ConversationHistory/{SAVE}.json")),
            ("control-resonant", "slot-0/auto-1_1790000000-header".into()),
            ("control-resonant", "slot-0/return_1790000000-bundle-container".into()),
            ("star-wars-galactic-racer", "shade/1790000000-GriffinSave.6.sav".into()),
            ("mass-effect-legendary-edition", "ME1-Brynja_21_Soldier_050112_0a1b2c3/1790000000-Save_0001.pcsav".into()),
            ("kingdom-come-2", "playline0/autosave012_1790000000.unknown.whs".into()),
            ("mortal-shell-2", "slot-0/1790000000-WorldState_0.sav".into()),
            ("mortal-shell-2", "slot-0-ng1/1790000000-WorldState_0.sav".into()),
            ("stellar-blade", "run-3/1790000000-StellarBladeSave.sav".into()),
        ] {
            assert!(!may_go(game, &file), "{file}");
            assert!(may_go(game, &format!("{file}{CUT_SHORT}")), "{file}");
        }
    }

    #[test]
    fn nothing_else_can_go() {
        for (game, files) in [
            (
                "skyrim-se",
                vec![
                    format!("Brynja_0A1B2C3D/saves/{}.ess", SAVE.replace("0A1B2C3D", "0A1B2C3E")), // another character's
                    format!("Brynja_0A1B2C3G/saves/{SAVE}.ess"),
                    format!("Brynja_0A1B2C3D/{SAVE}.ess"),
                    format!("Brynja_0A1B2C3D/saves/more/{SAVE}.ess"),
                    format!("Brynja_0A1B2C3D/DialogueHistory/{SAVE}.ess"),
                    format!("Brynja_0A1B2C3D/saves/{SAVE}.ess.bak"),
                    format!("saves/{SAVE}.ess"),
                    format!("{SAVE}.ess"),
                    "Brynja_0A1B2C3D/saves/Save1.ess".into(),
                    "Brynja_0A1B2C3D/saves/notes.ess".into(),
                    format!("Brynja_0A1B2C3D/saves/notes.txt{CUT_SHORT}"),
                    format!("Brynja_0A1B2C3D/saves/{SAVE}.ess.tmp"),
                    format!("Brynja_0A1B2C3D/saves/{SAVE}.ess.1234.tmp"),
                    format!("Brynja_0A1B2C3D/saves/{SAVE}.ess.12a4-17.tmp"),
                ],
            ),
            (
                "crimson-desert",
                vec![
                    "unrelated/report_1790000000.save".into(),
                    "kliff/report_1790000000.save".into(),
                    "other/slot0_1790000000-save.save".into(),
                    "kliff/copies.json".into(),
                    format!("kliff/copies.json{CUT_SHORT}"),
                    "slot0/save.save".into(),
                ],
            ),
            (
                "star-wars-galactic-racer",
                vec!["1790000000-GriffinRun.0.6.sav".into(), "shade/GriffinRun.0.6.sav".into(), "shade/1790000000-Other.sav".into()],
            ),
            (
                "kingdom-come-2",
                vec!["playline0/autosave012.whs".into(), "other/autosave012_1790000000.whs".into(), "playline0/a/b_1790000000.whs".into()],
            ),
            ("mass-effect-legendary-edition", vec![format!("unrelated/report.txt{CUT_SHORT}")]),
        ] {
            for file in files {
                assert!(!may_go(game, &file), "{file}");
            }
        }
    }

    /// A slip in a pattern would only show as a refusal.
    #[test]
    fn patterns_use_known_tokens() {
        for pattern in LAYOUTS.iter().flat_map(|layout| layout.unneeded.iter().chain(layout.kept)) {
            for token in pattern.split('{').skip(1).map(|part| part.split('}').next()) {
                assert!(matches!(token, Some("n" | "s" | "hex" | "id" | "name")), "{pattern}");
            }
        }
    }
}
