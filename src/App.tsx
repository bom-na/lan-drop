import { useCallback, useEffect, useRef, useState } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open, save } from "@tauri-apps/plugin-dialog";
import { AlertCircle, X } from "lucide-react";

import { ConnectScreen } from "./components/ConnectScreen";
import { DropOverlay } from "./components/DropOverlay";
import { Workspace } from "./components/Workspace";
import {
  addPeerManual,
  disconnectRoom,
  downloadFile,
  sendText,
  shareFiles,
  toggleAlwaysOnTop,
} from "./lib/api";
import type { ConnectionInfo, DownloadProgress, PeerInfo, SharedItem } from "./types";

export default function App() {
  const [connection, setConnection] = useState<ConnectionInfo | null>(null);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [items, setItems] = useState<SharedItem[]>([]);
  const [ownIds, setOwnIds] = useState<Set<string>>(() => new Set());
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [pinned, setPinned] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | undefined>(undefined);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 5000);
  }, []);

  const addItem = useCallback((item: SharedItem) => {
    setItems((previous) =>
      previous.some((existing) => existing.id === item.id) ? previous : [...previous, item],
    );
  }, []);

  // Events pushed from Rust.
  useEffect(() => {
    let cancelled = false;
    const unlisteners: UnlistenFn[] = [];

    const track = (unlisten: UnlistenFn) => {
      if (cancelled) unlisten();
      else unlisteners.push(unlisten);
    };

    void (async () => {
      track(
        await listen<PeerInfo[]>("peers-updated", (event) => setPeers(event.payload ?? [])),
      );
      track(
        await listen<SharedItem>("item-received", (event) => addItem(event.payload)),
      );
      track(
        await listen<DownloadProgress>("download-progress", (event) => {
          setProgress((previous) => ({ ...previous, [event.payload.id]: event.payload.progress }));
        }),
      );
    })();

    return () => {
      cancelled = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, [addItem]);

  const handleConnected = useCallback((info: ConnectionInfo) => {
    setItems([]);
    setOwnIds(new Set());
    setProgress({});
    setPeers([]);
    setConnection(info);
  }, []);

  const handleSend = useCallback(
    async (text: string) => {
      try {
        const item = await sendText(text);
        setOwnIds((previous) => new Set(previous).add(item.id));
        addItem(item);
      } catch (error) {
        showNotice(String(error));
        throw error;
      }
    },
    [addItem, showNotice],
  );

  const sharePaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      try {
        const shared = await shareFiles(paths);
        setOwnIds((previous) => {
          const next = new Set(previous);
          shared.forEach((item) => next.add(item.id));
          return next;
        });
        setItems((previous) => [...previous, ...shared]);
      } catch (error) {
        showNotice(String(error));
      }
    },
    [showNotice],
  );

  const sharePathsRef = useRef(sharePaths);
  useEffect(() => {
    sharePathsRef.current = sharePaths;
  }, [sharePaths]);

  const handlePickFiles = useCallback(async () => {
    try {
      const picked = await open({ multiple: true, title: "Chọn file để chia sẻ" });
      if (!picked) return;
      const paths = Array.isArray(picked) ? picked : [picked];
      await sharePaths(paths);
    } catch (error) {
      showNotice(String(error));
    }
  }, [sharePaths, showNotice]);

  const handleSave = useCallback(
    async (item: SharedItem) => {
      try {
        const target = await save({
          title: "Lưu file",
          defaultPath: item.file_name ?? "download",
        });
        if (!target) return;

        setProgress((previous) => ({ ...previous, [item.id]: 0 }));
        await downloadFile(item, target);
      } catch (error) {
        setProgress((previous) => {
          const next = { ...previous };
          delete next[item.id];
          return next;
        });
        showNotice(String(error));
      }
    },
    [showNotice],
  );

  const handleAddPeer = useCallback(
    async (address: string) => {
      try {
        await addPeerManual(address);
      } catch (error) {
        showNotice(String(error));
        throw error;
      }
    },
    [showNotice],
  );

  const handleTogglePin = useCallback(async () => {
    const next = !pinned;
    try {
      await toggleAlwaysOnTop(next);
      setPinned(next);
    } catch (error) {
      showNotice(String(error));
    }
  }, [pinned, showNotice]);

  const handleLeave = useCallback(async () => {
    try {
      await disconnectRoom();
      await toggleAlwaysOnTop(false);
    } catch (error) {
      showNotice(String(error));
    }
    setPinned(false);
    setConnection(null);
    setPeers([]);
    setItems([]);
    setOwnIds(new Set());
    setProgress({});
  }, [showNotice]);

  const connectedRef = useRef(false);
  useEffect(() => {
    connectedRef.current = connection !== null;
    if (!connection) setDragging(false);
  }, [connection]);

  // Native drag & drop of files from Explorer / Finder.
  useEffect(() => {
    let cancelled = false;
    let unlisten: UnlistenFn | undefined;

    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (!connectedRef.current) return;
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setDragging(true);
        } else if (payload.type === "leave") {
          setDragging(false);
        } else if (payload.type === "drop") {
          setDragging(false);
          void sharePathsRef.current(payload.paths ?? []);
        }
      })
      .then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      })
      .catch((error) => showNotice(`Không bật được kéo-thả: ${String(error)}`));

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [showNotice]);

  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  return (
    <div className="relative h-full overflow-hidden bg-[#f6f6f7]">
      {connection ? (
        <Workspace
          connection={connection}
          peers={peers}
          items={items}
          ownIds={ownIds}
          progress={progress}
          pinned={pinned}
          onTogglePin={() => void handleTogglePin()}
          onClear={() => setItems([])}
          onLeave={() => void handleLeave()}
          onSend={handleSend}
          onPickFiles={handlePickFiles}
          onSave={(item) => void handleSave(item)}
          onAddPeer={handleAddPeer}
        />
      ) : (
        <ConnectScreen onConnected={handleConnected} onError={showNotice} />
      )}

      {connection && <DropOverlay visible={dragging} />}

      {notice && (
        <div
          role="alert"
          className="absolute bottom-24 left-1/2 z-40 flex w-[92%] max-w-[348px] -translate-x-1/2 items-start gap-2 rounded-xl bg-neutral-900/95 px-3 py-2.5 text-[12px] leading-snug text-white shadow-lg ring-1 ring-white/10"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
          <span className="flex-1 break-words">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Đóng thông báo"
            className="-mr-1 -mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-neutral-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
