import { useEffect, useRef, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Check, Copy, Inbox, Loader2, LogOut, Pin, PinOff, Plus, Trash2 } from "lucide-react";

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
  onAddPeer: (address: string) => Promise<void>;
}

async function copyAddress(value: string) {
  try {
    await writeText(value);
  } catch {
    await navigator.clipboard.writeText(value);
  }
}

function PeerBadge({
  connection,
  peers,
  onAddPeer,
}: {
  connection: ConnectionInfo;
  peers: PeerInfo[];
  onAddPeer: (address: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [adding, setAdding] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const online = peers.length + 1;
  const selfAddress = `${connection.local_ip}:${connection.port}`;

  useEffect(() => {
    if (!open) return;
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  async function handleCopySelf() {
    try {
      await copyAddress(selfAddress);
      setCopiedAddr(true);
      window.setTimeout(() => setCopiedAddr(false), 1500);
    } catch {
      /* ignore */
    }
  }

  async function handleManualSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = address.trim();
    if (!trimmed || adding) return;

    setAdding(true);
    try {
      await onAddPeer(trimmed);
      setAddress("");
    } catch {
      /* toast shown by App */
    } finally {
      setAdding(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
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
        <div className="absolute left-0 top-9 z-30 w-64 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-lg shadow-neutral-900/10">
          <p className="border-b border-neutral-100 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
            Trong phòng
          </p>
          <ul className="max-h-44 overflow-y-auto py-1">
            <li className="flex items-center gap-2 px-3 py-1.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[9.5px] font-semibold text-indigo-700">
                {initialOf(connection.device_name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-medium text-neutral-700">
                  {connection.device_name}{" "}
                  <span className="font-normal text-neutral-400">(bạn)</span>
                </p>
                <p className="font-mono text-[10px] text-neutral-400">{selfAddress}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySelf()}
                title="Sao chép IP:Port của máy này"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-700"
              >
                {copiedAddr ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </li>
            {peers.map((peer) => (
              <li key={peer.id} className="flex items-center gap-2 px-3 py-1.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[9.5px] font-semibold text-neutral-600">
                  {initialOf(peer.name)}
                </span>
                <span className="truncate text-[12px] text-neutral-700">{peer.name}</span>
                <span className="ml-auto font-mono text-[9.5px] text-neutral-400">{peer.ip}</span>
              </li>
            ))}
          </ul>

          <form
            onSubmit={handleManualSubmit}
            className="border-t border-neutral-100 bg-neutral-50/70 p-2.5"
          >
            <p className="mb-1.5 text-[10px] font-medium text-neutral-500">
              Không tự thấy máy kia? Kết nối bằng IP:Port:
            </p>
            <div className="flex items-center gap-1.5">
              <input
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                placeholder="192.168.1.110:54321"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-lg border border-neutral-200 bg-white px-2 py-1 font-mono text-[11px] text-neutral-800 outline-none placeholder:text-neutral-400 focus:border-indigo-400"
              />
              <button
                type="submit"
                disabled={!address.trim() || adding}
                className="flex h-7 shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2 text-[11px] font-medium text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {adding ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Plus className="h-3 w-3" />
                )}
                Thêm
              </button>
            </div>
          </form>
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
  onAddPeer,
}: WorkspaceProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [items.length]);

  const selfAddress = `${connection.local_ip}:${connection.port}`;

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-1 border-b border-neutral-200/80 bg-white/80 px-2 backdrop-blur">
        <PeerBadge connection={connection} peers={peers} onAddPeer={onAddPeer} />

        <span
          className="ml-1 truncate font-mono text-[10px] text-neutral-400"
          title={connection.room_hash}
        >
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
            {peers.length === 0 && (
              <p className="mt-3 rounded-lg border border-neutral-200/80 bg-white px-2.5 py-1.5 font-mono text-[10.5px] text-neutral-500">
                Địa chỉ máy này: {selfAddress}
              </p>
            )}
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
