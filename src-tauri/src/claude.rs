//! Calls to Claude Code, the default writing service. The page says what to write; how
//! Claude Code runs (no tools, no MCP servers, no session kept) is fixed here.

use crate::calls::Calls;
use crate::err;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// One text to write.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeRequest {
    model: String,
    system_prompt: String,
    /// The JSON schema of the answer, as text: reading it would reorder its fields.
    json_schema: String,
    prompt: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessOutput {
    stdout: String,
    stderr: String,
    exit_code: Option<i32>,
}

static CALLS: Calls = Calls::new();

/// Claude Code's installer puts it in ~/.local/bin, which a GUI app's PATH may lack.
fn executable() -> PathBuf {
    if let Some(home) = std::env::var_os("USERPROFILE") {
        let candidate = Path::new(&home).join(".local").join("bin").join("claude.exe");
        if candidate.exists() {
            return candidate;
        }
    }
    PathBuf::from("claude")
}

fn hide_console(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = command;
}

/// Headless, tool-less, one-shot call; the prompt itself goes to stdin. The command line
/// (scripts/nodeIo.ts) has its own copy in src/core/claude.ts.
fn arguments(request: &ClaudeRequest) -> Result<Vec<&str>, String> {
    // Read as an option, it could change how Claude Code runs.
    if request.model.is_empty() || request.model.starts_with('-') {
        return Err("not a model".into());
    }
    serde_json::from_str::<Map<String, Value>>(&request.json_schema).map_err(err)?;
    Ok(vec![
        "-p",
        "--output-format",
        "json",
        "--model",
        &request.model,
        "--tools",
        "",
        "--no-session-persistence",
        "--strict-mcp-config",
        "--system-prompt",
        &request.system_prompt,
        "--json-schema",
        &request.json_schema,
    ])
}

/// Kills a Claude Code process and its children. If that fails, the call runs to its end.
fn kill(pid: u32) {
    let mut command = Command::new("taskkill");
    command.args(["/PID", &pid.to_string(), "/T", "/F"]);
    hide_console(&mut command);
    let _ = command.output();
}

/// Runs Claude Code to its end; with an `id`, it can be stopped meanwhile.
fn run(args: &[&str], stdin: &str, id: Option<&str>) -> Result<ProcessOutput, String> {
    let mut command = Command::new(executable());
    command
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console(&mut command);
    let mut child = command
        .spawn()
        .map_err(|e| format!("could not start Claude Code: {e}"))?;
    if let Some(id) = id {
        let pid = child.id();
        CALLS.start(id, move || kill(pid));
    }
    // Dropping the handle at the end of the statement closes stdin.
    let written = child
        .stdin
        .take()
        .ok_or("stdin unavailable".to_string())
        .and_then(|mut pipe| pipe.write_all(stdin.as_bytes()).map_err(err));
    let output = child.wait_with_output().map_err(err);
    if let Some(id) = id {
        CALLS.end(id);
    }
    written?;
    let output = output?;
    Ok(ProcessOutput {
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        exit_code: output.status.code(),
    })
}

/// `id` names the call, for `cancel_claude`.
#[tauri::command]
pub async fn run_claude(id: String, request: ClaudeRequest) -> Result<ProcessOutput, String> {
    tauri::async_runtime::spawn_blocking(move || run(&arguments(&request)?, &request.prompt, Some(&id)))
        .await
        .map_err(err)?
}

#[tauri::command]
pub async fn claude_version() -> Result<ProcessOutput, String> {
    tauri::async_runtime::spawn_blocking(|| run(&["--version"], "", None))
        .await
        .map_err(err)?
}

/// Stops one call, or keeps it from starting.
#[tauri::command]
pub fn cancel_claude(id: String) {
    CALLS.stop(&id);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(model: &str, json_schema: &str) -> ClaudeRequest {
        ClaudeRequest {
            model: model.into(),
            system_prompt: "Tell the story.".into(),
            json_schema: json_schema.into(),
            prompt: "Brynja slept.".into(),
        }
    }

    #[test]
    fn always_runs_without_tools() {
        let request = request("sonnet", r#"{"type":"object"}"#);
        let args = arguments(&request).unwrap();
        let tools = args.iter().position(|a| *a == "--tools").unwrap();
        assert_eq!(args[tools + 1], "");
        assert!(args.contains(&"--strict-mcp-config"));
        assert!(args.contains(&"--no-session-persistence"));
        assert!(!args.contains(&"Brynja slept."));
    }

    #[test]
    fn refuses_what_could_pass_for_an_option() {
        for model in ["", "--dangerously-skip-permissions"] {
            assert!(arguments(&request(model, "{}")).is_err(), "{model}");
        }
        for schema in ["", "--mcp-config", "[]"] {
            assert!(arguments(&request("sonnet", schema)).is_err(), "{schema}");
        }
    }
}
