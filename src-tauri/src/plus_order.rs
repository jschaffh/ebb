//! Keeps the shorthand list in the config file in the order the app shows it.
//!
//! The merge in `config.rs` writes a key it already has in place and puts a new
//! one at the end, which is right for settings and wrong for a list: a trigger
//! renamed in the middle would be at the bottom after a restart. A line a
//! debater wrote above an entry by hand moves with it.

use serde_json::Value as Json;
use toml_edit::DocumentMut;

/// Puts `[plus.abbreviations]` in the order `config` has it.
pub fn keep(doc: &mut DocumentMut, config: &Json) {
    let Some(list) = config["plus"]["abbreviations"].as_object() else {
        return;
    };
    let Some(table) = doc
        .get_mut("plus")
        .and_then(|plus| plus.get_mut("abbreviations"))
        .and_then(|item| item.as_table_mut())
    else {
        return;
    };
    let place = |key: &str| list.keys().position(|k| k == key);
    table.sort_values_by(|a, _, b, _| place(a.get()).cmp(&place(b.get())));
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn order(toml: &str, config: &Json) -> Vec<String> {
        let mut doc: DocumentMut = toml.parse().unwrap();
        keep(&mut doc, config);
        let again: DocumentMut = doc.to_string().parse().unwrap();
        again["plus"]["abbreviations"]
            .as_table()
            .unwrap()
            .iter()
            .map(|(k, _)| k.to_string())
            .collect()
    }

    #[test]
    fn a_renamed_entry_stays_where_it_was() {
        let toml = "[plus.abbreviations]\n\"t/\" = \"Turn:\"\ndta = \"b\"\n\"turn/\" = \"Turn:\"\n";
        let config = json!({ "plus": { "abbreviations": {
            "turn/": "Turn:", "t/": "Turn:", "dta": "b"
        } } });
        assert_eq!(order(toml, &config), ["turn/", "t/", "dta"]);
    }

    #[test]
    fn a_comment_moves_with_its_entry() {
        let toml = "[plus.abbreviations]\na = \"1\"\n# mine\nb = \"2\"\n";
        let mut doc: DocumentMut = toml.parse().unwrap();
        keep(
            &mut doc,
            &json!({ "plus": { "abbreviations": { "b": "2", "a": "1" } } }),
        );
        assert_eq!(
            doc.to_string(),
            "[plus.abbreviations]\n# mine\nb = \"2\"\na = \"1\"\n"
        );
    }

    #[test]
    fn a_config_with_no_list_is_left_alone() {
        let toml = "theme = \"dark\"\n\n[plus]\nabbreviations_enabled = true\n";
        let mut doc: DocumentMut = toml.parse().unwrap();
        keep(&mut doc, &json!({ "theme": "dark" }));
        keep(
            &mut doc,
            &json!({ "plus": { "abbreviations": { "a": "1" } } }),
        );
        assert_eq!(doc.to_string(), toml);
    }
}
