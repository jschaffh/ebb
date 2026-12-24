//! What ebb+ is called, and the names it keeps its own files under.
//!
//! ebb+ installs beside ebb, so anything the two would both write to needs a
//! name of its own: the settings folder and the CardMirror handshake. Nothing
//! that crosses to another machine is named here. The protocol, the pairing
//! salt and the ticket prefix say `ebb` in both apps, because that is what lets
//! a round be shared between them.

use std::path::{Path, PathBuf};

/// The name a debater reads.
pub const NAME: &str = "ebb+";

/// The name in a path or an id, where a plus sign is not safe.
pub const SLUG: &str = "ebb-plus";

/// The CardMirror handshake files, which carry the app id as their name.
pub const IDENTITY_FILE: &str = "ebb-plus.json";
pub const SESSION_FILE: &str = "ebb-plus.session.json";

/// What the overlay config makes this app to the system.
const IDENTIFIER: &str = "io.github.jschaffh.ebb-plus";

/// Refuses to start a build made without `tauri.plus.conf.json`.
///
/// Such a build is called ebb+ and carries ebb's identifier and ebb's update
/// address, so it would install over ebb and then update itself into it.
/// Stopping at launch is what makes that a mistake somebody sees.
pub fn built_as_ebb_plus<R: tauri::Runtime>(context: tauri::Context<R>) -> tauri::Context<R> {
    assert_eq!(
        context.config().identifier,
        IDENTIFIER,
        "built without --config src-tauri/tauri.plus.conf.json; use the desktop: scripts"
    );
    context
}

/// The folder ebb keeps its settings in, beside this app's own.
const EBB_SLUG: &str = "ebb";

/// Where ebb keeps its settings, given where this app does. What is in there is
/// ebb's: it is read, and the one thing written there is `write_ebb_sidecar`'s.
pub fn ebb_dir(dir: &Path) -> Option<PathBuf> {
    dir.parent().map(|p| p.join(EBB_SLUG))
}

/// Switches that put an app on the network. Being asked again is the point:
/// consent given to ebb was not given to this app, and the firewall prompt has
/// to arrive when a debater turns sharing on here.
const NOT_CARRIED: [&str; 2] = ["collab_enabled", "collab_listen"];

/// Brings ebb's settings and recent flows over, once, on the first launch.
///
/// The folder itself is the marker: it does not exist until the app has run, so
/// deleting a settings file later starts from defaults and not from ebb again.
/// `identity.key` stays behind, because two running apps cannot share one
/// endpoint. A failure costs the copy and nothing else.
pub fn adopt_ebb_settings(dir: &Path) {
    if dir.exists() {
        return;
    }
    let Some(ebb) = ebb_dir(dir) else {
        return;
    };
    if let Ok(config) = std::fs::read_to_string(ebb.join("config.toml")) {
        if let Some(kept) = without_network_switches(&config) {
            let _ = crate::flowfile::write_atomic(&dir.join("config.toml"), kept.as_bytes());
        }
    }
    if let Ok(recents) = std::fs::read(ebb.join("recents.json")) {
        let _ = crate::flowfile::write_atomic(&dir.join("recents.json"), &recents);
    }
}

/// The settings without the switches that are not carried, comments intact.
/// Nothing for a file that does not parse, which would only fail again here.
///
/// The automatic update check is one of them, and sits in a table of its own.
fn without_network_switches(config: &str) -> Option<String> {
    let mut doc: toml_edit::DocumentMut = config.parse().ok()?;
    for key in NOT_CARRIED {
        doc.remove(key);
    }
    if let Some(update) = doc.get_mut("update").and_then(|t| t.as_table_like_mut()) {
        update.remove("auto_check_enabled");
    }
    Some(doc.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn home(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ebb-brand-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("ebb")).unwrap();
        dir
    }

    #[test]
    fn the_first_launch_brings_settings_and_recents_over() {
        let home = home("first");
        fs::write(
            home.join("ebb/config.toml"),
            "# mine\ntheme = \"dark\"\ncollab_enabled = true\ncollab_listen = true\n\n\
             [update]\nauto_check_enabled = true\n",
        )
        .unwrap();
        fs::write(home.join("ebb/recents.json"), "{\"flows\":[]}").unwrap();
        fs::write(home.join("ebb/identity.key"), "secret").unwrap();

        let dir = home.join(SLUG);
        adopt_ebb_settings(&dir);

        let config = fs::read_to_string(dir.join("config.toml")).unwrap();
        assert!(config.contains("theme = \"dark\""), "{config}");
        assert!(config.contains("# mine"), "comments kept: {config}");
        assert!(!config.contains("collab_"), "asked again here: {config}");
        assert!(!config.contains("auto_check"), "so is this: {config}");
        assert!(dir.join("recents.json").exists());
        assert!(!dir.join("identity.key").exists(), "an identity of its own");
        // ebb keeps everything it had.
        assert!(fs::read_to_string(home.join("ebb/config.toml"))
            .unwrap()
            .contains("collab_enabled = true"));
    }

    #[test]
    fn the_update_check_is_left_behind_however_it_is_written() {
        for config in [
            "[update]\nauto_check_enabled = true\nlast_checked = 7\n",
            "update = { auto_check_enabled = true, last_checked = 7 }\n",
            "update.auto_check_enabled = true\nupdate.last_checked = 7\n",
        ] {
            let kept = without_network_switches(config).unwrap();
            assert!(!kept.contains("auto_check"), "{kept}");
            assert!(kept.contains("last_checked = 7"), "{kept}");
        }
        assert_eq!(
            without_network_switches("update = 7\n").unwrap(),
            "update = 7\n"
        );
    }

    #[test]
    fn a_later_launch_copies_nothing() {
        let home = home("later");
        fs::write(home.join("ebb/config.toml"), "theme = \"dark\"\n").unwrap();
        let dir = home.join(SLUG);
        fs::create_dir_all(&dir).unwrap();
        adopt_ebb_settings(&dir);
        assert!(!dir.join("config.toml").exists());
    }

    #[test]
    fn a_machine_without_ebb_starts_clean() {
        let home = home("none");
        let dir = home.join(SLUG);
        adopt_ebb_settings(&dir);
        assert!(!dir.exists());
    }

    /// What two installs say to each other. Renaming any of these would leave
    /// ebb+ unable to share a round with ebb, or to read a code or a ticket
    /// from it.
    #[test]
    fn the_names_on_the_wire_are_ebbs() {
        assert_eq!(crate::collab::ALPN, b"ebb/flow/1");
        assert_eq!(crate::pairing::SALT, b"ebb-pair-v1");
    }
}
