import { useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Check,
  Copy,
  Download,
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Loader2,
} from "lucide-react";

import { formatFileSize, initialOf, splitLinks } from "../lib/format";
import type { SharedItem } from "../types";

interface ItemCardProps {
  item: SharedItem;
  isOwn: boolean;
  /** 0-100 while downloading, `undefined` when idle. */
  progress?: number;
  onSave: (item: SharedItem) => void;
}

function fileIconFor(name: string) {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";

  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "heic"].includes(extension)) return FileImage;
  if (["zip", "rar", "7z", "tar", "gz", "bz2"].includes(extension)) return FileArchive;
  if (["mp4", "mov", "mkv", "avi", "webm"].includes(extension)) return FileVideo;
  if (["mp3", "wav", "flac", "m4a", "ogg"].includes(extension)) return FileAudio;
  if (["xls", "xlsx", "csv", "numbers"].includes(extension)) return FileSpreadsheet;
  if (["js", "ts", "tsx", "jsx", "json", "rs", "py", "html", "css", "sh"].includes(extension)) return FileCode;
  if (["txt", "md", "pdf", "doc", "docx", "rtf"].includes(extension)) return FileText;
  return File;
}

async function copyToClipboard(text: string) {
  try {
    await writeText(text);
  } catch {
    await navigator.clipboard.writeText(text);
  }
}

async function openExternal(url: string) {
  try {
    await openUrl(url);
  } catch {
    window.open(url, "_blank", "noopener");
  }
}

function CardHeader({ item, isOwn }: { item: SharedItem; isOwn: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[10px] font-semibold text-neutral-600">
        {initialOf(item.sender_name)}
      </span>
      <span className="truncate text-[12px] font-medium text-neutral-700">{item.sender_name}</span>
      {isOwn && (
        <span className="rounded-full bg-neutral-100 px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-wide text-neutral-500">
          Bạn
        </span>
      )}
      <span className="ml-auto shrink-0 font-mono text-[10.5px] tabular-nums text-neutral-400">
        {item.timestamp}
      </span>
    </div>
  );
}

function TextCard({ item, isOwn }: { item: SharedItem; isOwn: boolean }) {
  const [copied, setCopied] = useState(false);
  const text = item.text_content ?? "";

  async function handleCopy() {
    try {
      await copyToClipboard(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <article className="rounded-2xl border border-neutral-200/80 bg-white p-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <CardHeader item={item} isOwn={isOwn} />

      <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-neutral-700">
        {splitLinks(text).map((segment, index) =>
          segment.type === "link" ? (
            <a
              key={index}
              href={segment.value}
              onClick={(event) => {
                event.preventDefault();
                void openExternal(segment.value);
              }}
              className="cursor-pointer break-all text-indigo-600 underline decoration-indigo-600/30 underline-offset-2 hover:decoration-indigo-600"
            >
              {segment.value}
            </a>
          ) : (
            <span key={index}>{segment.value}</span>
          ),
        )}
      </p>

      <div className="mt-2 flex justify-end">
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11.5px] font-medium text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-700"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              <span className="text-emerald-600">Đã chép!</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Copy
            </>
          )}
        </button>
      </div>
    </article>
  );
}

function FileCard({
  item,
  isOwn,
  progress,
  onSave,
}: {
  item: SharedItem;
  isOwn: boolean;
  progress?: number;
  onSave: (item: SharedItem) => void;
}) {
  const fileName = item.file_name ?? "Tệp không tên";
  const Icon = fileIconFor(fileName);
  const downloading = typeof progress === "number" && progress < 100;
  const done = progress === 100;

  return (
    <article className="rounded-2xl border border-neutral-200/80 bg-white p-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <CardHeader item={item} isOwn={isOwn} />

      <div className="mt-2 flex items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
          <Icon className="h-4 w-4" strokeWidth={1.9} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12.5px] font-medium text-neutral-800" title={fileName}>
            {fileName}
          </p>
          <p className="mt-0.5 text-[11px] text-neutral-400">{formatFileSize(item.file_size)}</p>
        </div>

        {!isOwn && (
          <button
            type="button"
            onClick={() => onSave(item)}
            disabled={downloading}
            title="Lưu về máy"
            className="flex shrink-0 items-center gap-1 rounded-lg bg-neutral-900 px-2.5 py-1.5 text-[11.5px] font-medium text-white transition hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {downloading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : done ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {downloading ? `${progress}%` : done ? "Đã lưu" : "Lưu về máy"}
          </button>
        )}
      </div>

      {downloading && (
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100">
          <div
            className="h-full rounded-full bg-indigo-500 transition-[width] duration-200 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </article>
  );
}

export function ItemCard({ item, isOwn, progress, onSave }: ItemCardProps) {
  return item.item_type === "file" ? (
    <FileCard item={item} isOwn={isOwn} progress={progress} onSave={onSave} />
  ) : (
    <TextCard item={item} isOwn={isOwn} />
  );
}
