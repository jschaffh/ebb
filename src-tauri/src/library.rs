//! The flows folder, read as a list to search.
//!
//! One command, run when a debater opens the finder and never before: there is
//! no index on disk and nothing watches the folder. It reads what Round Info
//! holds plus the sheet titles, and leaves the cells where they are, so a
//! season of flows costs a few hundred kilobytes rather than the flows
//! themselves.
//!
//! A flow whose contents a sync client has moved to the cloud is listed by name
//! and never opened, because opening it is what downloads it.

use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::LazyLock;
use std::time::SystemTime;

use parking_lot::Mutex;
use serde::{Deserialize, Deserializer, Serialize};

/// A larger file is listed by name alone. The size `read_flow_file` refuses to
/// open, so nothing findable by its contents is unopenable for being too big.
const MAX_FLOW_BYTES: u64 = 64 * 1024 * 1024;

/// The version envelope this build can open, `FLOW_FILE_VERSION` in
/// `flowFile.ts`.
const FLOW_FILE_VERSION: f64 = 3.0;

/// What one search will walk. The folder is the debater's to choose, so it can
/// be a whole home directory, and the walk has to end there too.
struct Limits {
    flows: usize,
    /// Everything the walk passes, flow or not.
    entries: usize,
    /// Folders below the flows folder. 0 reads the folder alone.
    depth: usize,
}

const LIMITS: Limits = Limits {
    flows: 5_000,
    entries: 200_000,
    depth: 8,
};

// --- What the finder gets ----------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowListing {
    flows: Vec<ListedFlow>,
    /// The walk stopped at its limit, so some flows are missing from the list.
    over_count: bool,
    /// Some folders sit deeper than the walk goes.
    over_depth: bool,
    /// Folders inside the flows folder that were passed over: ones the OS would
    /// not open, and ones whose own listing is still in the cloud.
    unread_folders: usize,
    /// There is no such folder. A first launch looks like this, and so does a
    /// folder on a drive that is not connected.
    missing: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListedFlow {
    path: String,
    /// Epoch ms, or 0 where the filesystem does not keep one.
    mtime_ms: f64,
    /// Contents that are not on this computer, so nothing here read them.
    cloud_only: bool,
    /// Cloud-only, and with no file at `path` either: another name stands in for
    /// it, so opening the path finds nothing and downloads nothing.
    placeholder: bool,
    /// None when the file was not read or is not a flow this build can open.
    header: Option<FlowHeader>,
}

