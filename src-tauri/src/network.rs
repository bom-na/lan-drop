//! mDNS discovery: advertise this device and track peers of the same room.

use std::collections::HashMap;
use std::net::IpAddr;
use std::time::Duration;

use mdns_sd::{IfKind, ServiceDaemon, ServiceEvent, ServiceInfo};
use tauri::{AppHandle, Emitter};

use crate::state::{AppState, MdnsSession, PeerInfo, SERVICE_TYPE};

/// Register `_landrop._tcp.local.` for the current room and start browsing.
pub async fn start(app: AppHandle, state: AppState) -> Result<(), String> {
    let (device_id, device_name, room_hash, local_ip, port) = {
        let guard = state.read().await;
        let room = guard
            .room
            .as_ref()
            .ok_or_else(|| "Phòng chưa được khởi tạo".to_string())?;
        (
            guard.device_id.clone(),
            room.device_name.clone(),
            room.room_hash.clone(),
            room.local_ip.clone(),
            room.port,
        )
    };

    let host_ip: IpAddr = local_ip
        .parse()
        .map_err(|_| format!("IP nội bộ không hợp lệ: {local_ip}"))?;

    let daemon = ServiceDaemon::new().map_err(|_| {
        "Không khởi động được tìm kiếm mạng LAN (mDNS). Có thể cổng UDP 5353 đang bị tường lửa chặn."
            .to_string()
    })?;

    // Pin mDNS to the primary LAN interface so virtual adapters (VMware/VPN)
    // do not hijack multicast discovery.
    let _ = daemon.disable_interface(IfKind::All);
    let _ = daemon.enable_interface(IfKind::Addr(host_ip));

    let short_id: String = device_id.chars().take(8).collect();
    let host_name = format!("lan-drop-{short_id}.local.");

    let mut properties: HashMap<String, String> = HashMap::new();
    properties.insert("id".to_string(), device_id.clone());
    properties.insert("name".to_string(), device_name);
    properties.insert("room".to_string(), room_hash.clone());
    properties.insert("port".to_string(), port.to_string());

    let service = ServiceInfo::new(
        SERVICE_TYPE,
        &device_id,
        &host_name,
        host_ip,
        port,
        properties,
    )
    .map_err(|err| format!("Thông tin dịch vụ mDNS không hợp lệ: {err}"))?;
    let fullname = service.get_fullname().to_string();

    daemon
        .register(service)
        .map_err(|err| format!("Không đăng ký được dịch vụ mDNS: {err}"))?;

    state.write().await.mdns = Some(MdnsSession {
        daemon: daemon.clone(),
        fullname,
    });

    let receiver = daemon
        .browse(SERVICE_TYPE)
        .map_err(|err| format!("Không lắng nghe được mDNS: {err}"))?;

    // `mdns-sd` delivers events on a blocking channel; ferry them to an async
    // task so we never block the Tokio runtime.
    let (events_tx, mut events_rx) = tokio::sync::mpsc::unbounded_channel::<ServiceEvent>();
    std::thread::spawn(move || {
        while let Ok(event) = receiver.recv() {
            if events_tx.send(event).is_err() {
                break;
            }
        }
    });

    let task_state = state.clone();
    tauri::async_runtime::spawn(async move {
        // fullname -> device_id, needed to handle removal events.
        let mut fullnames: HashMap<String, String> = HashMap::new();

        while let Some(event) = events_rx.recv().await {
            match event {
                ServiceEvent::ServiceResolved(resolved) => {
                    let props = resolved.get_properties();
                    let read = |key: &str| {
                        props
                            .get(key)
                            .map(|property| property.val_str().to_string())
                            .unwrap_or_default()
                    };

                    let peer_id = read("id");
                    if peer_id.is_empty() || peer_id == device_id {
                        continue;
                    }
                    if read("room") != room_hash {
                        continue;
                    }

                    let peer_name = {
                        let name = read("name");
                        if name.is_empty() {
                            peer_id.clone()
                        } else {
                            name
                        }
                    };

                    let peer_ip = resolved
                        .get_addresses_v4()
                        .into_iter()
                        .next()
                        .map(|ip| ip.to_string())
                        .or_else(|| {
                            resolved
                                .get_addresses()
                                .iter()
                                .next()
                                .map(|ip| ip.to_string())
                        });
                    let Some(peer_ip) = peer_ip else { continue };

                    let peer_port = read("port")
                        .parse::<u16>()
                        .unwrap_or_else(|_| resolved.get_port());

                    fullnames.insert(resolved.get_fullname().to_string(), peer_id.clone());

                    let peers = {
                        let mut guard = task_state.write().await;
                        guard.peers.insert(
                            peer_id.clone(),
                            PeerInfo {
                                id: peer_id,
                                name: peer_name,
                                ip: peer_ip,
                                port: peer_port,
                            },
                        );
                        guard.peers_snapshot()
                    };
                    let _ = app.emit("peers-updated", peers);
                }
                ServiceEvent::ServiceRemoved(_service_type, fullname) => {
                    let Some(peer_id) = fullnames.remove(&fullname) else {
                        continue;
                    };
                    let peers = {
                        let mut guard = task_state.write().await;
                        guard.peers.remove(&peer_id);
                        guard.peers_snapshot()
                    };
                    let _ = app.emit("peers-updated", peers);
                }
                _ => {}
            }
        }
    });

    Ok(())
}

/// Leave the mDNS group: unregister our service (sending goodbye packets) and
/// shut down the daemon cleanly so peers mark this device offline immediately.
pub async fn stop(state: &AppState) {
    let session = state.write().await.mdns.take();
    if let Some(session) = session {
        let _ = tokio::task::spawn_blocking(move || {
            if let Ok(receiver) = session.daemon.unregister(&session.fullname) {
                let _ = receiver.recv_timeout(Duration::from_millis(500));
            }
            if let Ok(receiver) = session.daemon.shutdown() {
                let _ = receiver.recv_timeout(Duration::from_millis(500));
            }
        })
        .await;
    }
}
