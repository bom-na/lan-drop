//! Axum HTTP server: receives item metadata and streams shared files.

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use tauri::{AppHandle, Emitter};
use tokio::net::TcpListener;
use tokio_util::io::ReaderStream;

use crate::state::{AppState, PeerInfo, SharedItem};

/// State handed to every Axum handler.
#[derive(Clone)]
struct ServerCtx {
    app: AppHandle,
    state: AppState,
}

/// Bind `0.0.0.0:0`, store the shutdown handle in `AppState` and serve in the
/// background. Returns the port the OS assigned.
pub async fn start(app: AppHandle, state: AppState) -> Result<u16, String> {
    let listener = TcpListener::bind(("0.0.0.0", 0)).await.map_err(|_| {
        "Không mở được cổng mạng nội bộ (có thể bị tường lửa hoặc phần mềm bảo mật chặn)."
            .to_string()
    })?;
    let port = listener
        .local_addr()
        .map_err(|err| format!("Không đọc được cổng server: {err}"))?
        .port();

    let (shutdown_tx, shutdown_rx) = tokio::sync::oneshot::channel::<()>();
    state.write().await.server_shutdown = Some(shutdown_tx);

    let router = Router::new()
        .route("/api/message", post(receive_message))
        .route("/api/handshake", post(handshake))
        .route("/api/file/{file_id}", get(serve_file))
        .with_state(ServerCtx {
            app,
            state: state.clone(),
        });

    tauri::async_runtime::spawn(async move {
        let served = axum::serve(listener, router)
            .with_graceful_shutdown(async move {
                let _ = shutdown_rx.await;
            })
            .await;
        if let Err(err) = served {
            eprintln!("[lan-drop] HTTP server dừng bất thường: {err}");
        }
    });

    Ok(port)
}

/// `POST /api/message` — room-hash check, then push the item to the frontend.
async fn receive_message(
    State(ctx): State<ServerCtx>,
    headers: HeaderMap,
    Json(item): Json<SharedItem>,
) -> Response {
    let room_hash = match ctx.state.read().await.room_hash() {
        Some(hash) => hash,
        None => return (StatusCode::SERVICE_UNAVAILABLE, "Chưa vào phòng").into_response(),
    };

    let provided = headers
        .get("x-room-hash")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();

    if provided != room_hash {
        return (StatusCode::UNAUTHORIZED, "Sai mã phòng").into_response();
    }

    if let Err(err) = ctx.app.emit("item-received", item) {
        return (StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response();
    }

    (StatusCode::OK, "ok").into_response()
}

/// `POST /api/handshake` — allows two devices to pair manually by `IP:Port`
/// when a router drops mDNS multicast between Ethernet and Wi-Fi.
async fn handshake(
    State(ctx): State<ServerCtx>,
    headers: HeaderMap,
    Json(remote_peer): Json<PeerInfo>,
) -> Response {
    let (room_hash, self_peer) = {
        let guard = ctx.state.read().await;
        let Some(room) = guard.room.as_ref() else {
            return (StatusCode::SERVICE_UNAVAILABLE, "Chưa vào phòng").into_response();
        };
        (
            room.room_hash.clone(),
            PeerInfo {
                id: guard.device_id.clone(),
                name: room.device_name.clone(),
                ip: room.local_ip.clone(),
                port: room.port,
            },
        )
    };

    let provided = headers
        .get("x-room-hash")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();

    if provided != room_hash {
        return (StatusCode::UNAUTHORIZED, "Sai mã phòng").into_response();
    }

    if !remote_peer.id.is_empty() && remote_peer.id != self_peer.id {
        let peers = {
            let mut guard = ctx.state.write().await;
            guard.peers.insert(remote_peer.id.clone(), remote_peer);
            guard.peers_snapshot()
        };
        let _ = ctx.app.emit("peers-updated", peers);
    }

    (StatusCode::OK, Json(self_peer)).into_response()
}

#[derive(Debug, Deserialize)]
struct FileQuery {
    room: Option<String>,
}

/// `GET /api/file/{file_id}?room=<room_hash>` — streams the file from disk, so
/// multi-GB files never sit in RAM.
async fn serve_file(
    State(ctx): State<ServerCtx>,
    Path(file_id): Path<String>,
    Query(query): Query<FileQuery>,
) -> Response {
    let (room_hash, path) = {
        let guard = ctx.state.read().await;
        (guard.room_hash(), guard.shared_files.get(&file_id).cloned())
    };

    let Some(room_hash) = room_hash else {
        return (StatusCode::SERVICE_UNAVAILABLE, "Chưa vào phòng").into_response();
    };

    if query.room.as_deref() != Some(room_hash.as_str()) {
        return (StatusCode::UNAUTHORIZED, "Sai mã phòng").into_response();
    }

    let Some(path) = path else {
        return (StatusCode::NOT_FOUND, "File không được chia sẻ").into_response();
    };

    let file = match tokio::fs::File::open(&path).await {
        Ok(file) => file,
        Err(_) => return (StatusCode::NOT_FOUND, "Không đọc được file").into_response(),
    };

    let size = file.metadata().await.map(|meta| meta.len()).unwrap_or(0);
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("download")
        .to_string();

    let body = Body::from_stream(ReaderStream::new(file));
    let mut response = Response::new(body);
    let headers = response.headers_mut();

    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    if size > 0 {
        if let Ok(value) = HeaderValue::from_str(&size.to_string()) {
            headers.insert(header::CONTENT_LENGTH, value);
        }
    }

    let ascii_name: String = file_name
        .chars()
        .map(|ch| {
            if ch.is_ascii() && !ch.is_ascii_control() && ch != '"' && ch != '\\' {
                ch
            } else {
                '_'
            }
        })
        .collect();
    let disposition = format!(
        "attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{}",
        percent_encode(&file_name)
    );
    if let Ok(value) = HeaderValue::from_str(&disposition) {
        headers.insert(header::CONTENT_DISPOSITION, value);
    }

    response
}

/// Minimal RFC 3986 percent-encoding for the `filename*` header value.
fn percent_encode(input: &str) -> String {
    let mut encoded = String::with_capacity(input.len());
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(byte as char);
            }
            _ => encoded.push_str(&format!("%{byte:02X}")),
        }
    }
    encoded
}
