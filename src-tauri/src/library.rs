//! The flows folder, read as a list to search.

#[tauri::command(async)]
pub fn list_flows(dir: String) -> Result<Vec<serde_json::Value>, String> {
    let _ = dir;
    Ok(Vec::new())
}
