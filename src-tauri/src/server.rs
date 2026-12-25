//! The app's single local origin (http://127.0.0.1:<port>):
//! - the built React UI, served from the assets embedded in the executable
//! - `/api/playback/*`, proxied to the Node sidecar (same routes as the website's Vercel functions)
//! - `/streaming-service/*`, a Stremio-Service-compatible API the UI already auto-detects, backed by
//!   the built-in torrent engine and the sidecar's media relay
//!
//! Loopback is reachable by every program and web page on the computer, so requests from other
//! sites (cross-site fetches, DNS rebinding) are refused.

use std::convert::Infallible;
use std::io::SeekFrom;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, Response, StatusCode, Uri};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::IntoResponse;
use axum::routing::{any, get, post};
use axum::{Json, Router};
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt;
use hyper_util::client::legacy::{connect::HttpConnector, Client};
use hyper_util::rt::TokioExecutor;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;

use crate::mpv::{Mpv, Op as MpvOp};
use crate::sidecar::Sidecar;
use crate::torrent::{content_type, Torrents};

#[derive(Clone)]
pub struct AppState {
    app: tauri::AppHandle,
    port: u16,
    sidecar: Sidecar,
    torrents: Arc<Torrents>,
    mpv: Arc<Mpv>,
    updates: Arc<crate::updater::Updater>,
    client: Client<HttpConnector, Body>,
}

impl AppState {
    pub fn new(app: tauri::AppHandle, port: u16, sidecar: Sidecar, torrents: Arc<Torrents>, mpv: Arc<Mpv>, updates: Arc<crate::updater::Updater>) -> Self {
        let client = Client::builder(TokioExecutor::new()).build_http();
        AppState { app, port, sidecar, torrents, mpv, updates, client }
    }
}

async fn mpv_command(State(state): State<AppState>, Json(op): Json<MpvOp>) -> Response<Body> {
    match state.mpv.handle(op).await {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(error) => {
            tracing::warn!(%error, "mpv command failed");
            (StatusCode::UNPROCESSABLE_ENTITY, error.to_string()).into_response()
        }
    }
}

async fn window_command(State(state): State<AppState>, Json(op): Json<crate::window::Op>) -> Response<Body> {
    match crate::window::handle(&state.app, op) {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(error) => (StatusCode::UNPROCESSABLE_ENTITY, error.to_string()).into_response(),
    }
}

async fn window_state(State(state): State<AppState>) -> Response<Body> {
    match crate::window::state(&state.app) {
        Ok(value) => Json(value).into_response(),
        Err(error) => (StatusCode::INTERNAL_SERVER_ERROR, error.to_string()).into_response(),
    }
}

async fn update_status(State(state): State<AppState>) -> Response<Body> {
    Json(state.updates.status()).into_response()
}

async fn update_install(State(state): State<AppState>) -> Response<Body> {
    match state.updates.install_now() {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(error) => (StatusCode::CONFLICT, error.to_string()).into_response(),
    }
}

async fn mpv_events(State(state): State<AppState>) -> Sse<impl tokio_stream::Stream<Item = Result<Event, Infallible>>> {
    let stream = BroadcastStream::new(state.mpv.subscribe())
        .filter_map(|line| line.ok().map(|line| Ok(Event::default().data(line))));
    Sse::new(stream).keep_alive(KeepAlive::default())
}

pub async fn serve(listener: tokio::net::TcpListener, state: AppState) -> anyhow::Result<()> {
    let router = Router::new()
        .route("/api/playback/{*rest}", any(to_sidecar))
        .route("/streaming-service/settings", get(settings))
        .route("/streaming-service/proxy/{*rest}", get(service_proxy).head(service_proxy))
        .route("/streaming-service/{hash}/{file}", get(torrent_stream).head(torrent_stream))
        .route("/hlsv2/{*rest}", any(no_conversion))
        .route("/desktop/mpv", post(mpv_command))
        .route("/desktop/mpv/events", get(mpv_events))
        .route("/desktop/window", get(window_state).post(window_command))
        .route("/desktop/update", get(update_status))
        .route("/desktop/update/install", post(update_install))
        .fallback(get(asset))
        .layer(middleware::from_fn_with_state(state.clone(), local_only))
        .with_state(state);
    axum::serve(listener, router).await?;
    Ok(())
}

