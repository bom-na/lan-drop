//! Shared application state: room identity, peers and files currently shared.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use mdns_sd::ServiceDaemon;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::sync::{RwLock, oneshot};

/// DNS-SD service type every LAN-Drop instance registers.
pub const SERVICE_TYPE: &str = "_landrop._tcp.local.";

/// What kind of card an item represents.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ItemType {
    Text,
    File,
}

/// Payload exchanged between machines and rendered by the React UI.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SharedItem {
    pub id: String,
    pub item_type: ItemType,
    pub sender_name: String,
    pub sender_ip: String,
    pub sender_port: u16,
    pub timestamp: String,
    #[serde(default)]
    pub text_content: Option<String>,
    #[serde(default)]
    pub file_id: Option<String>,
    #[serde(default)]
    pub file_name: Option<String>,
    #[serde(default)]
    pub file_size: Option<u64>,
}

/// A machine discovered in the same room.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PeerInfo {
    pub id: String,
    pub name: String,
    pub ip: String,
    pub port: u16,
}

/// Returned by `connect_room` and kept as the current room description.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectionInfo {
    pub room_hash: String,
    pub device_id: String,
    pub device_name: String,
    pub local_ip: String,
    pub port: u16,
}

/// mDNS session that must stay alive for as long as the room is joined.
pub struct MdnsSession {
    pub daemon: ServiceDaemon,
    pub fullname: String,
}

/// Payload of the `download-progress` event.
#[derive(Debug, Clone, Serialize)]
pub struct ProgressPayload {
    pub id: String,
    pub progress: u8,
}

/// Everything the app needs to know while it is running.
pub struct AppInner {
    /// UUID v4 generated once per process launch.
    pub device_id: String,
    /// `None` when the user has not joined a room yet.
    pub room: Option<ConnectionInfo>,
    pub peers: HashMap<String, PeerInfo>,
    /// `file_id` -> original path on this machine (never the file contents).
    pub shared_files: HashMap<String, PathBuf>,
    /// Sender used to gracefully stop the Axum server on disconnect.
    pub server_shutdown: Option<oneshot::Sender<()>>,
    /// Registered mDNS service, kept alive while in a room.
    pub mdns: Option<MdnsSession>,
}

impl AppInner {
    pub fn new() -> Self {
        Self {
            device_id: uuid::Uuid::new_v4().to_string(),
            room: None,
            peers: HashMap::new(),
            shared_files: HashMap::new(),
            server_shutdown: None,
            mdns: None,
        }
    }

    pub fn room_hash(&self) -> Option<String> {
        self.room.as_ref().map(|room| room.room_hash.clone())
    }

    /// Identity stamped on every outgoing item.
    /// Returns `(device_name, local_ip, port, room_hash)`.
    pub fn sender_identity(&self) -> Result<(String, String, u16, String), String> {
        let room = self
            .room
            .as_ref()
            .ok_or_else(|| "Chưa kết nối phòng nào".to_string())?;
        Ok((
            room.device_name.clone(),
            room.local_ip.clone(),
            room.port,
            room.room_hash.clone(),
        ))
    }

    pub fn peers_snapshot(&self) -> Vec<PeerInfo> {
        let mut peers: Vec<PeerInfo> = self.peers.values().cloned().collect();
        peers.sort_by(|a, b| a.name.cmp(&b.name));
        peers
    }
}

/// `Arc<RwLock<..>>` so Axum handlers, the mDNS task and Tauri commands can
/// all touch the same data safely.
pub type AppState = Arc<RwLock<AppInner>>;

/// SHA-256 of the room key, first 12 hex chars.
pub fn hash_room(room_key: &str) -> String {
    let digest = Sha256::digest(room_key.trim().as_bytes());
    hex::encode(digest)[..12].to_string()
}
