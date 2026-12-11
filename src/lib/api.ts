import { invoke } from "@tauri-apps/api/core";

import type { ConnectionInfo, PeerInfo, SharedItem } from "../types";

export function connectRoom(roomKey: string, deviceName: string) {
  return invoke<ConnectionInfo>("connect_room", { roomKey, deviceName });
}

export function disconnectRoom() {
  return invoke<void>("disconnect_room");
}

export function sendText(content: string) {
  return invoke<SharedItem>("send_text", { content });
}

export function shareFiles(filePaths: string[]) {
  return invoke<SharedItem[]>("share_files", { filePaths });
}

export function downloadFile(item: SharedItem, savePath: string) {
  return invoke<void>("download_file", { item, savePath });
}

export function addPeerManual(address: string) {
  return invoke<PeerInfo>("add_peer_manual", { address });
}

export function toggleAlwaysOnTop(enable: boolean) {
  return invoke<void>("toggle_always_on_top", { enable });
}
