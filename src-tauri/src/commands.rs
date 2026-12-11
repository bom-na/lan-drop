//! The six Tauri commands exposed to the React frontend.

use std::path::PathBuf;
use std::time::Duration;

use futures_util::StreamExt;
use futures_util::future::join_all;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::AsyncWriteExt;

use crate::state::{
    AppState, ConnectionInfo, ItemType, PeerInfo, ProgressPayload, SharedItem, hash_room,
};
use crate::{network, server};

/// Rename a room and device to a friendly default when the UI leaves it blank.
fn default_device_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()
        .filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| "LAN-Drop".to_string())
}

fn now_hm() -> String {
    chrono::Local::now().format("%H:%M").to_string()
}

/// Stops mDNS + HTTP server and forgets the room, peers and shared files.
pub async fn teardown(app: &AppHandle, state: &AppState) {
    network::stop(state).await;

    let shutdown = state.write().await.server_shutdown.take();
    if let Some(shutdown) = shutdown {
        let _ = shutdown.send(());
    }

    {
        let mut guard = state.write().await;
        guard.room = None;
        guard.peers.clear();
        guard.shared_files.clear();
    }

    let _ = app.emit("peers-updated", Vec::<PeerInfo>::new());
}

fn short_net_error(err: &reqwest::Error) -> String {
    let mut source: &dyn std::error::Error = err;
    while let Some(next) = source.source() {
        source = next;
    }
    source.to_string()
}

/// Sends items to every peer of the room, in parallel.
/// Errors only when there were peers and none of them accepted the payload.
async fn broadcast(state: &AppState, items: &[SharedItem]) -> Result<(), String> {
    let (room_hash, peers) = {
        let guard = state.read().await;
        let room_hash = guard
            .room_hash()
            .ok_or_else(|| "Chưa kết nối phòng nào".to_string())?;
        (room_hash, guard.peers.values().cloned().collect::<Vec<_>>())
    };

    if peers.is_empty() {
        return Ok(());
    }

    let total = peers.len();
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|err| format!("Không tạo được HTTP client: {err}"))?;

    let requests = peers.into_iter().map(|peer| {
        let client = client.clone();
        let room_hash = room_hash.clone();
        let items = items.to_vec();
        async move {
            for item in items {
                let url = format!("http://{}:{}/api/message", peer.ip, peer.port);
                client
                    .post(&url)
                    .header("x-room-hash", &room_hash)
                    .json(&item)
                    .send()
                    .await
                    .and_then(|response| response.error_for_status())
                    .map_err(|err| format!("{} ({}): {}", peer.name, peer.ip, short_net_error(&err)))?;
            }
            Ok::<(), String>(())
        }
    });

    let results = join_all(requests).await;
    let failures: Vec<String> = results.into_iter().filter_map(Result::err).collect();

    if failures.len() == total {
        return Err(format!(
            "Không gửi được tới máy trong phòng ({}).",
            failures.join("; ")
        ));
    }

    if !failures.is_empty() {
        eprintln!("[lan-drop] một số thiết bị không nhận được: {failures:?}");
    }

    Ok(())
}

/// Join a room: hash the key, start the HTTP server, advertise over mDNS.
#[tauri::command]
pub async fn connect_room(
    app: AppHandle,
    state: State<'_, AppState>,
    room_key: String,
    device_name: String,
) -> Result<ConnectionInfo, String> {
    let room_key = room_key.trim().to_string();
    if room_key.is_empty() {
        return Err("Mã phòng không được để trống".to_string());
    }

    let device_name = {
        let name = device_name.trim();
        if name.is_empty() {
            default_device_name()
        } else {
            name.to_string()
        }
    };

    teardown(&app, state.inner()).await;

    let local_ip = local_ip_address::local_ip()
        .map_err(|_| {
            "Không tìm thấy kết nối mạng LAN/Wi-Fi. Vui lòng kiểm tra lại kết nối mạng.".to_string()
        })?
        .to_string();

    let room_hash = hash_room(&room_key);
    let port = server::start(app.clone(), state.inner().clone()).await?;

    let device_id = state.read().await.device_id.clone();
    let room = ConnectionInfo {
        room_hash,
        device_id,
        device_name,
        local_ip,
        port,
    };

    {
        let mut guard = state.write().await;
        guard.room = Some(room.clone());
        guard.peers.clear();
        guard.shared_files.clear();
    }

    if let Err(err) = network::start(app.clone(), state.inner().clone()).await {
        teardown(&app, state.inner()).await;
        return Err(err);
    }

    Ok(room)
}

