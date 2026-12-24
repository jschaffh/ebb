//! AI requests, for a debater who switched them on and brought a key.
//!
//! A request goes from here straight to the provider that issued the key. There
//! is no server in between, and nothing here runs on its own: every request is
//! one command the debater pressed a button for. The hosts are named in this
//! file and the webview names only a provider, so a script that reaches
//! `invoke` cannot point a key or a flow at an address of its own.
//!
//! A key is a file in this account's settings folder, beside the settings and not
//! in them, since a settings file syncs between machines. On macOS and Linux the
//! file is readable by its owner alone; on Windows it is as private as the
//! profile folder it is in. No command gives a key back, which includes the one
//! that opens a flow by its path ([`is_private_file`]), and every failure is one
//! word out of [`Code`], so what a provider says about a request never carries a
//! key or a flow into a message or a log.

use std::collections::BTreeMap;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use anthropic::transport::http::{HeaderMap, HeaderValue};
use anthropic::types::beta::messages::{
    BetaContentBlock, BetaEffortLevel, BetaFallbacksParam, BetaJsonOutputFormat, BetaMessage,
    BetaMessageParam, BetaOutputConfig, BetaStopReason, MessageCreateParams,
};
use anthropic::types::models::ModelListParams;
use anthropic::{middleware, ApiErrorKind, CallError};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as Json};
use tokio::sync::Notify;

/// How a request can fail, by what the debater can do about it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Code {
    /// The switch is off, so nothing was sent, or nothing more was.
    Off,
    /// The debater stopped waiting for the answer.
    Cancelled,
    NoKey,
    BadKey,
    NoCredit,
    RateLimited,
    Overloaded,
    UnknownModel,
    Refused,
    CutOff,
    BadAnswer,
    Offline,
    Timeout,
    TooLarge,
    /// The key file could not be written. The only one that is about this machine.
    NotSaved,
}

impl std::fmt::Display for Code {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}

/// So a code can go through the SDK and come out as itself.
impl std::error::Error for Code {}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Anthropic,
    OpenRouter,
}

impl Provider {
    const ALL: [Provider; 2] = [Provider::Anthropic, Provider::OpenRouter];

    fn host(self) -> &'static str {
        match self {
            Provider::Anthropic => "https://api.anthropic.com",
            Provider::OpenRouter => "https://openrouter.ai",
        }
    }

    fn key_file(self) -> &'static str {
        match self {
            Provider::Anthropic => "ai-anthropic.key",
            Provider::OpenRouter => "ai-openrouter.key",
        }
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Model {
    id: String,
    name: String,
}

/// Room for a long flow and a schema. A provider bills by length, so a caller
/// that hands over more than this is stopped before anything leaves.
const MAX_SENT_BYTES: usize = 512 * 1024;

/// OpenRouter's whole catalog is about a megabyte.
const MAX_ANSWER_BYTES: usize = 8 * 1024 * 1024;

/// What a model may write, its thinking included. The answers here are a few
/// hundred words, and one that runs out mid-thought is billed and useless.
const MAX_TOKENS: i64 = 16_000;

/// OpenRouter turns a request away unless the account could pay for every token
/// it allows, so a small balance needs a smaller allowance.
const OPENROUTER_MAX_TOKENS: i64 = 8_000;

const ASK_TIMEOUT: Duration = Duration::from_secs(120);
const LIST_TIMEOUT: Duration = Duration::from_secs(20);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

/// The longest a second attempt waits. A provider that asks for more is one to
/// tell the debater about.
const LONGEST_WAIT: Duration = Duration::from_secs(8);

// --- The switch ----------------------------------------------------------------

/// Whether AI is switched on, read from the file the debater's switch writes.
///
/// `config::collab_enabled` says why the webview's word is not enough. Missing,
/// unreadable or malformed is off, which is the shipped default.
fn enabled() -> bool {
    let Some(dir) = crate::config::config_dir() else {
        return false;
    };
    enabled_in(&std::fs::read_to_string(dir.join("config.toml")).unwrap_or_default())
}

fn enabled_in(toml: &str) -> bool {
    toml_edit::de::from_str::<Json>(toml)
        .is_ok_and(|config| config["plus"]["ai_enabled"] == Json::Bool(true))
}

// --- Keys ----------------------------------------------------------------------

fn key_path(dir: &Path, provider: Provider) -> PathBuf {
    dir.join(provider.key_file())
}

/// A key as it can go in a header, or nothing. Whitespace is what a paste adds.
fn clean_key(key: &str) -> Option<&str> {
    let key = key.trim();
    let sendable = (8..=512).contains(&key.len()) && key.bytes().all(|b| b.is_ascii_graphic());
    sendable.then_some(key)
}

fn save_key(dir: &Path, provider: Provider, key: &str) -> Result<(), Code> {
    let key = clean_key(key).ok_or(Code::BadKey)?;
    crate::collab::write_identity(&key_path(dir, provider), key).map_err(|_| Code::NotSaved)
}

fn remove_key(dir: &Path, provider: Provider) -> Result<(), Code> {
    match std::fs::remove_file(key_path(dir, provider)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(Code::NotSaved),
        _ => Ok(()),
    }
}

fn read_key(dir: &Path, provider: Provider) -> Option<String> {
    let stored = std::fs::read_to_string(key_path(dir, provider)).ok()?;
    clean_key(&stored).map(str::to_string)
}

fn keyed(dir: &Path) -> Vec<Provider> {
    Provider::ALL
        .into_iter()
        .filter(|provider| read_key(dir, *provider).is_some())
        .collect()
}

/// Whether a path the webview named is a key, or anything else kept beside one
/// that is not a flow. `read_flow_file` takes a whole path, and asks this before
/// it reads one.
///
/// Only the settings folder itself is closed. The recovery copies are in a folder
/// of their own inside it, and opening one by hand is a debater's last way back
/// to a round.
pub(crate) fn is_private_file(path: &Path) -> bool {
    crate::config::config_dir().is_some_and(|dir| is_private_in(&dir, path))
}

fn is_private_in(dir: &Path, path: &Path) -> bool {
    // Resolved on both sides, or a link or a `..` would be a way around.
    let (Ok(dir), Ok(path)) = (dir.canonicalize(), path.canonicalize()) else {
        return false;
    };
    let is_flow = path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("ebb"));
    path.parent() == Some(&dir) && !is_flow
}

// --- One line to a provider ----------------------------------------------------

/// An open line to one provider. Everything that reaches the network is a method
/// on this, and [`Line::open`] is the only way to have one, so nothing connects
/// that was not asked about the switch first. A second attempt can come seconds
/// after the first, so each one asks again.
struct Line {
    provider: Provider,
    host: String,
    key: String,
    timeout: Duration,
    /// [`enabled`], and a stand-in for it in the tests.
    still_on: fn() -> bool,
}

