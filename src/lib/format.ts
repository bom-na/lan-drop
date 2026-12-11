/** 2457600 -> "2.3 MB" */
export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || bytes <= 0) return "0 KB";

  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }

  const rounded = unit === 0 ? String(value) : value >= 100 ? value.toFixed(0) : value.toFixed(1);
  return `${rounded} ${units[unit]}`;
}

const LINK_PATTERN = /(https?:\/\/[^\s<>"']+)/g;

export interface TextSegment {
  type: "text" | "link";
  value: string;
}

/** Splits a message into plain text and clickable http(s) links. */
export function splitLinks(text: string): TextSegment[] {
  return text
    .split(LINK_PATTERN)
    .filter((part) => part.length > 0)
    .map((part) => ({
      type: /^https?:\/\//.test(part) ? "link" : "text",
      value: part,
    }));
}

/** First letter of the device name, used by the small avatar circles. */
export function initialOf(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed[0].toUpperCase() : "?";
}

/** A friendly default device name based on the OS the webview runs on. */
export function suggestDeviceName(): string {
  const platform = `${navigator.platform} ${navigator.userAgent}`;
  if (/mac/i.test(platform)) return "MacBook";
  if (/win/i.test(platform)) return "Windows PC";
  if (/linux/i.test(platform)) return "Linux PC";
  return "Thiết bị của tôi";
}
