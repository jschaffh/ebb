//! `[plus]` in the config file, written so that nothing a debater put there by
//! hand is lost.
//!
//! The merge in `config.rs` takes every nested table as the app's own and prunes
//! what the app did not send. That would delete a setting a newer ebb+ added,
//! and a theme or a trigger with a typo in it, which the app cannot read and so
//! does not have. Here only the two lists have a membership the app decides, and
//! the app names the entries in them that it left alone.

use std::collections::HashMap;

use serde_json::{Map, Value as Json};
use toml_edit::{Item, Table};

/// The tables whose entries a debater adds and removes in Settings.
const LISTS: [&str; 2] = ["abbreviations", "themes"];

/// What the app sends beside the settings and is not one: by list, the entries
/// it could not use.
const UNREAD: &str = "unread";

/// Merges what the app sent for `[plus]` into the file.
pub fn merge(file: &mut Table, plus: &Map<String, Json>) {
    let Some(table) = table_at(file, "plus", plus) else {
        return;
    };
    for (key, val) in plus {
        if key != UNREAD {
            set(table, key, val);
        }
    }
    for name in LISTS {
        let Some(sent) = plus.get(name).and_then(Json::as_object) else {
            continue;
        };
        let Some(list) = table.get_mut(name).and_then(Item::as_table_mut) else {
            continue;
        };
        let unread = plus.get(UNREAD).and_then(|u| u[name].as_array());
        let left_alone = |key: &str| unread.is_some_and(|u| u.iter().any(|k| k == key));
        list.retain(|key, _| sent.contains_key(key) || left_alone(key));
        if name == "abbreviations" {
            in_order(list, sent);
        }
    }
}

/// Sets one value, and a table one entry at a time: an entry the app did not
/// send stays where it is, and JSON `null` takes one out.
fn set(table: &mut Table, key: &str, val: &Json) {
    match val {
        Json::Null => {
            table.remove(key);
        }
        Json::Object(inner) => {
            if let Some(sub) = table_at(table, key, inner) {
                for (k, v) in inner {
                    set(sub, k, v);
                }
            }
        }
        _ => crate::config::set_scalar(table, key, val),
    }
}

/// The table under `key`, made if there is none. One written on a single line,
/// `{ like = "this" }`, is spread out with everything in it. Anything else there
/// is something the app could not read, and is only written over for something.
fn table_at<'a>(
    parent: &'a mut Table,
    key: &str,
    sent: &Map<String, Json>,
) -> Option<&'a mut Table> {
    let item = parent
        .entry(key)
        .or_insert_with(|| Item::Table(Table::new()));
    if let Some(inline) = item.as_inline_table() {
        *item = Item::Table(inline.clone().into_table());
    } else if !item.is_table() && !sent.is_empty() {
        *item = Item::Table(Table::new());
    }
    item.as_table_mut()
}