async fn local_only(State(state): State<AppState>, request: Request, next: Next) -> Response<Body> {
    let headers = request.headers();
    let host_ok = headers
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .is_some_and(|h| h == format!("127.0.0.1:{}", state.port) || h == format!("localhost:{}", state.port));
    let own = format!("http://127.0.0.1:{}", state.port);
    let origin_ok = headers.get(header::ORIGIN).is_none_or(|o| o.as_bytes() == own.as_bytes());
    let site_ok = headers.get("sec-fetch-site").is_none_or(|s| s != "cross-site");
    if !(host_ok && origin_ok && site_ok) {
        return (StatusCode::FORBIDDEN, "This service is available only to the A&D MAX app.").into_response();
    }
    next.run(request).await
}

async fn asset(State(state): State<AppState>, uri: Uri) -> Response<Body> {
    let path = uri.path().trim_start_matches('/');
    let resolver = state.app.asset_resolver();
    // Client-side routes (/watch/..., /auth) get the app shell; missing files keep their 404.
    let looks_like_file = path.rsplit('/').next().is_some_and(|last| last.contains('.'));
    // The resolver itself falls back to index.html; a missing script must stay a 404, not HTML.
    let found = resolver
        .get(path.to_string())
        .filter(|a| {
            let is_shell = a.bytes.get(..9).is_some_and(|b| b.eq_ignore_ascii_case(b"<!doctype"));
            !(looks_like_file && !path.ends_with(".html") && is_shell)
        })
        .or_else(|| (!looks_like_file).then(|| resolver.get("index.html".into())).flatten());
    let Some(asset) = found else { return StatusCode::NOT_FOUND.into_response() };
    let cache = if path.starts_with("assets/") { "public, max-age=31536000, immutable" } else { "no-cache" };
    let mut response = Response::new(Body::from(asset.bytes));
    let headers = response.headers_mut();
    if let Ok(mime) = HeaderValue::from_str(&asset.mime_type) {
        headers.insert(header::CONTENT_TYPE, mime);
    }
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    response
}

async fn forward(state: &AppState, mut request: Request) -> Response<Body> {
    let port = match state.sidecar.port().await {
        Ok(port) => port,
        Err(error) => {
            tracing::error!(%error, "playback service unavailable");
            return (StatusCode::SERVICE_UNAVAILABLE, "The playback service is starting. Try again.").into_response();
        }
    };
    let path = request.uri().path_and_query().map(|p| p.as_str().to_owned()).unwrap_or_default();
    let Ok(uri) = format!("http://127.0.0.1:{port}{path}").parse::<Uri>() else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    // Host and Origin are passed through unchanged: the sidecar's same-origin check compares them.
    *request.uri_mut() = uri;
    match state.client.request(request).await {
        Ok(response) => response.map(Body::new),
        Err(error) => {
            tracing::warn!(%error, "playback service request failed");
            StatusCode::BAD_GATEWAY.into_response()
        }
    }
}

async fn to_sidecar(State(state): State<AppState>, request: Request) -> Response<Body> {
    forward(&state, request).await
}

/// The UI checks for a JSON answer here to decide a streaming service is available.
async fn settings() -> impl IntoResponse {
    let body = serde_json::json!({
        "options": [],
        "values": { "serverVersion": env!("CARGO_PKG_VERSION"), "appPath": "", "builtIn": true, "transcodeProfile": null }
    });
    ([(header::CONTENT_TYPE, "application/json")], body.to_string())
}

/// Stremio's header proxy (`/proxy/d=<origin>&h=Name:Value/<path>`) maps onto the sidecar's relay.
async fn service_proxy(State(state): State<AppState>, request: Request) -> Response<Body> {
    let Some(query) = relay_query(request.uri()) else { return StatusCode::BAD_REQUEST.into_response() };
    let (mut parts, body) = request.into_parts();
    let Ok(uri) = format!("/api/playback/media?{query}").parse() else { return StatusCode::BAD_REQUEST.into_response() };
    parts.uri = uri;
    forward(&state, Request::from_parts(parts, body)).await
}

