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

/// The names each module gives to its copies (`backup` in src/core/games/<game>/): nothing the
/// regular expressions it knows them with would refuse, but for the case of the words.
const LAYOUTS: &[Layout] = &[
    Layout {
        game: "skyrim-se",
        unneeded: &["{name?}_{id}/saves/{a}{n}_{id}_{n:1}_{HEX?}_{name}_{n}_{n:14}_{n}_{n}.{ess|skse}"],
        kept: &["{name?}_{id}/{DialogueHistory|ConversationHistory}/{a}{n}_{id}_{n:1}_{HEX?}_{name}_{n}_{n:14}_{n}_{n}.json"],
    },
    Layout {
        game: "control-resonant",
        unneeded: &[],
        kept: &[
            "slot-{n}/{auto|key}-{n}_{s}-{header|persi-global|bundle-container|player}",
            "slot-{n}/return_{s}-{header|persi-global|bundle-container|player}",
        ],
    },
    Layout { game: "crimson-desert", unneeded: &["kliff/slot{n}_{s}-{save|lobby}.save"], kept: &[] },
    Layout {
        game: "star-wars-galactic-racer",
        unneeded: &["shade/{s}-GriffinRun.{n}.{n}.sav"],
        kept: &["shade/{s}-GriffinSave.{n}.sav"],
    },
    // Careers and saves have the names the game gives them.
    Layout { game: "mass-effect-legendary-edition", unneeded: &[], kept: &["ME{1|2|3}-{name}/{s}-{name}.pcsav"] },
    Layout {
        game: "kingdom-come-2",
        unneeded: &["playline{n}/{w}_{s}.whs"],
        kept: &["playline{n}/{w}_{s}.unknown.whs"],
    },
    Layout {
        game: "mortal-shell-2",
        unneeded: &[],
        kept: &["slot-{n}/{s}-WorldState_{n}.sav", "slot-{n}-ng{n}/{s}-WorldState_{n}.sav"],
    },
    Layout { game: "stellar-blade", unneeded: &[], kept: &["run-{n}/{s}-StellarBladeSave.sav"] },
    Layout {
        game: "the-long-dark",
        unneeded: &[],
        kept: &[
            "{survival|story}-{n}/{n:4}-{n:2}-{n:2}_{n:2}-{n:2}-{n:2}_{a}{n}",
            "records/{n:4}-{n:2}-{n:2}_{n:2}-{n:2}-{n:2}_{profile_survival|user001}",
            "records/{n:4}-{n:2}-{n:2}_{n:2}-{n:2}-{n:2}_{profile_survival|user001}.{n}",
        ],
    },
    Layout { game: "starfield", unneeded: &[], kept: &["{name?}_{id}/{a}{n?}_{id}{_|SM|M|S}{HEX}_{n:3}{n?}_{n:14}_{n}_{n}_{n}.sfs"] },
    Layout { game: "elden-ring", unneeded: &[], kept: &["sl2/{s}-{hex:16}.sl2", "co2/{s}-{hex:16}.co2", "err/{s}-{hex:16}.err"] },
    Layout {
        game: "baldurs-gate-3",
        unneeded: &[],
        kept: &[
            "{hex:8}-{hex:4}-{hex:4}-{hex:4}-{hex:12}/{name}_{s}_{n}.lsv",
            "{hex:8}-{hex:4}-{hex:4}-{hex:4}-{hex:12}/{name}_{s}.unknown.lsv",
        ],
    },
];

/// What a token of a pattern stands for: characters of one kind, and how many of them.
struct Token {
    is_part: fn(char) -> bool,
    /// None: one or more.
    count: Option<usize>,
    may_be_empty: bool,
}

/// `{n}` digits, `{s}` a time in seconds (10 digits), `{a}` letters, `{w}` letters, digits, `_` and
/// `-`, `{hex}` hexadecimal digits in lower case, `{HEX}` in upper case, `{id}` 8 of the latter,
/// the same ones each time it comes back, `{name}` anything within one folder or file name.
/// `{n:14}`: that many of them. `{HEX?}`: maybe none.
fn read_token(token: &str) -> Option<Token> {
    let (token, may_be_empty) = token.strip_suffix('?').map_or((token, false), |token| (token, true));
    let (kind, count) = match token.split_once(':') {
        Some((kind, count)) => (kind, Some(count.parse().ok()?)),
        None => (token, None),
    };
    let (is_part, own_count): (fn(char) -> bool, _) = match kind {
        "n" => (|c| c.is_ascii_digit(), None),
        "s" => (|c| c.is_ascii_digit(), Some(10)),
        "a" => (|c| c.is_ascii_alphabetic(), None),
        "w" => (|c| c.is_ascii_alphanumeric() || c == '_' || c == '-', None),
        "hex" => (|c| matches!(c, '0'..='9' | 'a'..='f'), None),
        "HEX" => (|c| matches!(c, '0'..='9' | 'A'..='F'), None),
        "id" => (|c| matches!(c, '0'..='9' | 'A'..='F'), Some(8)),
        "name" => (|c| c != '/', None),
        _ => return None,
    };
    Some(Token { is_part, count: count.or(own_count), may_be_empty })
}