/// Puts the shorthand list in the order the app has it. The file keeps a key it
/// already holds in place and takes a new one at the end, so a trigger renamed
/// in the middle would be at the bottom after a restart. A line written above an
/// entry by hand moves with it, and an entry the app could not use stays behind
/// the one it follows.
fn in_order(list: &mut Table, sent: &Map<String, Json>) {
    let places: HashMap<&str, usize> = sent.keys().map(String::as_str).zip(1..).collect();
    let mut after = 0;
    let at: HashMap<String, usize> = list
        .iter()
        .map(|(key, _)| {
            after = places.get(key).copied().unwrap_or(after);
            (key.to_string(), after)
        })
        .collect();
    // The sort goes into a trigger written with a dot and no quotes, which TOML
    // reads as a table, and asks about the keys in there too. They have no place.
    list.sort_values_by(|a, _, b, _| at.get(a.get()).cmp(&at.get(b.get())));
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use toml_edit::DocumentMut;

    fn merged(toml: &str, plus: Json) -> String {
        let mut doc: DocumentMut = toml.parse().unwrap();
        merge(doc.as_table_mut(), plus.as_object().unwrap());
        doc.to_string()
    }

    /// What the app sends, over and above what a test is about.
    fn sent(mut plus: Json, unread: Json) -> Json {
        plus["unread"] = unread;
        plus
    }

    #[test]
    fn settings_this_version_does_not_know_are_kept() {
        let toml = "\
[plus]
scout_mode = \"on\"
ai_enabled = false

[plus.macros]
m = \"macro\"

[plus.ai_models]
anthropic = \"claude-a\"
later = \"a/b\"
";
        let out = merged(
            toml,
            json!({
                "ai_enabled": true,
                "theme": null,
                "abbreviations": {},
                "ai_models": { "anthropic": "claude-a" },
            }),
        );
        let kept = toml.replace("ai_enabled = false", "ai_enabled = true");
        assert_eq!(out, kept + "\n[plus.abbreviations]\n");
    }

    /// The app leaves out what it cannot use, and says which: a table with a
    /// name it does not allow, and one with a color missing a digit.
    #[test]
    fn a_theme_it_could_not_read_is_left_exactly_as_it_was() {
        let toml = "\
[plus]
theme = \"ocean\"

[plus.themes.Ocean]
name = 'Ocean'

# nearly right
[plus.themes.ocean]
name = \"Ocean\"

[plus.themes.ocean.colors]
sheet = \"#fffff\" # white
made = 2026-01-01
";
        let plus = json!({ "theme": "ocean", "themes": {} });
        let unread = json!({ "abbreviations": [], "themes": ["Ocean", "ocean"] });
        assert_eq!(merged(toml, sent(plus, unread)), toml);
    }

    #[test]
    fn a_theme_deleted_in_the_app_is_gone_from_the_file() {
        let toml = "\
[plus.themes.ocean]
name = \"Ocean\"

[plus.themes.ocean.colors]
sheet = \"#ffffff\"

[plus.themes.sand]
name = \"Sand\"
";
        let plus = json!({ "themes": { "sand": { "name": "Sand" } } });
        assert_eq!(
            merged(toml, plus),
            "\n[plus.themes.sand]\nname = \"Sand\"\n"
        );
    }

    #[test]
    fn what_a_later_version_put_in_a_theme_is_kept() {
        let toml = "[plus.themes.ocean]\nname = \"Ocean\"\nfont = \"times\"\n";
        let plus = json!({ "themes": { "ocean": { "name": "Deep" } } });
        assert_eq!(merged(toml, plus), toml.replace("Ocean", "Deep"));
    }

    #[test]
    fn a_table_written_on_one_line_keeps_what_is_in_it() {
        let toml = "[plus]\nthemes = { sand = { name = \"Sand\", font = \"times\" }, Bad = 1 }\n";
        let plus = json!({ "themes": { "sand": { "name": "Sand" } } });
        let unread = json!({ "themes": ["Bad"] });
        let out: DocumentMut = merged(toml, sent(plus, unread)).parse().unwrap();
        let themes = &out["plus"]["themes"];
        assert_eq!(themes["sand"]["font"].as_str(), Some("times"));
        assert_eq!(themes["Bad"].as_integer(), Some(1));
    }

    #[test]
    fn a_list_that_is_no_table_is_not_written_over_with_nothing() {
        let toml = "[[plus.themes]]\nname = \"Ocean\"\n";
        assert_eq!(merged(toml, json!({ "themes": {} })), toml);
        let out = merged(toml, json!({ "themes": { "sand": { "name": "Sand" } } }));
        assert_eq!(
            out,
            "[plus.themes]\n\n[plus.themes.sand]\nname = \"Sand\"\n"
        );
    }

    fn order(toml: &str, plus: Json) -> Vec<String> {
        let again: DocumentMut = merged(toml, plus).parse().unwrap();
        again["plus"]["abbreviations"]
            .as_table()
            .unwrap()
            .iter()
            .map(|(k, _)| k.to_string())
            .collect()
    }

    #[test]
    fn a_renamed_trigger_stays_where_it_was() {
        let toml = "[plus.abbreviations]\n\"t/\" = \"Turn:\"\n\"nu/\" = \"a\"\ndta = \"b\"\n";
        let plus = json!({ "abbreviations": { "turn/": "Turn:", "nu/": "a", "dta": "b" } });
        assert_eq!(order(toml, plus), ["turn/", "nu/", "dta"]);
    }

    #[test]
    fn a_trigger_it_could_not_use_stays_behind_the_one_it_follows() {
        let toml = "[plus.abbreviations]\na = \"1\"\n\"two words\" = \"x\"\nb = \"2\"\nc = \"\"\n";
        let plus = json!({ "abbreviations": { "b": "2", "a": "1" } });
        let unread = json!({ "abbreviations": ["two words", "c"] });
        assert_eq!(
            order(toml, sent(plus, unread)),
            ["b", "c", "a", "two words"]
        );
    }

    /// Without the quotes TOML reads `u.s` and `u.n` as a table `u` of two, which
    /// the app can only say it left alone.
    #[test]
    fn triggers_with_a_dot_and_no_quotes_are_left_as_they_were() {
        let toml = "\
[plus.abbreviations]
b = \"2\"
u.s = \"United States\" # mine
u.n = \"United Nations\"
w.r.t = \"with respect to\"
w.o = \"without\"
a = \"1\"
";
        let unread = json!({ "abbreviations": ["u", "w"] });
        let plus = json!({ "abbreviations": { "b": "2", "a": "1" } });
        assert_eq!(merged(toml, sent(plus, unread.clone())), toml);
        let plus = json!({ "abbreviations": { "a": "1", "b": "2" } });
        assert_eq!(order(toml, sent(plus, unread)), ["a", "b", "u", "w"]);
    }

    #[test]
    fn a_comment_moves_with_its_entry() {
        let toml = "[plus.abbreviations]\na = \"1\"\n# mine\nb = \"2\"\n";
        assert_eq!(
            merged(toml, json!({ "abbreviations": { "b": "2", "a": "1" } })),
            "[plus.abbreviations]\n# mine\nb = \"2\"\na = \"1\"\n"
        );
    }
}