// Kept out of the async handler: the URL serializer is not Send.
fn relay_query(uri: &Uri) -> Option<String> {
    let raw = uri.path_and_query().map(|p| p.as_str()).unwrap_or_default();
    let rest = raw.strip_prefix("/streaming-service/proxy/")?;
    let (options, target_path) = rest.split_once('/').unwrap_or((rest, ""));
    let mut origin = None;
    let mut relay = form_urlencoded::Serializer::new(String::new());
    for (key, value) in form_urlencoded::parse(options.as_bytes()) {
        match key.as_ref() {
            "d" => origin = Some(value.into_owned()),
            "h" => {
                relay.append_pair("h", &value);
            }
            _ => {}
        }
    }
    let origin = origin.filter(|o| o.starts_with("https://") || o.starts_with("http://"))?;
    relay.append_pair("u", &format!("{}/{}", origin.trim_end_matches('/'), target_path));
    relay.append_pair("full", "1");
    Some(relay.finish())
}

async fn no_conversion() -> impl IntoResponse {
    // Format conversion arrives with the built-in mpv player; until then the UI falls back to direct play.
    (StatusCode::NOT_IMPLEMENTED, "Format conversion is not available in this version.")
}

fn parse_range(headers: &HeaderMap, len: u64) -> Option<(u64, u64)> {
    let value = headers.get(header::RANGE)?.to_str().ok()?.strip_prefix("bytes=")?;
    let (start, end) = value.split_once('-')?;
    let (start, end) = if start.is_empty() {
        let suffix: u64 = end.parse().ok()?;
        (len.saturating_sub(suffix), len.checked_sub(1)?)
    } else {
        let start: u64 = start.parse().ok()?;
        let end = if end.is_empty() { len.checked_sub(1)? } else { end.parse::<u64>().ok()?.min(len.checked_sub(1)?) };
        (start, end)
    };
    (start <= end && start < len).then_some((start, end))
}

async fn torrent_stream(State(state): State<AppState>, method: Method, uri: Uri, headers: HeaderMap) -> Response<Body> {
    let mut segments = uri.path().trim_start_matches("/streaming-service/").splitn(2, '/');
    let (Some(hash), Some(file)) = (segments.next(), segments.next()) else { return StatusCode::NOT_FOUND.into_response() };
    let file_idx: i64 = file.parse().unwrap_or(-1);
    let trackers: Vec<String> = form_urlencoded::parse(uri.query().unwrap_or_default().as_bytes())
        .filter(|(k, _)| k == "tr")
        .map(|(_, v)| v.into_owned())
        .collect();

    let selected = match state.torrents.select(hash, file_idx, &trackers).await {
        Ok(selected) => selected,
        Err(error) => {
            tracing::warn!(%error, "torrent unavailable");
            return (StatusCode::BAD_GATEWAY, format!("This torrent could not be opened: {error}")).into_response();
        }
    };
    let mut stream = match selected.handle.clone().stream(selected.file_id).await {
        Ok(stream) => stream,
        Err(error) => return (StatusCode::BAD_GATEWAY, format!("This torrent could not be streamed: {error}")).into_response(),
    };
    let len = stream.len();
    let range = parse_range(&headers, len);
    let (start, end) = range.unwrap_or((0, len.saturating_sub(1)));

    let mut response = Response::builder()
        .header(header::CONTENT_TYPE, content_type(&selected.file_name))
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-store");
    if headers.contains_key(header::RANGE) && range.is_none() {
        return response
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{len}"))
            .body(Body::empty())
            .unwrap();
    }
    response = response.header(header::CONTENT_LENGTH, if len == 0 { 0 } else { end - start + 1 });
    response = if range.is_some() {
        response.status(StatusCode::PARTIAL_CONTENT).header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{len}"))
    } else {
        response.status(StatusCode::OK)
    };
    if method == Method::HEAD || len == 0 {
        return response.body(Body::empty()).unwrap();
    }
    if let Err(error) = stream.seek(SeekFrom::Start(start)).await {
        return (StatusCode::BAD_GATEWAY, format!("Seek failed: {error}")).into_response();
    }
    let body = ReaderStream::with_capacity(stream.take(end - start + 1), 256 * 1024);
    response.body(Body::from_stream(body)).unwrap()
}