/// `text` without `word` at its start, whatever the case, as Windows compares names.
fn strip_word<'a>(text: &'a str, word: &str) -> Option<&'a str> {
    let (start, after) = text.split_at_checked(word.len())?;
    start.eq_ignore_ascii_case(word).then_some(after)
}

/// Whether `text` is, from end to end, what `pattern` says: words as they are, tokens
/// (`read_token`), and `{one|another}`, one of these words.
fn is_match(pattern: &str, text: &str, known_id: Option<&str>) -> bool {
    let Some((word, rest)) = pattern.split_once('{') else {
        return text.eq_ignore_ascii_case(pattern);
    };
    let (Some(text), Some((token, rest))) = (strip_word(text, word), rest.split_once('}')) else {
        return false;
    };
    if token.contains('|') {
        return token.split('|').any(|word| strip_word(text, word).is_some_and(|after| is_match(rest, after, known_id)));
    }
    let Some(Token { is_part, count, may_be_empty }) = read_token(token) else {
        return false;
    };
    if may_be_empty && is_match(rest, text, known_id) {
        return true;
    }
    text.char_indices().take_while(|(_, c)| is_part(*c)).enumerate().any(|(i, (at, c))| {
        if count.is_some_and(|count| count != i + 1) {
            return false;
        }
        let (part, after) = text.split_at(at + c.len_utf8());
        if token != "id" {
            return is_match(rest, after, known_id);
        }
        known_id.is_none_or(|id| id == part) && is_match(rest, after, Some(part))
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
            ("skyrim-se", format!("Bryn_ja_0A1B2C3D/saves/{SAVE}.SKSE")),
            ("skyrim-se", format!("_0A1B2C3D/saves/{}.ess", SAVE.replace("4272796E6A61", ""))), // a name not known yet
            ("crimson-desert", "kliff/slot100_1790000000-save.save".into()),
            ("crimson-desert", "kliff/slot0_1790000000-lobby.save".into()),
            ("star-wars-galactic-racer", "shade/1790000000-GriffinRun.0.6.sav".into()),
            ("kingdom-come-2", "playline0/autosave012_1790000000.whs".into()),
            ("kingdom-come-2", "playline12/Quick-save_1_1790000000.whs".into()),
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
            ("control-resonant", "slot-2/key-12_1790000000-persi-global".into()),
            ("star-wars-galactic-racer", "shade/1790000000-GriffinSave.6.sav".into()),
            ("mass-effect-legendary-edition", "ME1-Brynja_21_Soldier_050112_0a1b2c3/1790000000-Save_0001.pcsav".into()),
            ("kingdom-come-2", "playline0/autosave012_1790000000.unknown.whs".into()),
            ("mortal-shell-2", "slot-0/1790000000-WorldState_0.sav".into()),
            ("mortal-shell-2", "slot-0-ng1/1790000000-WorldState_0.sav".into()),
            ("stellar-blade", "run-3/1790000000-StellarBladeSave.sav".into()),
            ("the-long-dark", "survival-1790000000/2026-12-01_10-00-00_sandbox1".into()),
            ("the-long-dark", "story-2/2026-12-01_10-00-00_story2".into()),
            ("the-long-dark", "records/2026-12-01_10-00-00_profile_survival".into()),
            ("the-long-dark", "records/2026-12-01_10-00-00_user001.2".into()),
            ("starfield", "Brynja_0A1B2C3D/Save3_0A1B2C3D_4272796E6A61_000340_20261201100000_3_0_4.sfs".into()),
            ("starfield", "Brynja_0A1B2C3D/Autosave1_0A1B2C3DM4272796E6A61_000340_20261201100000_3_0_4.sfs".into()),
            ("elden-ring", "sl2/1790000000-0a1b2c3d4e5f6071.sl2".into()),
            ("elden-ring", "co2/1790000000-0a1b2c3d4e5f6071.co2".into()),
            ("elden-ring", "err/1790000000-0a1b2c3d4e5f6071.err".into()),
            ("baldurs-gate-3", "0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5f/QuickSave_7_1790000000_120.lsv".into()),
            ("baldurs-gate-3", "0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5f/QuickSave_7_1790000000.unknown.lsv".into()),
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
                    "Brynja_0A1B2C3D/saves/report_0A1B2C3D_0_accounting_1_2_3_4.ess".into(),
                    "Brynja_0A1B2C3D/saves/report1_0A1B2C3D_0_4272796E6A61_Inn_1_2_3_4.ess".into(),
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
                    "kliff/slot_1790000000-save.save".into(),
                    "kliff/slot0_179000000-save.save".into(),
                    "kliff/slot0_1790000000-notes.save".into(),
                    "slot0/save.save".into(),
                ],
            ),
            (
                "star-wars-galactic-racer",
                vec!["1790000000-GriffinRun.0.6.sav".into(), "shade/GriffinRun.0.6.sav".into(), "shade/1790000000-Other.sav".into()],
            ),
            (
                "kingdom-come-2",
                vec!["playline0/autosave012.whs".into(), "other/autosave012_1790000000.whs".into(), "playline0/a/b_1790000000.whs".into(), "playline0/my report_1790000000.whs".into()],
            ),
            (
                "control-resonant",
                vec![format!("slot-0/report_1790000000-header{CUT_SHORT}"), format!("slot-0/auto_1790000000-header{CUT_SHORT}")],
            ),
            (
                "mass-effect-legendary-edition",
                vec![format!("unrelated/report.txt{CUT_SHORT}"), format!("ME4-Brynja/1790000000-Save_0001.pcsav{CUT_SHORT}")],
            ),
        ] {
            for file in files {
                assert!(!may_go(game, &file), "{file}");
            }
        }
    }

    /// A save's name part by part, each as Skyrim's module would not know it.
    #[test]
    fn a_name_the_module_does_not_know_cannot_go() {
        let parts: Vec<&str> = SAVE.split('_').collect();
        for (at, wrong) in [
            (0, "Save"), (0, "1"), (0, "Save-1"), (1, "0a1b2c3d"), (2, "12"), (2, "x"), (3, "Brynja"), (3, "4272796e6a61"),
            (4, ""), (6, "1h20"), (7, "2026120110000"), (7, "202612011000000"), (8, "x"), (9, ""),
        ] {
            // The cell may hold anything, and is in two parts here.
            let name = if at == 4 { SAVE.replace("Inn_Cell", wrong) } else {
                parts.iter().enumerate().map(|(i, part)| if i == at { wrong } else { part }).collect::<Vec<_>>().join("_")
            };
            assert!(!may_go("skyrim-se", &format!("Brynja_0A1B2C3D/saves/{name}.ess")), "{name}");
            assert!(!may_go("skyrim-se", &format!("Brynja_0A1B2C3D/DialogueHistory/{name}.json{CUT_SHORT}")), "{name}");
        }
    }

    #[test]
    fn tokens_take_what_they_say() {
        for (pattern, taken, refused) in [
            ("{n:4}-{n:2}", "2026-12", "2026-1"),
            ("{hex:4}", "0a1b", "0A1B"),
            ("{HEX:4}", "0A1B", "0a1b"),
            ("a{HEX?}b", "ab", "a1"),
            ("{id}-{id}", "0A1B2C3D-0A1B2C3D", "0A1B2C3D-0A1B2C3E"),
            ("{save|lobby}.save", "LOBBY.save", "lobbys.save"),
            ("{w}", "a_1-b", "a b"),
            ("{name}", "é b", "a/b"),
        ] {
            assert!(is_match(pattern, taken, None), "{pattern}");
            assert!(!is_match(pattern, refused, None), "{pattern}");
        }
        assert!(!is_match("ab{n}", "é1", None)); // not cut inside a character
    }

    /// A slip in a pattern would only show as a refusal.
    #[test]
    fn patterns_use_known_tokens() {
        for pattern in LAYOUTS.iter().flat_map(|layout| layout.unneeded.iter().chain(layout.kept)) {
            for token in pattern.split('{').skip(1).map(|part| part.split('}').next()) {
                assert!(token.is_some_and(|token| token.contains('|') || read_token(token).is_some()), "{pattern}");
            }
        }
    }
}
