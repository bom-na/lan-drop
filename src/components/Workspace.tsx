import { useEffect, useRef, useState } from "react";
import { Inbox, LogOut, Pin, PinOff, Trash2 } from "lucide-react";

import { initialOf } from "../lib/format";
import type { ConnectionInfo, PeerInfo, SharedItem } from "../types";
import { Composer } from "./Composer";
import { ItemCard } from "./ItemCard";

interface WorkspaceProps {
  connection: ConnectionInfo;
  peers: PeerInfo[];
  items: SharedItem[];
  ownIds: Set<string>;
  progress: Record<string, number>;
  pinned: boolean;
  onTogglePin: () => void;
  onClear: () => void;
  onLeave: () => void;
  onSend: (text: string) => Promise<void>;
  onPickFiles: () => Promise<void>;
  onSave: (item: SharedItem) => void;
}

function PeerBadge({ peers, selfName }: { peers: PeerInfo[]; selfName: string }) {
  const [open, setOpen] = useState(false);
  const online = peers.length + 1;

  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={`${online} máy đang online`}
        className="flex items-center gap-1.5 rounded-full px-2 py-1 text-[11.5px] font-medium text-neutral-600 transition hover:bg-neutral-100"
      >
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        </span>
        {online} máy
      </button>

      {open && (
        <div className="absolute left-0 top-9 z-30 w-52 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-lg shadow-neutral-900/5">
          <p className="border-b border-neutral-100 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
            Trong phòng
          </p>
          <ul className="max-h-48 overflow-y-auto py-1">
            <li className="flex items-center gap-2 px-3 py-1.5">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-100 text-[9.5px] font-semibold text-indigo-700">
                {initialOf(selfName)}
              </span>
              <span className="truncate text-[12px] text-neutral-700">{selfName}</span>
              <span className="ml-auto text-[10px] text-neutral-400">bạn</span>
            </li>
            {peers.map((peer) => (
              <li key={peer.id} className="flex items-center gap-2 px-3 py-1.5">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-neutral-100 text-[9.5px] font-semibold text-neutral-600">
                  {initialOf(peer.name)}
                </span>
                <span className="truncate text-[12px] text-neutral-700">{peer.name}</span>
                <span className="ml-auto font-mono text-[9.5px] text-neutral-400">{peer.ip}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function Workspace({
  connection,
  peers,
  items,
  ownIds,
  progress,
  pinned,
  onTogglePin,
  onClear,
  onLeave,
  onSend,
  onPickFiles,
  onSave,
}: WorkspaceProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [items.length]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-1 border-b border-neutral-200/80 bg-white/80 px-2 backdrop-blur">
        <PeerBadge peers={peers} selfName={connection.device_name} />

        <span className="ml-1 truncate font-mono text-[10px] text-neutral-400" title={connection.room_hash}>
          #{connection.room_hash.slice(0, 6)}
        </span>

        <div className="ml-auto flex items-center">
          <button
            type="button"
            onClick={onTogglePin}
            title={pinned ? "Bỏ ghim cửa sổ" : "Ghim cửa sổ luôn nổi"}
            aria-pressed={pinned}
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
              pinned
                ? "bg-indigo-50 text-indigo-600"
                : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-700"
            }`}
          >
            {pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onClear}
            title="Xóa tất cả thẻ"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-700"
          >
            <Trash2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onLeave}
            title="Rời phòng"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 transition hover:bg-red-50 hover:text-red-600"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain px-3 py-3">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-400">
              <Inbox className="h-5 w-5" />
            </div>
            <p className="mt-3 text-[12.5px] font-medium text-neutral-600">Chưa có gì ở đây</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-neutral-400">
              Gõ tin nhắn bên dưới, hoặc kéo file từ máy tính thả vào cửa sổ để gửi ngay.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                isOwn={ownIds.has(item.id)}
                progress={progress[item.id]}
                onSave={onSave}
              />
            ))}
          </div>
        )}
      </main>

      <Composer onSend={onSend} onPickFiles={onPickFiles} />
    </div>
  );
}
