import { UploadCloud } from "lucide-react";

export function DropOverlay({ visible }: { visible: boolean }) {
  return (
    <div
      aria-hidden={!visible}
      className={`pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-indigo-50/80 backdrop-blur-sm transition-opacity duration-150 ${
        visible ? "opacity-100" : "opacity-0"
      }`}
    >
      <div className="m-3 flex flex-1 flex-col items-center justify-center gap-2 self-stretch rounded-2xl border-2 border-dashed border-indigo-400 bg-white/60 py-10">
        <UploadCloud className="h-8 w-8 text-indigo-500" />
        <p className="text-[13.5px] font-semibold text-indigo-700">Thả file để gửi ngay</p>
        <p className="text-[11.5px] text-indigo-500/80">File sẽ được chia sẻ tới cả phòng</p>
      </div>
    </div>
  );
}