impl Line {
    fn open(
        provider: Provider,
        host: &str,
        still_on: fn() -> bool,
        key: impl FnOnce() -> Option<String>,
        timeout: Duration,
    ) -> Result<Line, Code> {
        if !still_on() {
            return Err(Code::Off);
        }
        // reqwest and the SDK are both built to share the TLS that iroh and the
        // updater already bring, and both want it chosen before they start. An
        // error means one of those chose it first.
        let _ = rustls::crypto::ring::default_provider().install_default();
        Ok(Line {
            provider,
            host: host.to_string(),
            key: key().ok_or(Code::NoKey)?,
            timeout,
            still_on,
        })
    }

    async fn models(&self) -> Result<Vec<Model>, Code> {
        match self.provider {
            Provider::Anthropic => self.anthropic_models().await,
            Provider::OpenRouter => self.openrouter_models().await,
        }
    }

    async fn ask(&self, model: &str, system: &str, text: &str, schema: Json) -> Result<Json, Code> {
        let sent = system.len() + text.len() + schema.to_string().len();
        if sent > MAX_SENT_BYTES {
            return Err(Code::TooLarge);
        }
        if !is_model_id(model) {
            return Err(Code::UnknownModel);
        }
        let answer = match self.provider {
            Provider::Anthropic => self.ask_anthropic(model, system, text, &schema).await,
            Provider::OpenRouter => self.ask_openrouter(model, system, text, &schema).await,
        }?;
        read_object(&answer)
            .and_then(|value| fit(&schema, Some(value)))
            .ok_or(Code::BadAnswer)
    }

    // --- Anthropic ---

    /// Built by hand and not from the environment, which could name another host.
    /// The SDK does the one retry. A redirect is refused, since following one
    /// would hand the flow to whoever sent it.
    fn anthropic(&self) -> Result<anthropic::Client, Code> {
        // Runs once for each attempt. The SDK waits out whatever delay it is told,
        // with the debater looking at a spinner, unless the response says not to
        // try again.
        let still_on = self.still_on;
        let impatient = middleware::from_fn(move |request, next| async move {
            if !still_on() {
                return Err(CallError::other(Code::Off));
            }
            let mut response = next.run(request).await?;
            if asked_wait(response.headers()).is_some_and(|wait| wait > LONGEST_WAIT) {
                let no = HeaderValue::from_static("false");
                response.headers_mut().insert("x-should-retry", no);
            }
            Ok(response)
        });
        anthropic::Client::builder()
            .api_key(&self.key)
            .base_url(&self.host)
            .max_retries(1)
            .max_redirects(0)
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(self.timeout)
            .total_timeout(self.timeout)
            .max_response_bytes(MAX_ANSWER_BYTES)
            // What the debater's machine is has nothing to do with the question.
            .remove_default_header("x-stainless-os")
            .remove_default_header("x-stainless-arch")
            .middleware(impatient)
            .build()
            .map_err(|_| Code::Offline)
    }

    async fn anthropic_models(&self) -> Result<Vec<Model>, Code> {
        let page = self
            .anthropic()?
            .models()
            .list(ModelListParams::new().limit(1000))
            .await
            .map_err(|e| code_of(&e))?;
        Ok(page
            .iter()
            .map(|model| Model {
                id: model.id.clone(),
                name: model.display_name.clone(),
            })
            .collect())
    }

    async fn ask_anthropic(
        &self,
        model: &str,
        system: &str,
        text: &str,
        schema: &Json,
    ) -> Result<String, Code> {
        let mut shape = BetaOutputConfig::new().format(BetaJsonOutputFormat::new(schema.clone()));
        if takes_effort(model) {
            shape = shape.effort(BetaEffortLevel::Medium);
        }
        let mut params =
            MessageCreateParams::new(model, [BetaMessageParam::user(text)], MAX_TOKENS)
                .system(system)
                .output_config(shape);
        if takes_fallbacks(model) {
            params = params
                .add_beta("server-side-fallback-2026-07-01")
                .fallbacks(BetaFallbacksParam::Default);
        }
        let message = self
            .anthropic()?
            .beta()
            .messages()
            .create(params)
            .await
            .map_err(|e| code_of(&e))?;
        anthropic_answer(&message)
    }

    // --- OpenRouter ---

    async fn openrouter_models(&self) -> Result<Vec<Model>, Code> {
        let catalog = self.openrouter("/api/v1/models", None).await?;
        let models = catalog["data"].as_array().ok_or(Code::BadAnswer)?;
        Ok(models
            .iter()
            .filter(|model| writes_text(model))
            .filter_map(|model| {
                let id = model["id"].as_str().filter(|id| is_model_id(id))?;
                Some(Model {
                    id: id.to_string(),
                    name: model["name"].as_str().unwrap_or(id).to_string(),
                })
            })
            .collect())
    }

    async fn ask_openrouter(
        &self,
        model: &str,
        system: &str,
        text: &str,
        schema: &Json,
    ) -> Result<String, Code> {
        // Said twice, because OpenRouter drops `response_format` on the way to a
        // model that does not know it.
        let told = format!(
            "{system}\n\nAnswer with one JSON object and nothing else. It fits this JSON schema:\n{schema}"
        );
        let body = json!({
            "model": model,
            "max_tokens": OPENROUTER_MAX_TOKENS,
            "messages": [
                { "role": "system", "content": told },
                { "role": "user", "content": text },
            ],
            "response_format": {
                "type": "json_schema",
                "json_schema": { "name": "answer", "strict": true, "schema": schema },
            },
        });
        let reply = self
            .openrouter("/api/v1/chat/completions", Some(body))
            .await?;
        openrouter_answer(&reply)
    }

    /// One exchange with OpenRouter, tried twice when the first failure is one
    /// that passes.
    async fn openrouter(&self, path: &str, body: Option<Json>) -> Result<Json, Code> {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(CONNECT_TIMEOUT)
            .build()
            .map_err(|_| Code::Offline)?;
        let exchange = async {
            match self.openrouter_once(&client, path, body.as_ref()).await {
                Err((_, Some(wait))) if wait <= LONGEST_WAIT => {
                    tokio::time::sleep(wait).await;
                    if !(self.still_on)() {
                        return Err((Code::Off, None));
                    }
                    self.openrouter_once(&client, path, body.as_ref()).await
                }
                first => first,
            }
        };
        tokio::time::timeout(self.timeout, exchange)
            .await
            .map_err(|_| Code::Timeout)?
            .map_err(|(code, _)| code)
    }

    /// The failure comes with how long to wait before trying again, when trying
    /// again could help.
    async fn openrouter_once(
        &self,
        client: &reqwest::Client,
        path: &str,
        body: Option<&Json>,
    ) -> Result<Json, (Code, Option<Duration>)> {
        let url = format!("{}{path}", self.host);
        let request = match body {
            Some(body) => client.post(url).json(body),
            None => client.get(url),
        };
        let pause = Duration::from_millis(500);
        let mut response = request
            .bearer_auth(&self.key)
            .send()
            .await
            .map_err(|_| (Code::Offline, Some(pause)))?;

        let status = response.status().as_u16();
        let asked = asked_wait(response.headers());
        let mut bytes = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| (Code::Offline, Some(pause)))?
        {
            bytes.extend_from_slice(&chunk);
            if bytes.len() > MAX_ANSWER_BYTES {
                return Err((Code::BadAnswer, None));
            }
        }
        if (200..300).contains(&status) {
            return serde_json::from_slice(&bytes).map_err(|_| (Code::BadAnswer, None));
        }
        let error = serde_json::from_slice::<Json>(&bytes).unwrap_or_default();
        let transient = matches!(status, 408 | 429) || status >= 500;
        Err((
            openrouter_code(status, &error["error"]),
            transient.then_some(asked.unwrap_or(pause)),
        ))
    }
}

