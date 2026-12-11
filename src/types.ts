export type ItemType = "text" | "file";

/** Mirrors `SharedItem` in `src-tauri/src/state.rs`. */
export interface SharedItem {
  id: string;
  item_type: ItemType;
  sender_name: string;
  sender_ip: string;
  sender_port: number;
  timestamp: string;
  text_content: string | null;
  file_id: string | null;
  file_name: string | null;
  file_size: number | null;
}

/** Mirrors `PeerInfo` in `src-tauri/src/state.rs`. */
export interface PeerInfo {
  id: string;
  name: string;
  ip: string;
  port: number;
}

/** Mirrors `ConnectionInfo` in `src-tauri/src/state.rs`. */
export interface ConnectionInfo {
  room_hash: string;
  device_id: string;
  device_name: string;
  local_ip: string;
  port: number;
}

/** Payload of the `download-progress` event. */
export interface DownloadProgress {
  id: string;
  progress: number;
}
