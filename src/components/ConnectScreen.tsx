import { useState } from "react";
import { ArrowRight, Loader2, Radio, ShieldCheck } from "lucide-react";

import { connectRoom } from "../lib/api";
import { suggestDeviceName } from "../lib/format";
import type { ConnectionInfo } from "../types";

const ROOM_KEY_STORAGE = "landrop.roomKey";
const DEVICE_NAME_STORAGE = "landrop.deviceName";

interface ConnectScreenProps {
  onConnected: (connection: ConnectionInfo) => void;
  onError?: (message: string) => void;
}

export function ConnectScreen({ onConnected, onError }: ConnectScreenProps) {
  const [roomKey, setRoomKey] = useState(() => localStorage.getItem(ROOM_KEY_STORAGE) ?? "");
  const [deviceName, setDeviceName] = useState(
    () => localStorage.getItem(DEVICE_NAME_STORAGE) ?? suggestDeviceName(),
  );
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (connecting) return;

    const trimmedKey = roomKey.trim();
    const trimmedName = deviceName.trim();

    if (!trimmedKey) {
      setError("Hãy nhập mã phòng trước đã.");
      return;
    }

    setConnecting(true);
    setError(null);

    try {
      const connection = await connectRoom(trimmedKey, trimmedName);
      localStorage.setItem(ROOM_KEY_STORAGE, trimmedKey);
      localStorage.setItem(DEVICE_NAME_STORAGE, trimmedName || connection.device_name);
      onConnected(connection);
    } catch (err) {
      const message = String(err);
      setError(message);
      onError?.(message);
    } finally {
      setConnecting(false);
    }
  }

  return (
    <div className="flex h-full flex-col justify-center px-5 pb-6 pt-4">
      <div className="mb-6 flex flex-col items-center text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/25">
          <Radio className="h-7 w-7" strokeWidth={2.2} />
        </div>
        <h1 className="mt-3 text-[19px] font-semibold tracking-tight text-neutral-900">LAN-Drop</h1>
        <p className="mt-1 text-[12.5px] leading-relaxed text-neutral-500">
          Chia sẻ chữ và file tức thì
          <br />
          trong mạng nội bộ — không qua Internet.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <label className="block">
          <span className="mb-1.5 block text-[11.5px] font-medium uppercase tracking-wide text-neutral-500">
            Mã phòng
          </span>
          <input
            value={roomKey}
            onChange={(event) => setRoomKey(event.target.value)}
            placeholder="VD: my-work-99"
            autoFocus
            spellCheck={false}
            autoComplete="off"
            className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-[13.5px] text-neutral-900 shadow-sm outline-none transition placeholder:text-neutral-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[11.5px] font-medium uppercase tracking-wide text-neutral-500">
            Tên thiết bị
          </span>
          <input
            value={deviceName}
            onChange={(event) => setDeviceName(event.target.value)}
            placeholder="VD: MacBook-Pro"
            spellCheck={false}
            className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-[13.5px] text-neutral-900 shadow-sm outline-none transition placeholder:text-neutral-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15"
          />
        </label>

        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-[12px] leading-snug text-red-600">{error}</p>
        )}

        <button
          type="submit"
          disabled={connecting}
          className="group flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-[13.5px] font-semibold text-white shadow-sm shadow-indigo-600/25 transition hover:bg-indigo-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
        >
          {connecting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang kết nối…
            </>
          ) : (
            <>
              Kết nối ngay
              <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
            </>
          )}
        </button>
      </form>

      <p className="mt-4 flex items-start gap-1.5 text-[11px] leading-relaxed text-neutral-400">
        <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0" />
        Máy nào nhập cùng mã phòng sẽ thấy nhau. Mã được băm SHA-256, không gửi đi đâu cả.
      </p>
    </div>
  );
}