/// How long a provider said to wait before asking again.
fn asked_wait(headers: &HeaderMap) -> Option<Duration> {
    let seconds = headers.get("retry-after")?.to_str().ok()?.trim().parse();
    seconds.ok().map(Duration::from_secs)
}

// --- Models --------------------------------------------------------------------

/// The letters an id is written in, on either service. OpenRouter puts a `~` in
/// front of one that stands for the latest of a family. A key is written in the
/// same letters, and one pasted where the model goes is not sent as one.
fn is_model_id(id: &str) -> bool {
    let name = id.strip_prefix('~').unwrap_or(id);
    let holds_key = id.starts_with("sk-") || id.contains("sk-ant-") || id.contains("sk-or-");
    !holds_key
        && (2..=128).contains(&id.len())
        && name.starts_with(|c: char| c.is_ascii_alphanumeric())
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._:/-".contains(&b))
}

/// Whether the API can hand a refused request to another model by itself. Asked
/// of the lines known to take the field, since an older one may answer it with a
/// 400 and Haiku has no fallback at all.
fn takes_fallbacks(model: &str) -> bool {
    [
        "claude-opus-5",
        "claude-sonnet-5-5",
        "claude-sonnet-5-6",
        "claude-fable-5",
    ]
    .iter()
    .any(|line| model.starts_with(line))
}

/// Whether the model takes an effort level, asked the same way: a few older ones
/// answer the field with a 400.
fn takes_effort(model: &str) -> bool {
    takes_fallbacks(model)
        || ["claude-sonnet-5", "claude-haiku-5", "claude-opus-4-8"]
            .iter()
            .any(|line| model.starts_with(line))
}

/// Whether a catalog entry can answer in words. One that does not say, can.
fn writes_text(model: &Json) -> bool {
    model["architecture"]["output_modalities"]
        .as_array()
        .is_none_or(|kinds| kinds.iter().any(|kind| kind == "text"))
}

// --- Reading an answer ---------------------------------------------------------

/// The reply's text, once the reason it stopped says the text is whole.
fn anthropic_answer(message: &BetaMessage) -> Result<String, Code> {
    match message.stop_reason {
        Some(BetaStopReason::EndTurn | BetaStopReason::StopSequence) => {}
        Some(BetaStopReason::Refusal) => return Err(Code::Refused),
        Some(BetaStopReason::MaxTokens) => return Err(Code::CutOff),
        Some(BetaStopReason::ModelContextWindowExceeded) => return Err(Code::TooLarge),
        _ => return Err(Code::BadAnswer),
    }
    let last = message.content.iter().rev().find_map(|block| match block {
        BetaContentBlock::Text(block) => Some(block.text.clone()),
        _ => None,
    });
    last.ok_or(Code::BadAnswer)
}

/// OpenRouter reports a failure of the model behind it inside a 200, either for
/// the whole reply or on the one choice.
fn openrouter_answer(reply: &Json) -> Result<String, Code> {
    let choice = &reply["choices"][0];
    for error in [&reply["error"], &choice["error"]] {
        if !error.is_null() {
            let status = error["code"].as_u64().and_then(|n| u16::try_from(n).ok());
            return Err(status.map_or(Code::Overloaded, |n| openrouter_code(n, error)));
        }
    }
    match choice["finish_reason"].as_str() {
        Some("length") => return Err(Code::CutOff),
        Some("content_filter") => return Err(Code::Refused),
        Some("error") => return Err(Code::Overloaded),
        _ => {}
    }
    let message = &choice["message"];
    if message["refusal"]
        .as_str()
        .is_some_and(|why| !why.is_empty())
    {
        return Err(Code::Refused);
    }
    let text = message["content"].as_str().unwrap_or_default();
    if text.trim().is_empty() {
        return Err(Code::BadAnswer);
    }
    Ok(text.to_string())
}

/// The object in a reply. A model that was not held to the schema often wraps
/// one in a code fence or a sentence.
fn read_object(text: &str) -> Option<Json> {
    let object = |text: &str| {
        serde_json::from_str::<Json>(text)
            .ok()
            .filter(Json::is_object)
    };
    object(text).or_else(|| object(text.get(text.find('{')?..=text.rfind('}')?)?))
}

/// The answer as the schema describes it, or nothing when it is not one.
///
/// A provider that enforces a schema sends exactly this. The rest are held to it
/// here: a key left out reads as null, an empty list or an object with nothing in
/// it, whichever the schema allows, and a value of the wrong kind is a wrong
/// answer. A key it does not name is dropped, and so is an item about something it
/// does not list, since what was asked for is no worse for what came with it.
/// Covers the keywords the app's own schemas use.
fn fit(schema: &Json, value: Option<Json>) -> Option<Json> {
    let allows = |kind: &str| match &schema["type"] {
        Json::String(one) => one == kind,
        Json::Array(many) => many.iter().any(|one| one == kind),
        _ => false,
    };
    match value.unwrap_or(Json::Null) {
        Json::Object(mut found) if allows("object") => schema["properties"]
            .as_object()?
            .iter()
            .map(|(key, part)| Some((key.clone(), fit(part, found.remove(key))?)))
            .collect::<Option<serde_json::Map<_, _>>>()
            .map(Json::Object),
        Json::Array(items) if allows("array") => items
            .into_iter()
            .filter(|item| is_asked_for(&schema["items"], item))
            .map(|item| fit(&schema["items"], Some(item)))
            .collect::<Option<Vec<_>>>()
            .map(Json::Array),
        Json::Null if allows("null") => Some(Json::Null),
        Json::Null if allows("array") => Some(json!([])),
        // Each part is empty in its turn, or cannot be and the answer is wrong.
        Json::Null if allows("object") => fit(schema, Some(json!({}))),
        Json::Bool(flag) if allows("boolean") => Some(Json::Bool(flag)),
        Json::String(text) if allows("string") => {
            let named = schema["enum"].as_array();
            named
                .is_none_or(|names| names.iter().any(|name| *name == text))
                .then_some(Json::String(text))
        }
        Json::Number(n) if allows("string") => Some(Json::String(n.to_string())),
        _ => None,
    }
}

/// Whether an item names only what the schema lists, as a report's speeches do.
fn is_asked_for(schema: &Json, item: &Json) -> bool {
    let mut parts = schema["properties"].as_object().into_iter().flatten();
    parts.all(|(key, part)| match (part["enum"].as_array(), &item[key]) {
        (Some(names), said @ Json::String(_)) => names.contains(said),
        _ => true,
    })
}

// --- What went wrong -----------------------------------------------------------