/// Leave the room and stop all network activity.
#[tauri::command]
pub async fn disconnect_room(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    teardown(&app, state.inner()).await;
    Ok(())
}

/// Send a text card to every peer of the room.
#[tauri::command]
pub async fn send_text(state: State<'_, AppState>, content: String) -> Result<SharedItem, String> {
    if content.trim().is_empty() {
        return Err("Nội dung không được để trống".to_string());
    }

    let (sender_name, sender_ip, sender_port, _room_hash) = {
        let guard = state.read().await;
        guard.sender_identity()?
    };

    let item = SharedItem {
        id: uuid::Uuid::new_v4().to_string(),
        item_type: ItemType::Text,
        sender_name,
        sender_ip,
        sender_port,
        timestamp: now_hm(),
        text_content: Some(content),
        file_id: None,
        file_name: None,
        file_size: None,
    };

    broadcast(state.inner(), std::slice::from_ref(&item)).await?;
    Ok(item)
}

/// Share local files: only the path is remembered, never the bytes in RAM.
#[tauri::command]
pub async fn share_files(
    state: State<'_, AppState>,
    file_paths: Vec<String>,
) -> Result<Vec<SharedItem>, String> {
    if file_paths.is_empty() {
        return Err("Chưa chọn file nào".to_string());
    }

    let (sender_name, sender_ip, sender_port, _room_hash) = {
        let guard = state.read().await;
        guard.sender_identity()?
    };

    let mut items = Vec::with_capacity(file_paths.len());
    let mut registered: Vec<(String, PathBuf)> = Vec::new();

    for raw_path in file_paths {
        let path = tokio::fs::canonicalize(&raw_path)
            .await
            .map_err(|err| format!("Không tìm thấy file {raw_path}: {err}"))?;
        let metadata = tokio::fs::metadata(&path)
            .await
            .map_err(|err| format!("Không đọc được file {raw_path}: {err}"))?;

        if !metadata.is_file() {
            return Err(format!("Không phải là file: {raw_path}"));
        }

        let file_id = uuid::Uuid::new_v4().to_string();
        let file_name = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("download")
            .to_string();

        items.push(SharedItem {
            id: uuid::Uuid::new_v4().to_string(),
            item_type: ItemType::File,
            sender_name: sender_name.clone(),
            sender_ip: sender_ip.clone(),
            sender_port,
            timestamp: now_hm(),
            text_content: None,
            file_id: Some(file_id.clone()),
            file_name: Some(file_name),
            file_size: Some(metadata.len()),
        });
        registered.push((file_id, path));
    }

    {
        let mut guard = state.write().await;
        for (file_id, path) in registered {
            guard.shared_files.insert(file_id, path);
        }
    }

    broadcast(state.inner(), &items).await?;
    Ok(items)
}

/// Download a file shared by a peer, streaming it to disk.
#[tauri::command]
pub async fn download_file(
    app: AppHandle,
    state: State<'_, AppState>,
    item: SharedItem,
    save_path: String,
) -> Result<(), String> {
    let room_hash = {
        let guard = state.read().await;
        guard
            .room_hash()
            .ok_or_else(|| "Chưa kết nối phòng nào".to_string())?
    };

    let file_id = item
        .file_id
        .clone()
        .filter(|id| !id.is_empty())
        .unwrap_or_else(|| item.id.clone());

    // `room_hash` is 12 hex chars, so it needs no URL escaping.
    let url = format!(
        "http://{}:{}/api/file/{}?room={}",
        item.sender_ip, item.sender_port, file_id, room_hash
    );

    let client = reqwest::Client::builder()
        .no_proxy()
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|err| format!("Không tạo được kết nối tải file: {err}"))?;

    let response = client.get(&url).send().await.map_err(|err| {
        if err.is_connect() || err.is_timeout() {
            format!(
                "Không thể tải file: máy \"{}\" đã offline hoặc cổng mạng đang bị chặn.",
                item.sender_name
            )
        } else {
            format!(
                "Không kết nối được tới máy \"{}\". Vui lòng thử lại.",
                item.sender_name
            )
        }
    })?;

    if !response.status().is_success() {
        let file_name = item.file_name.as_deref().unwrap_or("này");
        let message = match response.status().as_u16() {
            404 => format!(
                "File \"{file_name}\" không còn được chia sẻ hoặc đã bị di chuyển trên máy \"{}\".",
                item.sender_name
            ),
            401 | 503 => format!(
                "Máy \"{}\" đã rời phòng hoặc đổi sang mã phòng khác.",
                item.sender_name
            ),
            code => format!(
                "Máy \"{}\" từ chối tải file (mã lỗi {code}).",
                item.sender_name
            ),
        };
        return Err(message);
    }

    let total = item
        .file_size
        .filter(|size| *size > 0)
        .or_else(|| response.content_length());

    let target = PathBuf::from(&save_path);
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = tokio::fs::create_dir_all(parent).await;
        }
    }

    let mut file = tokio::fs::File::create(&target)
        .await
        .map_err(|err| format!("Không ghi được file đích {save_path}: {err}"))?;

    let mut stream = response.bytes_stream();
    let mut downloaded: u64 = 0;
    let mut last_percent: u8 = 0;

    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(chunk) => chunk,
            Err(_) => {
                let _ = tokio::fs::remove_file(&target).await;
                return Err(format!(
                    "Kết nối tới máy \"{}\" bị gián đoạn giữa chừng (máy kia có thể đã offline).",
                    item.sender_name
                ));
            }
        };

        if let Err(err) = file.write_all(chunk.as_ref()).await {
            let _ = tokio::fs::remove_file(&target).await;
            return Err(format!("Ghi file thất bại: {err}"));
        }

        downloaded += chunk.len() as u64;

        if let Some(total) = total {
            let percent = (downloaded.saturating_mul(100) / total).min(100) as u8;
            if percent != last_percent {
                last_percent = percent;
                let _ = app.emit(
                    "download-progress",
                    ProgressPayload {
                        id: item.id.clone(),
                        progress: percent,
                    },
                );
            }
        }
    }

    file.flush()
        .await
        .map_err(|err| format!("Ghi file thất bại: {err}"))?;

    let _ = app.emit(
        "download-progress",
        ProgressPayload {
            id: item.id.clone(),
            progress: 100,
        },
    );

    Ok(())
}

