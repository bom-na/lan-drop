import { useEffect, useRef, useState } from "react";
import { Loader2, Paperclip, SendHorizontal } from "lucide-react";

interface ComposerProps {
  onSend: (text: string) => Promise<void>;
  onPickFiles: () => Promise<void>;
  disabled?: boolean;
}

const MAX_HEIGHT = 96;

export function Composer({ onSend, onPickFiles, disabled = false }: ComposerProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [picking, setPicking] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Grow with the content, up to three-ish lines, then scroll.
  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);

  async function submit() {
    const value = text.trim();
    if (!value || sending || disabled) return;

    setSending(true);
    try {
      await onSend(value);
      setText("");
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  }

  async function pickFiles() {
    if (picking || disabled) return;
    setPicking(true);
    try {
      await onPickFiles();
    } finally {
      setPicking(false);
    }
  }

  return (
    <div className="border-t border-neutral-200/80 bg-white/85 px-3 py-2.5 backdrop-blur">
      <div className="rounded-2xl border border-neutral-200 bg-white p-1.5 shadow-sm transition focus-within:border-indigo-300 focus-within:ring-2 focus-within:ring-indigo-500/10">
        <textarea
          ref={textareaRef}
          value={text}
          rows={1}
          disabled={disabled || sending}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit();
            }
          }}
          placeholder={disabled ? "Đang kết nối…" : "Nhập tin nhắn… (Enter để gửi)"}
          className="block min-h-[38px] w-full resize-none bg-transparent px-2 py-1.5 text-[13px] leading-relaxed text-neutral-800 outline-none placeholder:text-neutral-400 disabled:opacity-60"
        />

        <div className="mt-0.5 flex items-center justify-between gap-2 px-0.5">
          <button
            type="button"
            onClick={() => void pickFiles()}
            disabled={picking || disabled}
            className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-[11.5px] font-medium text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-700 disabled:opacity-50"
          >
            {picking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Paperclip className="h-3.5 w-3.5" />
            )}
            Chọn file
          </button>

          <button
            type="button"
            onClick={() => void submit()}
            disabled={!text.trim() || sending || disabled}
            title="Gửi (Enter)"
            className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm transition hover:bg-indigo-500 active:scale-95 disabled:cursor-not-allowed disabled:bg-neutral-200 disabled:text-neutral-400 disabled:shadow-none"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <SendHorizontal className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