/// Reads a failed call by its status and type, and never by its words.
fn code_of(error: &CallError) -> Code {
    use anthropic::{error::ErrorCode, ErrorType};

    if let Some(code) = error.downcast_ref::<Code>() {
        return *code;
    }
    let error = match error {
        CallError::Api(error) => error,
        CallError::Timeout(_) => return Code::Timeout,
        CallError::Connection(_) => return Code::Offline,
        _ => return Code::BadAnswer,
    };
    if error.status().is_redirection() {
        // The API never sends one, so something on this network answered.
        return Code::Offline;
    }
    let spent = matches!(
        error.error_code(),
        Some(
            ErrorCode::EnforcedSpendLimitReached
                | ErrorCode::ContractSpendLimitReached
                | ErrorCode::LinkedOrganizationSpendLimitReached
        )
    );
    if spent || error.error_type() == Some(&ErrorType::Billing) {
        return Code::NoCredit;
    }
    match error.kind() {
        ApiErrorKind::Authentication | ApiErrorKind::PermissionDenied => Code::BadKey,
        ApiErrorKind::PaymentRequired => Code::NoCredit,
        ApiErrorKind::RateLimit => Code::RateLimited,
        ApiErrorKind::ContentTooLarge => Code::TooLarge,
        ApiErrorKind::RequestTimeout | ApiErrorKind::GatewayTimeout => Code::Timeout,
        // The form of a request is fixed in this file, so a request the API will
        // not take is one the chosen model cannot.
        _ if error.is_client_error() => Code::UnknownModel,
        _ => Code::Overloaded,
    }
}

fn openrouter_code(status: u16, error: &Json) -> Code {
    match status {
        300..=399 => Code::Offline,
        // Moderation answers with the status of a key that is not allowed, and
        // only it says what in the input it objected to.
        403 if error["metadata"]["reasons"].is_array() => Code::Refused,
        401 | 403 => Code::BadKey,
        402 => Code::NoCredit,
        408 | 504 => Code::Timeout,
        413 => Code::TooLarge,
        429 => Code::RateLimited,
        400..=499 => Code::UnknownModel,
        _ => Code::Overloaded,
    }
}

// --- Commands ------------------------------------------------------------------

fn dir() -> Result<PathBuf, Code> {
    crate::config::config_dir().ok_or(Code::NotSaved)
}

/// The line a command uses, off the thread that draws the window: opening one
/// reads the settings and the key.
async fn open_line(provider: Provider, timeout: Duration) -> Result<Line, Code> {
    tauri::async_runtime::spawn_blocking(move || {
        let key = || read_key(&crate::config::config_dir()?, provider);
        Line::open(provider, provider.host(), enabled, key, timeout)
    })
    .await
    .map_err(|_| Code::NoKey)?
}

/// What stops each question in flight, by the id its window gave it.
///
/// [`Notify`] keeps a stop that arrives first, so one that overtakes its question
/// on the way here still counts.
static STOPS: parking_lot::Mutex<BTreeMap<String, Arc<Notify>>> =
    parking_lot::Mutex::new(BTreeMap::new());

fn stop_for(id: &str) -> Arc<Notify> {
    STOPS.lock().entry(id.to_string()).or_default().clone()
}

/// Does the work, unless `id` is stopped first. Work that is stopped is dropped
/// where it stands, which closes its connection and forgets its second attempt.
async fn unless_stopped<T>(
    id: &str,
    work: impl Future<Output = Result<T, Code>>,
) -> Result<T, Code> {
    let stop = stop_for(id);
    let answer = tokio::select! {
        biased;
        () = stop.notified() => Err(Code::Cancelled),
        answer = work => answer,
    };
    STOPS.lock().remove(id);
    answer
}

#[tauri::command(async)]
pub fn ai_save_key(provider: Provider, key: String) -> Result<(), Code> {
    save_key(&dir()?, provider, &key)
}

#[tauri::command(async)]
pub fn ai_remove_key(provider: Provider) -> Result<(), Code> {
    remove_key(&dir()?, provider)
}

/// Which providers have a key saved. Never the key.
#[tauri::command(async)]
pub fn ai_keys() -> Vec<Provider> {
    dir().map(|dir| keyed(&dir)).unwrap_or_default()
}

#[tauri::command]
pub async fn ai_models(provider: Provider) -> Result<Vec<Model>, Code> {
    open_line(provider, LIST_TIMEOUT).await?.models().await
}

#[tauri::command]
pub async fn ai_ask(
    id: String,
    provider: Provider,
    model: String,
    system: String,
    text: String,
    schema: Json,
) -> Result<Json, Code> {
    unless_stopped(&id, async {
        open_line(provider, ASK_TIMEOUT)
            .await?
            .ask(&model, &system, &text, schema)
            .await
    })
    .await
}