/// Manually connect to a peer by `IP:Port` when router multicast (mDNS) is blocked.
#[tauri::command]
pub async fn add_peer_manual(
    app: AppHandle,
    state: State<'_, AppState>,
    address: String,
) -> Result<PeerInfo, String> {
    let cleaned = address
        .trim()
        .trim_start_matches("http://")
        .trim_start_matches("https://")
        .trim_end_matches('/');

    let (host, port_str) = cleaned
        .rsplit_once(':')
        .ok_or_else(|| "Định dạng địa chỉ không hợp lệ. Hãy nhập dạng IP:Port (VD: 192.168.1.110:54321).".to_string())?;
    let host = host.trim();
    let port: u16 = port_str
        .trim()
        .parse()
        .map_err(|_| "Cổng (Port) không hợp lệ.".to_string())?;

    if host.is_empty() || port == 0 {
        return Err("Hãy nhập đầy đủ IP và Port của máy kia.".to_string());
    }

    let (room_hash, self_peer) = {
        let guard = state.read().await;
        let room = guard
            .room
            .as_ref()
            .ok_or_else(|| "Chưa kết nối phòng nào".to_string())?;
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

    let url = format!("http://{host}:{port}/api/handshake");
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|err| format!("Không tạo được kết nối: {err}"))?;

    let response = client
        .post(&url)
        .header("x-room-hash", &room_hash)
        .json(&self_peer)
        .send()
        .await
        .map_err(|err| {
            format!(
                "Không kết nối được tới {host}:{port} ({}).",
                short_net_error(&err)
            )
        })?;

    if !response.status().is_success() {
        let message = match response.status().as_u16() {
            401 => "Sai mã phòng! Máy đích đang nhập mã phòng khác.".to_string(),
            503 => "Máy đích chưa bấm Kết nối vào phòng.".to_string(),
            code => format!("Máy đích từ chối kết nối (mã lỗi {code})."),
        };
        return Err(message);
    }

    let mut remote: PeerInfo = response
        .json()
        .await
        .map_err(|_| "Phản hồi từ máy đích không hợp lệ.".to_string())?;

    if remote.id == self_peer.id {
        return Err("Đây là địa chỉ của chính máy bạn.".to_string());
    }

    // Use the exact host & port we successfully reached.
    remote.ip = host.to_string();
    remote.port = port;

    let peers = {
        let mut guard = state.write().await;
        guard.peers.insert(remote.id.clone(), remote.clone());
        guard.peers_snapshot()
    };
    let _ = app.emit("peers-updated", peers);

    Ok(remote)
}

/// Pin / unpin the main window above other windows.
#[tauri::command]
pub fn toggle_always_on_top(app: AppHandle, enable: bool) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "Không tìm thấy cửa sổ chính".to_string())?;
    window
        .set_always_on_top(enable)
        .map_err(|err| format!("Không đổi được chế độ ghim: {err}"))
}