/// The part of a round the finder searches. Cells are absent on purpose: serde
/// skips a field no struct names without building it, which is what keeps cell
/// text from ever being allocated.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FlowHeader {
    #[serde(skip_serializing_if = "Option::is_none")]
    event: Option<String>,
    created_at: f64,
    updated_at: f64,
    scouting: Scouting,
    #[serde(deserialize_with = "sheet_titles")]
    sheets: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Scouting {
    #[serde(skip_serializing_if = "Option::is_none")]
    aff_school: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    neg_school: Option<String>,
    aff: Team,
    neg: Team,
    #[serde(skip_serializing_if = "Option::is_none")]
    tournament: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    round: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    flight: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    judge: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    report: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    decision: Option<Decision>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Team {
    first: Debater,
    second: Debater,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Debater {
    first: String,
    last: String,
}

/// A partner's own notes also live here in the file, and are left out: they are
/// that partner's words, and no result could show them as the debater's.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Decision {
    #[serde(skip_serializing_if = "Option::is_none")]
    vote: Option<Side>,
    #[serde(skip_serializing_if = "Option::is_none")]
    rfd: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Side {
    Aff,
    Neg,
}

#[derive(Deserialize)]
struct Envelope {
    version: f64,
    round: FlowHeader,
}

/// Titles alone, and not the cross-ex sheet's: every round has that one, so it
/// says nothing about which round this is.
fn sheet_titles<'de, D: Deserializer<'de>>(from: D) -> Result<Vec<String>, D::Error> {
    #[derive(Deserialize)]
    struct Sheet {
        title: String,
        kind: Option<String>,
    }
    Ok(Vec::<Sheet>::deserialize(from)?
        .into_iter()
        .filter(|sheet| sheet.kind.as_deref() != Some("cx"))
        .map(|sheet| sheet.title)
        .collect())
}

fn parse_header(bytes: &[u8]) -> Option<FlowHeader> {
    let file: Envelope = serde_json::from_slice(bytes).ok()?;
    (file.version == FLOW_FILE_VERSION).then_some(file.round)
}

// --- Files that are only in the cloud ----------------------------------------

/// Whether opening this would make a sync client fetch it. Read off metadata
/// the directory walk already has, which downloads nothing.
#[cfg(target_os = "macos")]
fn in_cloud(meta: &fs::Metadata) -> bool {
    use std::os::macos::fs::MetadataExt;
    /// `sys/stat.h`: the file is a name whose contents the file provider holds.
    const SF_DATALESS: u32 = 0x4000_0000;
    meta.st_flags() & SF_DATALESS != 0
}

#[cfg(windows)]
fn in_cloud(meta: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const OFFLINE: u32 = 0x0000_1000;
    const RECALL_ON_OPEN: u32 = 0x0004_0000;
    const RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;
    meta.file_attributes() & (OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS) != 0
}

#[cfg(not(any(target_os = "macos", windows)))]
fn in_cloud(_meta: &fs::Metadata) -> bool {
    false
}

/// The flow a hidden iCloud placeholder stands for: before macOS 14 an evicted
/// `Round 1.ebb` leaves `.Round 1.ebb.icloud` in its place.
fn icloud_placeholder(name: &str) -> Option<&str> {
    let real = name.strip_prefix('.')?.strip_suffix(".icloud")?;
    is_flow_name(real).then_some(real)
}

// --- The walk ----------------------------------------------------------------

/// A leading dot also covers the `._Round 1.ebb` macOS leaves beside a flow on
/// a USB stick, which carries the extension and holds no flow.
fn is_flow_name(name: &str) -> bool {
    !name.starts_with('.')
        && Path::new(name)
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("ebb"))
}

struct Found {
    path: String,
    modified: Option<SystemTime>,
    size: u64,
    cloud_only: bool,
    placeholder: bool,
}

#[derive(Default)]
struct Walk {
    found: Vec<Found>,
    over_count: bool,
    over_depth: bool,
    unread_folders: usize,
    missing: bool,
}

/// Every flow under `root`, nearest folders first, so a walk that hits its
/// limit has kept the ones a debater is likeliest to mean. The flows folder may
/// itself be a link, since the debater chose it; nothing inside it is followed.
fn walk(root: &Path, limits: &Limits) -> std::io::Result<Walk> {
    let mut out = Walk::default();
    let mut passed = 0;
    let mut folders = VecDeque::from([(root.to_path_buf(), 0)]);
    let mut entries = match fs::read_dir(root) {
        Err(e) if e.kind() == ErrorKind::NotFound => {
            out.missing = true;
            return Ok(out);
        }
        opened => Some(opened?),
    };

    while let Some((folder, depth)) = folders.pop_front() {
        let opened = entries.take().or_else(|| fs::read_dir(&folder).ok());
        let Some(opened) = opened else {
            out.unread_folders += 1;
            continue;
        };
        for entry in opened.flatten() {
            passed += 1;
            if passed > limits.entries {
                out.over_count = true;
                return Ok(out);
            }
            // A name that is not text cannot be carried to the window and back.
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            // Of the entry itself, so a link is neither a folder nor a file.
            let Ok(kind) = entry.file_type() else {
                continue;
            };

            if kind.is_dir() {
                if name.starts_with('.') {
                    continue;
                }
                if depth == limits.depth {
                    out.over_depth = true;
                } else if entry.metadata().is_ok_and(|meta| in_cloud(&meta)) {
                    out.unread_folders += 1;
                } else {
                    folders.push_back((entry.path(), depth + 1));
                }
                continue;
            }

            let placeholder = icloud_placeholder(name);
            if !kind.is_file() || (placeholder.is_none() && !is_flow_name(name)) {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if out.found.len() == limits.flows {
                out.over_count = true;
                return Ok(out);
            }
            let path: PathBuf = placeholder.map_or_else(|| entry.path(), |real| folder.join(real));
            out.found.push(Found {
                path: path.to_string_lossy().into_owned(),
                modified: meta.modified().ok(),
                size: meta.len(),
                cloud_only: placeholder.is_some() || in_cloud(&meta),
                placeholder: placeholder.is_some(),
            });
        }
    }
    Ok(out)
}

// --- Headers -----------------------------------------------------------------

/// A header as it was read, with the stamp that says whether it still holds.
struct Known {
    modified: Option<SystemTime>,
    size: u64,
    header: Option<FlowHeader>,
}

type Headers = HashMap<String, Known>;

/// Lives as long as the process and is never written down. Each search replaces
/// it with what that search found, so a flow that is gone leaves with it.
static HEADERS: LazyLock<Mutex<Headers>> = LazyLock::new(Default::default);

/// One header per path, in order. An error is a file that could not be read
/// this time, which is not the same as one that is not a flow.
fn read_headers(paths: &[&str]) -> Vec<std::io::Result<Option<FlowHeader>>> {
    let workers = std::thread::available_parallelism()
        .map_or(1, |n| n.get())
        .min(8)
        .min(paths.len());
    let next = AtomicUsize::new(0);
    let mut read: Vec<_> = std::thread::scope(|scope| {
        let readers: Vec<_> = (0..workers)
            .map(|_| {
                scope.spawn(|| {
                    // One buffer a reader, so the largest flow is allocated
                    // once and not once a file.
                    let mut bytes = Vec::new();
                    let mut read = Vec::new();
                    loop {
                        let i = next.fetch_add(1, Ordering::Relaxed);
                        let Some(path) = paths.get(i) else {
                            return read;
                        };
                        bytes.clear();
                        let header = fs::File::open(path)
                            .and_then(|file| file.take(MAX_FLOW_BYTES).read_to_end(&mut bytes))
                            .map(|_| parse_header(&bytes));
                        read.push((i, header));
                    }
                })
            })
            .collect();
        readers
            .into_iter()
            .flat_map(|reader| reader.join().expect("a flow reader panicked"))
            .collect()
    });
    read.sort_unstable_by_key(|(i, _)| *i);
    read.into_iter().map(|(_, header)| header).collect()
}

/// The listing of `root`, reading only the files `known` has no current header
/// for. Answers with the headers to keep for the next one.
fn list(
    root: &Path,
    limits: &Limits,
    mut known: Headers,
) -> std::io::Result<(FlowListing, Headers)> {
    let walked = walk(root, limits)?;
    let readable = |f: &Found| !f.cloud_only && f.size <= MAX_FLOW_BYTES;

    let mut keep = Headers::with_capacity(walked.found.len());
    for file in walked.found.iter().filter(|f| readable(f)) {
        if let Some(held) = known.remove(&file.path) {
            if held.modified.is_some() && (held.modified, held.size) == (file.modified, file.size) {
                keep.insert(file.path.clone(), held);
            }
        }
    }

    let stale: Vec<&Found> = walked
        .found
        .iter()
        .filter(|f| readable(f) && !keep.contains_key(&f.path))
        .collect();
    let paths: Vec<&str> = stale.iter().map(|f| f.path.as_str()).collect();
    for (file, read) in stale.iter().zip(read_headers(&paths)) {
        // A file something else is holding reads next time, so the failure is
        // not kept against a stamp that will still match then.
        if let Ok(header) = read {
            keep.insert(
                file.path.clone(),
                Known {
                    modified: file.modified,
                    size: file.size,
                    header,
                },
            );
        }
    }

    let flows = walked
        .found
        .into_iter()
        .map(|file| ListedFlow {
            header: keep.get(&file.path).and_then(|k| k.header.clone()),
            mtime_ms: file
                .modified
                .and_then(|at| at.duration_since(SystemTime::UNIX_EPOCH).ok())
                .map_or(0.0, |since| since.as_secs_f64() * 1000.0),
            cloud_only: file.cloud_only,
            placeholder: file.placeholder,
            path: file.path,
        })
        .collect();
    let listing = FlowListing {
        flows,
        over_count: walked.over_count,
        over_depth: walked.over_depth,
        unread_folders: walked.unread_folders,
        missing: walked.missing,
    };
    Ok((listing, keep))
}

/// Every flow in the flows folder and the folders inside it. A folder that is
/// not there yet holds no flows, which is how a first launch looks.
#[tauri::command(async)]
pub fn list_flows(dir: String) -> Result<FlowListing, String> {
    // Taken rather than held: a folder on a drive that has stopped answering
    // would otherwise keep every other window waiting behind it.
    let known = std::mem::take(&mut *HEADERS.lock());
    let (listing, headers) =
        list(Path::new(&dir), &LIMITS, known).map_err(|e| format!("Could not read {dir}: {e}"))?;
    *HEADERS.lock() = headers;
    Ok(listing)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmpdir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ebb-library-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A flow as ebb writes one, down to the fields no search reads.
    fn flow(tournament: &str) -> String {
        serde_json::to_string_pretty(&serde_json::json!({
            "version": 3,
            "round": {
                "id": "round-1",
                "createdAt": 1_790_000_000_000_u64,
                "updatedAt": 1_790_000_360_000_u64,
                "event": "policy",
                "firstSide": "aff",
                "scouting": {
                    "affSchool": "Westwood",
                    "negSchool": null,
                    "aff": {
                        "first": { "first": "Ada", "last": "Gray" },
                        "second": { "first": "", "last": "" },
                    },
                    "neg": {
                        "first": { "first": "", "last": "" },
                        "second": { "first": "", "last": "" },
                    },
                    "tournament": tournament,
                    "round": "Round 3",
                    "flight": "1",
                    "date": "2026-11-14",
                    "judge": "Smith",
                    "report": "1AC - Taiwan",
                    "decision": {
                        "vote": "neg",
                        "rfd": "Conditions was dropped",
                        "peerNotes": { "abc": "a partner's own words" },
                    },
                },
                "sheets": [
                    {
                        "id": "s0", "title": "CX", "group": "aff", "order": -1, "kind": "cx",
                        "data": [["asked about cells"]], "meta": {},
                    },
                    {
                        "id": "s1", "title": "Cap K", "group": "neg", "order": 0, "kind": "flow",
                        "data": [[null, "the text of a cell"]],
                        "meta": { "0,1": { "bold": true } },
                    },
                ],
            },
        }))
        .unwrap()
    }

    fn put(dir: &Path, name: &str, contents: &str) -> String {
        let path = dir.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, contents).unwrap();
        path.to_string_lossy().into_owned()
    }

    fn listed(dir: &Path) -> FlowListing {
        list(dir, &LIMITS, Headers::new()).unwrap().0
    }

    /// File names, sorted, since a directory is read in no particular order.
    fn names(listing: &FlowListing) -> Vec<String> {
        let mut names: Vec<_> = listing
            .flows
            .iter()
            .map(|f| {
                let name = Path::new(&f.path).file_name().unwrap();
                name.to_string_lossy().into_owned()
            })
            .collect();
        names.sort();
        names
    }

    fn tournament(listing: &FlowListing) -> Option<&str> {
        listing.flows[0]
            .header
            .as_ref()?
            .scouting
            .tournament
            .as_deref()
    }

    /// The frontend reads these names. Without the renames serde hands over
    /// `mtime_ms` and `aff_school`, the finder reads undefined, and nothing in
    /// either type system notices.
    #[test]
    fn a_listing_crosses_the_wire_in_camel_case() {
        let dir = tmpdir("wire");
        let path = put(&dir, "round.ebb", &flow("Berkeley"));
        let mtime = fs::metadata(&path).unwrap().modified().unwrap();
        let since = mtime.duration_since(SystemTime::UNIX_EPOCH).unwrap();

        assert_eq!(
            serde_json::to_value(listed(&dir)).unwrap(),
            serde_json::json!({
                "flows": [{
                    "path": path,
                    "mtimeMs": since.as_secs_f64() * 1000.0,
                    "cloudOnly": false,
                    "placeholder": false,
                    "header": {
                        "event": "policy",
                        "createdAt": 1_790_000_000_000.0,
                        "updatedAt": 1_790_000_360_000.0,
                        "scouting": {
                            "affSchool": "Westwood",
                            "aff": {
                                "first": { "first": "Ada", "last": "Gray" },
                                "second": { "first": "", "last": "" },
                            },
                            "neg": {
                                "first": { "first": "", "last": "" },
                                "second": { "first": "", "last": "" },
                            },
                            "tournament": "Berkeley",
                            "round": "Round 3",
                            "flight": "1",
                            "date": "2026-11-14",
                            "judge": "Smith",
                            "report": "1AC - Taiwan",
                            "decision": { "vote": "neg", "rfd": "Conditions was dropped" },
                        },
                        "sheets": ["Cap K"],
                    },
                }],
                "overCount": false,
                "overDepth": false,
                "unreadFolders": 0,
                "missing": false,
            })
        );
    }

    #[test]
    fn a_missing_folder_holds_no_flows_and_an_empty_one_is_not_missing() {
        let dir = tmpdir("missing");
        let list = |dir: PathBuf| list_flows(dir.to_string_lossy().into_owned()).unwrap();
        let listing = list(dir.join("never-made"));
        assert!(listing.flows.is_empty());
        assert!(listing.missing);
        assert!(!list(dir).missing);
    }

    #[test]
    fn a_folder_that_cannot_be_read_says_so() {
        let dir = tmpdir("notafolder");
        let file = put(&dir, "plain.txt", "not a folder");
        let Err(err) = list_flows(file.clone()) else {
            panic!("listed a file as a folder");
        };
        assert!(
            err.starts_with(&format!("Could not read {file}: ")),
            "{err}"
        );
    }

    #[test]
    fn finds_flows_in_subfolders_and_nothing_else() {
        let dir = tmpdir("walk");
        put(&dir, "top.ebb", &flow("A"));
        put(&dir, "shouting.EBB", &flow("B"));
        put(&dir, "2026/berkeley/deep.ebb", &flow("C"));
        for other in [
            "notes.txt",
            "round.ebb.bak",
            ".round.ebb.tmp",
            "._top.ebb",
            ".trash/deleted.ebb",
            "2026/.git/object.ebb",
        ] {
            put(&dir, other, &flow("D"));
        }
        fs::create_dir_all(dir.join("folder.ebb")).unwrap();

        assert_eq!(
            names(&listed(&dir)),
            ["deep.ebb", "shouting.EBB", "top.ebb"]
        );
    }

    #[cfg(unix)]
    #[test]
    fn follows_no_link_inside_the_folder() {
        let outside = tmpdir("linkedto");
        put(&outside, "elsewhere.ebb", &flow("A"));
        let dir = tmpdir("links");
        put(&dir, "here.ebb", &flow("B"));
        std::os::unix::fs::symlink(&outside, dir.join("folder")).unwrap();
        std::os::unix::fs::symlink(&dir, dir.join("loop")).unwrap();
        std::os::unix::fs::symlink(outside.join("elsewhere.ebb"), dir.join("linked.ebb")).unwrap();

        assert_eq!(names(&listed(&dir)), ["here.ebb"]);

        // The flows folder is the one link that is followed: it is where the
        // debater said their flows are.
        let through = tmpdir("through").join("flows");
        std::os::unix::fs::symlink(&dir, &through).unwrap();
        assert_eq!(names(&listed(&through)), ["here.ebb"]);
    }

    #[test]
    fn a_file_that_is_not_a_flow_is_still_listed_by_name() {
        let dir = tmpdir("broken");
        put(&dir, "cut-off.ebb", &flow("A")[..200]);
        put(&dir, "empty.ebb", "");
        put(&dir, "newer.ebb", &flow("A").replacen('3', "4", 1));
        put(
            &dir,
            "judged-by-a-number.ebb",
            &flow("A").replace("\"Smith\"", "5"),
        );

        let listing = listed(&dir);
        assert_eq!(listing.flows.len(), 4);
        assert!(listing.flows.iter().all(|f| f.header.is_none()));
    }

    #[test]
    fn a_file_too_large_to_be_a_flow_is_never_read() {
        let dir = tmpdir("oversize");
        // Sparse, so the test does not actually write 64 MiB.
        fs::File::create(dir.join("huge.ebb"))
            .unwrap()
            .set_len(MAX_FLOW_BYTES + 1)
            .unwrap();
        let (listing, kept) = list(&dir, &LIMITS, Headers::new()).unwrap();
        assert_eq!(names(&listing), ["huge.ebb"]);
        assert!(listing.flows[0].header.is_none());
        assert!(kept.is_empty(), "read a file past the cap");
    }

    #[test]
    fn a_placeholder_is_listed_under_the_flow_it_stands_for() {
        let dir = tmpdir("icloud");
        put(&dir, ".Round 1.ebb.icloud", "a plist");
        put(&dir, ".notes.txt.icloud", "a plist");

        let listing = listed(&dir);
        assert_eq!(names(&listing), ["Round 1.ebb"]);
        assert!(listing.flows[0].cloud_only);
        assert!(listing.flows[0].placeholder);
        assert!(listing.flows[0].header.is_none());
    }

    #[test]
    fn says_when_it_stopped_counting() {
        let dir = tmpdir("count");
        for n in 0..3 {
            put(&dir, &format!("{n}.ebb"), &flow("A"));
        }
        let at = |flows, entries| {
            let limits = Limits {
                flows,
                entries,
                depth: 1,
            };
            let listing = list(&dir, &limits, Headers::new()).unwrap().0;
            (listing.flows.len(), listing.over_count)
        };

        assert_eq!(at(3, 10), (3, false), "exactly full is not over");
        assert_eq!(at(2, 10), (2, true));
        assert_eq!(at(3, 2), (2, true), "files that are not flows count too");
    }

    #[test]
    fn says_when_folders_go_deeper_than_it_does() {
        let dir = tmpdir("depth");
        put(&dir, "a/one.ebb", &flow("A"));
        put(&dir, "a/b/two.ebb", &flow("A"));
        let at = |depth| {
            let limits = Limits { depth, ..LIMITS };
            let listing = list(&dir, &limits, Headers::new()).unwrap().0;
            (names(&listing), listing.over_depth)
        };

        assert_eq!(at(1), (vec!["one.ebb".to_string()], true));
        assert_eq!(
            at(2),
            (vec!["one.ebb".to_string(), "two.ebb".to_string()], false)
        );
    }

    #[test]
    fn a_flow_is_read_again_only_when_it_changed() {
        let dir = tmpdir("cache");
        let path = put(&dir, "round.ebb", &flow("Berkeley"));
        let first_seen = fs::metadata(&path).unwrap().modified().unwrap();
        let (listing, kept) = list(&dir, &LIMITS, Headers::new()).unwrap();
        assert_eq!(tournament(&listing), Some("Berkeley"));

        // Same length and same stamp, so only a reread could tell: what comes
        // back is the header from before.
        let restamp = |at: SystemTime| {
            let file = fs::OpenOptions::new().write(true).open(&path).unwrap();
            file.set_modified(at).unwrap();
        };
        fs::write(&path, flow("Stanford")).unwrap();
        restamp(first_seen);
        let (listing, kept) = list(&dir, &LIMITS, kept).unwrap();
        assert_eq!(tournament(&listing), Some("Berkeley"));

        restamp(first_seen + std::time::Duration::from_secs(5));
        let (listing, kept) = list(&dir, &LIMITS, kept).unwrap();
        assert_eq!(tournament(&listing), Some("Stanford"));

        // A longer file under an unchanged stamp, as a coarse clock leaves it.
        fs::write(&path, flow("Glenbrooks")).unwrap();
        restamp(first_seen + std::time::Duration::from_secs(5));
        let (listing, _) = list(&dir, &LIMITS, kept).unwrap();
        assert_eq!(tournament(&listing), Some("Glenbrooks"));
    }

    #[test]
    fn a_flow_that_is_gone_is_forgotten() {
        let dir = tmpdir("forget");
        let gone = put(&dir, "gone.ebb", &flow("A"));
        let stays = put(&dir, "stays.ebb", &flow("A"));
        let (_, kept) = list(&dir, &LIMITS, Headers::new()).unwrap();
        assert_eq!(kept.len(), 2);

        fs::remove_file(gone).unwrap();
        let (listing, kept) = list(&dir, &LIMITS, kept).unwrap();
        assert_eq!(names(&listing), ["stays.ebb"]);
        assert_eq!(kept.into_keys().collect::<Vec<_>>(), [stays]);
    }

    #[test]
    fn every_header_lands_on_its_own_file() {
        let dir = tmpdir("many");
        for n in 0..200 {
            put(&dir, &format!("{n}.ebb"), &flow(&format!("T{n}")));
        }
        for file in listed(&dir).flows {
            let n = Path::new(&file.path).file_stem().unwrap().to_str().unwrap();
            let header = file.header.unwrap();
            assert_eq!(header.scouting.tournament, Some(format!("T{n}")));
        }
    }
}