/// Stops the question a window asked under this id.
#[tauri::command]
pub fn ai_cancel(id: String) {
    stop_for(&id).notify_one();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Mutex;

    const KEY: &str = "sk-test-0123456789";
    const PATIENCE: Duration = Duration::from_secs(20);

    /// A provider on this machine. It counts what connects as well as what asks,
    /// so a test that says nothing was sent is about the socket.
    struct Fake {
        host: String,
        seen: Arc<Mutex<Vec<String>>>,
    }

    impl Fake {
        /// Answers each connection with the next reply, and repeats the last.
        /// A reply is a status line, more headers and a body.
        fn new(replies: Vec<(&'static str, &'static str, Json)>) -> Fake {
            let listener = TcpListener::bind("127.0.0.1:0").expect("a port");
            let host = format!("http://{}", listener.local_addr().unwrap());
            let seen = Arc::new(Mutex::new(Vec::new()));
            let log = seen.clone();
            std::thread::spawn(move || {
                for (n, stream) in listener.incoming().enumerate() {
                    let slot = {
                        let mut log = log.lock().unwrap();
                        log.push(String::new());
                        log.len() - 1
                    };
                    let mut stream = stream.expect("a connection");
                    let asked = read_request(&stream);
                    log.lock().unwrap()[slot] = asked;
                    let Some((status, headers, body)) =
                        replies.get(n.min(replies.len().saturating_sub(1)))
                    else {
                        // No reply at all, held open until the caller gives up.
                        std::thread::sleep(Duration::from_secs(3));
                        continue;
                    };
                    let body = body.to_string();
                    let _ = write!(
                        stream,
                        "HTTP/1.1 {status}\r\ncontent-type: application/json\r\nconnection: close\r\n{headers}content-length: {}\r\n\r\n{body}",
                        body.len()
                    );
                }
            });
            Fake { host, seen }
        }

        fn line(&self, provider: Provider) -> Line {
            open(provider, &self.host, ON)
        }

        fn requests(&self) -> Vec<String> {
            self.seen.lock().unwrap().clone()
        }

        /// Waits for the first request to have come in whole.
        async fn asked(&self) {
            while self.requests().iter().all(String::is_empty) {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }
    }

    fn read_request(stream: &TcpStream) -> String {
        let mut reader = BufReader::new(stream);
        let mut text = String::new();
        let mut length = 0;
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line).unwrap_or(0) == 0 {
                return text;
            }
            let lower = line.to_ascii_lowercase();
            if let Some(n) = lower.strip_prefix("content-length:") {
                length = n.trim().parse().unwrap();
            }
            let blank = line == "\r\n";
            text.push_str(&line);
            if blank {
                break;
            }
        }
        let mut body = vec![0; length];
        reader.read_exact(&mut body).unwrap();
        text + &String::from_utf8(body).unwrap()
    }

    const ON: fn() -> bool = || true;
    const OFF: fn() -> bool = || false;

    fn open(provider: Provider, host: &str, switch: fn() -> bool) -> Line {
        Line::open(provider, host, switch, || Some(KEY.to_string()), PATIENCE)
            .unwrap_or_else(|code| panic!("no line: {code:?}"))
    }

    fn schema() -> Json {
        json!({
            "type": "object",
            "properties": {
                "round": { "type": ["string", "null"] },
                "judges": { "type": "array", "items": { "type": "string" } },
            },
            "required": ["round", "judges"],
            "additionalProperties": false,
        })
    }

    async fn ask(line: &Line) -> Result<Json, Code> {
        let model = match line.provider {
            Provider::Anthropic => "claude-opus-5-6",
            Provider::OpenRouter => "some/model",
        };
        line.ask(model, "Read this.", "Round 5", schema()).await
    }

    fn claude(stop: &str, text: &str) -> Json {
        json!({
            "id": "msg_1", "type": "message", "role": "assistant",
            "model": "claude-opus-5-6", "stop_reason": stop, "stop_sequence": null,
            "content": [
                { "type": "thinking", "thinking": "", "signature": "x" },
                { "type": "text", "text": text },
            ],
            "usage": { "input_tokens": 1, "output_tokens": 1 },
        })
    }

    fn claude_error(kind: &str) -> Json {
        json!({
            "type": "error",
            "error": { "type": kind, "message": format!("{KEY} was here") },
            "request_id": "req_1",
        })
    }

    fn router(finish: &str, text: &str) -> Json {
        json!({ "choices": [{ "finish_reason": finish, "message": { "content": text } }] })
    }

    const GOOD: &str = r#"{"round":"Round 5","judges":["Ada Lovelace"]}"#;

    fn good() -> Json {
        serde_json::from_str(GOOD).unwrap()
    }

    // --- The switch ---

    #[test]
    fn ai_is_off_unless_the_file_says_otherwise() {
        assert!(enabled_in("[plus]\nai_enabled = true\n"));
        for off in [
            "",
            "[plus]\nai_enabled = false\n",
            "[plus]\nai_provider = \"anthropic\"\n",
            "[plus]\nai_enabled = \"yes\"\n",
            "ai_enabled = true\n",
            "plus = true\n",
            "[plus]\nai_enabled = tru",
        ] {
            assert!(!enabled_in(off), "{off}");
        }
    }

    /// Nothing connects with the switch off, and the same requests connect with
    /// it on, which is what makes an untouched socket mean the switch held.
    #[tokio::test]
    async fn off_never_connects() {
        for provider in Provider::ALL {
            let fake = Fake::new(vec![("200 OK", "", json!({}))]);
            let line = |on| {
                let key = || Some(KEY.to_string());
                Line::open(provider, &fake.host, on, key, PATIENCE)
            };
            let both = async |on: fn() -> bool| {
                let listed = match line(on) {
                    Ok(line) => line.models().await.map(drop),
                    Err(code) => Err(code),
                };
                let asked = match line(on) {
                    Ok(line) => ask(&line).await.map(drop),
                    Err(code) => Err(code),
                };
                [listed, asked]
            };

            assert_eq!(both(OFF).await, [Err(Code::Off), Err(Code::Off)]);
            assert_eq!(fake.requests().len(), 0, "{provider:?} connected while off");
            let on = both(ON).await;
            assert!(!on.contains(&Err(Code::Off)), "{provider:?} {on:?}");
            assert_eq!(
                fake.requests().len(),
                2,
                "{provider:?} is reachable when on"
            );
        }
    }

    /// The switch is asked first, so it is also what a debater hears about first.
    #[test]
    fn off_is_said_before_a_missing_key() {
        let host = "http://127.0.0.1:1";
        let line = |on| Line::open(Provider::Anthropic, host, on, || None, PATIENCE).err();
        assert_eq!(line(OFF), Some(Code::Off));
        assert_eq!(line(ON), Some(Code::NoKey));
    }

    /// A busy provider is asked again a few seconds later, and the switch can be
    /// thrown in between. `a_passing_failure_is_tried_once_more` is the control:
    /// the same exchange with the switch left on asks twice.
    #[tokio::test]
    async fn off_stops_the_second_attempt() {
        static SWITCH: AtomicBool = AtomicBool::new(true);
        for provider in Provider::ALL {
            SWITCH.store(true, Ordering::SeqCst);
            let busy = ("503 Unavailable", "retry-after: 1\r\n", json!({}));
            let fake = Fake::new(vec![busy]);
            let line = open(provider, &fake.host, || SWITCH.load(Ordering::SeqCst));
            let thrown = async {
                fake.asked().await;
                SWITCH.store(false, Ordering::SeqCst);
            };
            let (answer, ()) = tokio::join!(ask(&line), thrown);
            assert_eq!(answer, Err(Code::Off), "{provider:?}");
            assert_eq!(fake.requests().len(), 1, "{provider:?} was asked while off");
        }
    }

    // --- Stopping ---

    #[tokio::test]
    async fn a_stopped_question_is_not_asked_again() {
        for provider in Provider::ALL {
            let busy = ("503 Unavailable", "retry-after: 1\r\n", json!({}));
            let fake = Fake::new(vec![busy]);
            let line = fake.line(provider);
            let id = format!("stopped-{provider:?}");
            let stop = async {
                fake.asked().await;
                ai_cancel(id.clone());
            };
            let (answer, ()) = tokio::join!(unless_stopped(&id, ask(&line)), stop);
            assert_eq!(answer, Err(Code::Cancelled), "{provider:?}");
            tokio::time::sleep(Duration::from_millis(1500)).await;
            assert_eq!(fake.requests().len(), 1, "{provider:?} was asked again");
        }
    }

    #[tokio::test]
    async fn a_question_does_not_outwait_its_stop() {
        for provider in Provider::ALL {
            let silent = Fake::new(vec![]);
            let line = silent.line(provider);
            let id = format!("silent-{provider:?}");
            let stop = async {
                silent.asked().await;
                ai_cancel(id.clone());
            };
            let asked = async { tokio::join!(unless_stopped(&id, ask(&line)), stop).0 };
            let answer = tokio::time::timeout(Duration::from_secs(2), asked).await;
            assert_eq!(answer, Ok(Err(Code::Cancelled)), "{provider:?}");
        }
    }

    #[tokio::test]
    async fn a_stop_is_for_one_question_and_may_come_first() {
        let work = || async { Ok::<_, Code>("done") };
        ai_cancel("early".into());
        assert_eq!(
            unless_stopped("early", work()).await,
            Err(Code::Cancelled),
            "a stop that overtook its question"
        );
        assert_eq!(unless_stopped("early", work()).await, Ok("done"));
        ai_cancel("another".into());
        assert_eq!(unless_stopped("this one", work()).await, Ok("done"));
        assert!(!STOPS.lock().contains_key("this one"), "nothing is kept");
    }

    // --- Keys ---

    fn scratch(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ebb-ai-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn a_key_is_kept_by_provider_and_only_its_presence_is_told() {
        let dir = scratch("keys");
        assert_eq!(keyed(&dir), []);
        save_key(&dir, Provider::OpenRouter, &format!("  {KEY}\n")).unwrap();
        assert_eq!(keyed(&dir), [Provider::OpenRouter]);
        assert_eq!(read_key(&dir, Provider::OpenRouter).as_deref(), Some(KEY));
        assert_eq!(read_key(&dir, Provider::Anthropic), None);
        assert_eq!(
            serde_json::to_value(keyed(&dir)).unwrap(),
            json!(["openrouter"])
        );

        save_key(&dir, Provider::OpenRouter, "sk-another-one").unwrap();
        assert_eq!(
            read_key(&dir, Provider::OpenRouter).as_deref(),
            Some("sk-another-one")
        );

        remove_key(&dir, Provider::OpenRouter).unwrap();
        remove_key(&dir, Provider::OpenRouter).expect("removing twice is fine");
        assert_eq!(keyed(&dir), []);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn a_key_file_is_this_accounts_alone() {
        use std::os::unix::fs::PermissionsExt;
        let dir = scratch("mode");
        save_key(&dir, Provider::Anthropic, KEY).unwrap();
        let meta = std::fs::metadata(key_path(&dir, Provider::Anthropic)).unwrap();
        assert_eq!(meta.permissions().mode() & 0o777, 0o600);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// `read_flow_file` opens whatever path it is given, so what it asks first is
    /// what keeps a saved key on this side of the shell.
    #[test]
    fn a_saved_key_is_not_a_flow_to_open() {
        let dir = scratch("private");
        save_key(&dir, Provider::Anthropic, KEY).unwrap();
        for sub in ["swap", "flows"] {
            std::fs::create_dir_all(dir.join(sub)).unwrap();
        }
        for file in ["identity.key", "a round.ebb", "swap/0a1b.ebb", "swap/notes"] {
            std::fs::write(dir.join(file), "{}").unwrap();
        }
        for private in [
            "ai-anthropic.key",
            "identity.key",
            "./ai-anthropic.key",
            "swap/../ai-anthropic.key",
        ] {
            assert!(is_private_in(&dir, &dir.join(private)), "{private}");
        }
        #[cfg(unix)]
        {
            let link = dir.join("flows/round.ebb");
            std::os::unix::fs::symlink(key_path(&dir, Provider::Anthropic), &link).unwrap();
            assert!(is_private_in(&dir, &link), "a link to a key is the key");
        }
        for open in [
            "a round.ebb",
            "swap/0a1b.ebb",
            "swap/notes",
            "swap/gone.ebb",
        ] {
            assert!(!is_private_in(&dir, &dir.join(open)), "{open}");
        }
        assert!(!is_private_in(
            &dir.join("missing"),
            &dir.join("a round.ebb")
        ));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn opening_a_flow_does_not_give_a_key_back() {
        let home = scratch("open");
        let was = std::env::var_os("XDG_CONFIG_HOME");
        std::env::set_var("XDG_CONFIG_HOME", &home);
        let dir = crate::config::config_dir().unwrap();
        save_key(&dir, Provider::Anthropic, KEY).unwrap();
        std::fs::create_dir_all(dir.join("swap")).unwrap();
        std::fs::write(dir.join("swap/0a1b.ebb"), "a round").unwrap();
        let read = |path: PathBuf| {
            let opened = crate::flowfile::read_flow_file(path.to_string_lossy().into_owned());
            opened.map(|flow| serde_json::to_value(flow).unwrap()["text"].clone())
        };
        let key = read(key_path(&dir, Provider::Anthropic));
        let copy = read(dir.join("swap/0a1b.ebb"));
        match was {
            Some(was) => std::env::set_var("XDG_CONFIG_HOME", was),
            None => std::env::remove_var("XDG_CONFIG_HOME"),
        }
        assert!(key.is_err_and(|said| !said.contains(KEY)));
        assert_eq!(copy, Ok(json!("a round")), "a recovery copy still opens");
        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn what_could_not_be_a_key_is_not_saved() {
        let dir = scratch("junk");
        for junk in ["", "   ", "short", "two words here", "sk-\r\nhost: evil"] {
            let saved = save_key(&dir, Provider::Anthropic, junk);
            assert_eq!(saved, Err(Code::BadKey), "{junk:?}");
        }
        assert!(!dir.exists());
    }

    #[test]
    fn a_key_that_cannot_be_written_says_so() {
        let dir = scratch("blocked");
        std::fs::write(&dir, "a file where the folder goes").unwrap();
        let saved = save_key(&dir, Provider::Anthropic, KEY);
        assert_eq!(saved, Err(Code::NotSaved));
        let _ = std::fs::remove_file(&dir);
    }

    // --- Asking ---

    #[tokio::test]
    async fn anthropic_is_sent_the_schema_and_answers_with_the_object() {
        let fake = Fake::new(vec![("200 OK", "", claude("end_turn", GOOD))]);
        let line = fake.line(Provider::Anthropic);
        assert_eq!(ask(&line).await, Ok(good()));

        let sent = &fake.requests()[0];
        assert!(sent.starts_with("POST /v1/messages"), "{sent}");
        assert!(sent.contains(KEY), "the key goes to its provider");
        assert!(sent.contains("server-side-fallback-2026-07-01"));
        for about_the_machine in ["x-stainless-os", "x-stainless-arch"] {
            assert!(!sent.to_lowercase().contains(about_the_machine), "{sent}");
        }
        let body: Json = serde_json::from_str(sent.split("\r\n\r\n").nth(1).unwrap()).unwrap();
        assert_eq!(body["model"], "claude-opus-5-6");
        assert_eq!(body["system"], "Read this.");
        assert_eq!(body["fallbacks"], "default");
        assert_eq!(body["output_config"]["effort"], "medium");
        assert_eq!(body["output_config"]["format"]["type"], "json_schema");
        assert_eq!(body["output_config"]["format"]["schema"], schema());
        assert!(!body.to_string().contains(KEY));
    }

    /// Haiku has no fallback, and the models before effort levels refuse one.
    #[tokio::test]
    async fn a_model_is_only_sent_what_it_takes() {
        for (model, effort, fallbacks) in [
            ("claude-sonnet-5-6", true, true),
            ("claude-haiku-5-5", true, false),
            ("claude-haiku-4-5", false, false),
            ("claude-from-next-year", false, false),
        ] {
            let fake = Fake::new(vec![("200 OK", "", claude("end_turn", GOOD))]);
            let line = fake.line(Provider::Anthropic);
            line.ask(model, "s", "t", schema()).await.unwrap();
            let sent = &fake.requests()[0];
            assert_eq!(sent.contains("\"effort\""), effort, "{model}");
            assert_eq!(sent.contains("\"fallbacks\""), fallbacks, "{model}");
        }
    }

    #[tokio::test]
    async fn openrouter_is_sent_the_schema_twice_and_answers_with_the_object() {
        let fake = Fake::new(vec![("200 OK", "", router("stop", GOOD))]);
        let line = fake.line(Provider::OpenRouter);
        assert_eq!(ask(&line).await, Ok(good()));

        let sent = &fake.requests()[0];
        assert!(sent.starts_with("POST /api/v1/chat/completions"), "{sent}");
        assert!(sent.contains(&format!("Bearer {KEY}")));
        let body: Json = serde_json::from_str(sent.split("\r\n\r\n").nth(1).unwrap()).unwrap();
        assert_eq!(body["response_format"]["json_schema"]["schema"], schema());
        let told = body["messages"][0]["content"].as_str().unwrap();
        assert!(told.starts_with("Read this."));
        assert!(told.contains(&schema().to_string()));
        assert_eq!(
            body["messages"][1],
            json!({ "role": "user", "content": "Round 5" })
        );
    }

    /// Every way a provider can turn a request down, and the word for each.
    #[tokio::test]
    async fn every_refusal_has_its_word() {
        let claude_cases = [
            (
                "401 Unauthorized",
                claude_error("authentication_error"),
                Code::BadKey,
            ),
            (
                "403 Forbidden",
                claude_error("permission_error"),
                Code::BadKey,
            ),
            (
                "402 Payment Required",
                claude_error("billing_error"),
                Code::NoCredit,
            ),
            (
                "400 Bad Request",
                claude_error("billing_error"),
                Code::NoCredit,
            ),
            (
                "400 Bad Request",
                claude_error("invalid_request_error"),
                Code::UnknownModel,
            ),
            (
                "404 Not Found",
                claude_error("not_found_error"),
                Code::UnknownModel,
            ),
            (
                "413 Too Large",
                claude_error("request_too_large"),
                Code::TooLarge,
            ),
            ("302 Found", json!({}), Code::Offline),
            ("200 OK", claude("refusal", ""), Code::Refused),
            ("200 OK", claude("max_tokens", "{\"round\":"), Code::CutOff),
            (
                "200 OK",
                claude("schema_enforcement_failed", "{"),
                Code::BadAnswer,
            ),
            (
                "200 OK",
                claude("model_context_window_exceeded", ""),
                Code::TooLarge,
            ),
            ("200 OK", claude("end_turn", "Sorry, no."), Code::BadAnswer),
            (
                "200 OK",
                claude("end_turn", "{\"round\":true}"),
                Code::BadAnswer,
            ),
            ("200 OK", json!({ "not": "a message" }), Code::BadAnswer),
        ];
        for (status, body, code) in claude_cases {
            let fake = Fake::new(vec![(status, "location: http://127.0.0.1:1/\r\n", body)]);
            let answer = ask(&fake.line(Provider::Anthropic)).await;
            assert_eq!(answer, Err(code), "anthropic {status}");
            assert_eq!(fake.requests().len(), 1, "asked once: {status} {code:?}");
        }

        let error = |code: u16| json!({ "error": { "code": code, "message": KEY } });
        let flagged = json!({
            "error": { "code": 403, "message": "", "metadata": { "reasons": ["violence"] } }
        });
        let router_cases = [
            ("401 Unauthorized", error(401), Code::BadKey),
            ("403 Forbidden", error(403), Code::BadKey),
            ("403 Forbidden", flagged, Code::Refused),
            ("402 Payment Required", error(402), Code::NoCredit),
            ("400 Bad Request", error(400), Code::UnknownModel),
            ("404 Not Found", error(404), Code::UnknownModel),
            ("413 Too Large", error(413), Code::TooLarge),
            ("302 Found", json!({}), Code::Offline),
            ("200 OK", error(429), Code::RateLimited),
            ("200 OK", error(502), Code::Overloaded),
            ("200 OK", router("content_filter", ""), Code::Refused),
            ("200 OK", router("length", "{\"round\":"), Code::CutOff),
            ("200 OK", router("error", ""), Code::Overloaded),
            ("200 OK", router("stop", ""), Code::BadAnswer),
            (
                "200 OK",
                router("stop", "Round 5, I think."),
                Code::BadAnswer,
            ),
            ("200 OK", json!([]), Code::BadAnswer),
        ];
        for (status, body, code) in router_cases {
            let fake = Fake::new(vec![(status, "location: http://127.0.0.1:1/\r\n", body)]);
            let answer = ask(&fake.line(Provider::OpenRouter)).await;
            assert_eq!(answer, Err(code), "openrouter {status}");
            assert_eq!(fake.requests().len(), 1, "asked once: {status} {code:?}");
        }
    }

    /// A busy provider is asked once more and no more than that, on either route.
    #[tokio::test]
    async fn a_passing_failure_is_tried_once_more() {
        let routes = [
            (Provider::Anthropic, claude("end_turn", GOOD)),
            (Provider::OpenRouter, router("stop", GOOD)),
        ];
        for (provider, answer) in routes {
            for (status, code) in [
                ("429 Too Many Requests", Code::RateLimited),
                ("503 Unavailable", Code::Overloaded),
            ] {
                let busy = (status, "", json!({}));
                let once = Fake::new(vec![busy.clone(), ("200 OK", "", answer.clone())]);
                assert_eq!(ask(&once.line(provider)).await, Ok(good()), "{provider:?}");
                assert_eq!(once.requests().len(), 2);

                let always = Fake::new(vec![busy]);
                assert_eq!(ask(&always.line(provider)).await, Err(code), "{provider:?}");
                assert_eq!(always.requests().len(), 2, "{provider:?} {status}");
            }

            // Told to come back in a minute, it says so now.
            let limited = ("429 Too Many Requests", "retry-after: 60\r\n", json!({}));
            let later = Fake::new(vec![limited]);
            let answer = ask(&later.line(provider)).await;
            assert_eq!(answer, Err(Code::RateLimited));
            assert_eq!(later.requests().len(), 1, "{provider:?} waited a minute");
        }
    }

    #[tokio::test]
    async fn no_network_and_no_answer_are_told_apart() {
        for provider in Provider::ALL {
            let closed = TcpListener::bind("127.0.0.1:0").unwrap();
            let host = format!("http://{}", closed.local_addr().unwrap());
            drop(closed);
            let answer = ask(&open(provider, &host, ON)).await;
            assert_eq!(answer, Err(Code::Offline), "{provider:?}");

            let silent = Fake::new(vec![]);
            let line = Line {
                timeout: Duration::from_millis(300),
                ..silent.line(provider)
            };
            assert_eq!(ask(&line).await, Err(Code::Timeout), "{provider:?}");
        }
    }

    #[tokio::test]
    async fn what_is_too_long_or_misnamed_is_never_sent() {
        for provider in Provider::ALL {
            let fake = Fake::new(vec![("200 OK", "", json!({}))]);
            let line = fake.line(provider);
            let long = "x".repeat(MAX_SENT_BYTES);
            let answer = line.ask("some/model", "s", &long, schema()).await;
            assert_eq!(answer, Err(Code::TooLarge));
            for model in [
                "",
                "x",
                "~",
                "two words",
                "../../etc",
                "~/etc",
                "a\nb",
                KEY,
                "claude-opus-5-6sk-ant-api03-Ab1_xyAA",
                "sk-or-v1-0123456789",
            ] {
                let answer = line.ask(model, "s", "t", schema()).await;
                assert_eq!(answer, Err(Code::UnknownModel), "{model:?}");
            }
            assert_eq!(fake.requests().len(), 0);
        }
    }

    // --- Models ---

    #[tokio::test]
    async fn the_model_lists_are_read() {
        let model = |id: &str, name: &str| {
            json!({
                "type": "model", "id": id, "display_name": name,
                "created_at": "2026-12-01T00:00:00Z", "capabilities": null,
                "deprecated_at": null, "line": null, "max_input_tokens": 1000000,
                "max_tokens": 128000, "retires_at": null,
            })
        };
        let page = json!({
            "data": [model("claude-opus-5-6", "Claude Opus 5.6")],
            "has_more": false, "first_id": "claude-opus-5-6", "last_id": "claude-opus-5-6",
        });
        let fake = Fake::new(vec![("200 OK", "", page)]);
        let models = fake.line(Provider::Anthropic).models().await.unwrap();
        assert_eq!(
            serde_json::to_value(models).unwrap(),
            json!([{ "id": "claude-opus-5-6", "name": "Claude Opus 5.6" }])
        );
        assert!(fake.requests()[0].starts_with("GET /v1/models"));

        let catalog = json!({ "data": [
            { "id": "a/writes", "name": "A: Writes",
              "architecture": { "output_modalities": ["text"] } },
            { "id": "a/draws", "architecture": { "output_modalities": ["image"] } },
            { "id": "a/quiet" },
            { "id": "~a/writes-latest", "name": "A: Writes, the latest" },
            { "id": "not an id", "name": "Broken" },
            { "name": "No id" },
        ] });
        let fake = Fake::new(vec![("200 OK", "", catalog)]);
        let models = fake.line(Provider::OpenRouter).models().await.unwrap();
        assert_eq!(
            serde_json::to_value(models).unwrap(),
            json!([
                { "id": "a/writes", "name": "A: Writes" },
                { "id": "a/quiet", "name": "a/quiet" },
                { "id": "~a/writes-latest", "name": "A: Writes, the latest" },
            ])
        );
        assert!(fake.requests()[0].starts_with("GET /api/v1/models"));
    }

    // --- Reading an answer ---

    #[test]
    fn an_object_is_found_in_what_surrounds_it() {
        for text in [
            GOOD.to_string(),
            format!("```json\n{GOOD}\n```"),
            format!("Here it is:\n{GOOD}\nAnything else?"),
        ] {
            assert_eq!(read_object(&text), Some(good()), "{text}");
        }
        for text in ["", "[1]", "none", "} {", "{\"round\":"] {
            assert_eq!(read_object(text), None, "{text}");
        }
    }

    #[test]
    fn an_answer_is_held_to_its_schema() {
        let read = |value: Json| fit(&schema(), Some(value));
        assert_eq!(
            read(json!({ "extra": 1, "judges": null })),
            Some(json!({ "round": null, "judges": [] })),
            "left out is empty, and unasked is dropped"
        );
        assert_eq!(
            read(json!({ "round": 5, "judges": [] })),
            Some(json!({ "round": "5", "judges": [] }))
        );
        for wrong in [
            json!({ "round": {}, "judges": [] }),
            json!({ "round": "5", "judges": "Ada" }),
            json!({ "round": "5", "judges": [["Ada"]] }),
        ] {
            assert_eq!(read(wrong.clone()), None, "{wrong}");
        }
        let speech = json!({ "type": "string", "enum": ["1AC", "1NC"] });
        assert_eq!(fit(&speech, Some(json!("1AC"))), Some(json!("1AC")));
        assert_eq!(fit(&speech, Some(json!("2AC"))), None);
    }

    /// A blast that names one team leaves a model with nothing to say about the
    /// other, and the ones that are not held to a schema say null.
    #[test]
    fn a_part_with_nothing_said_is_empty() {
        let team = json!({
            "type": "object",
            "properties": {
                "school": { "type": ["string", "null"] },
                "debaters": { "type": "array", "items": { "type": "string" } },
            },
        });
        let schema = json!({
            "type": "object",
            "properties": {
                "aff": team,
                "neg": team,
                "sides_known": { "type": ["boolean", "null"] },
            },
        });
        let aff = json!({ "school": "Emory", "debaters": ["Rosen"] });
        let filled = json!({
            "aff": aff,
            "neg": { "school": null, "debaters": [] },
            "sides_known": null,
        });
        for said in [json!({ "aff": aff }), json!({ "aff": aff, "neg": null })] {
            assert_eq!(fit(&schema, Some(said)), Some(filled.clone()));
        }

        let entry = json!({
            "type": "object",
            "properties": { "speech": { "type": "string", "enum": ["1AC"] } },
        });
        assert_eq!(
            fit(&entry, None),
            None,
            "a speech with no name is no speech"
        );
    }

    /// A report asks about four speeches at most, and a model that is not held to
    /// the schema may answer for one more.
    #[test]
    fn a_speech_nobody_asked_about_is_dropped() {
        let schema = json!({
            "type": "object",
            "properties": {
                "speeches": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "speech": { "type": "string", "enum": ["1AC", "1NC", "2NR"] },
                            "arguments": { "type": "array", "items": { "type": "string" } },
                        },
                    },
                },
            },
        });
        let entry = |speech: &str, said: Json| json!({ "speech": speech, "arguments": said });
        let read = |speeches: Vec<Json>| fit(&schema, Some(json!({ "speeches": speeches })));
        let asked = vec![
            entry("1AC", json!(["Taiwan"])),
            entry("1NC", json!(["Politics DA", "Case"])),
            entry("2NR", json!(["Case"])),
        ];
        let whole = Some(json!({ "speeches": asked }));
        for extra in [entry("2AR", json!([])), entry("2AC", json!(["perm"]))] {
            let mut more = asked.clone();
            more.insert(1, extra.clone());
            assert_eq!(read(more), whole, "{extra}");
        }
        for wrong in [
            entry("1AC", json!("Taiwan")),
            json!({ "arguments": ["Taiwan"] }),
            json!("Taiwan"),
        ] {
            assert_eq!(read(vec![wrong.clone()]), None, "{wrong}");
        }
    }

    /// The words the frontend's messages are keyed by.
    #[test]
    fn a_code_crosses_as_one_plain_word() {
        let codes = [Code::Off, Code::Cancelled, Code::NoKey, Code::NotSaved];
        let words: Vec<_> = codes
            .iter()
            .map(|code| serde_json::to_value(code).unwrap())
            .collect();
        assert_eq!(words, ["off", "cancelled", "no-key", "not-saved"]);
    }
}
