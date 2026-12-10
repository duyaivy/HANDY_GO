
import { useState } from "react";
import type { ReviewMedia } from "../types";

function safeUrl(value: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function Attachment({ file, number }: { file: ReviewMedia; number: number }) {
  const [failed, setFailed] = useState(false);
  const video = file.mediaType.toLowerCase() === "video";
  const url = safeUrl(file.mediaUrl);

  if (!url || failed) {
    return <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-[13px] text-slate-500">Không thể tải {video ? "video" : "ảnh"} đính kèm.</p>;
  }
  if (video) {
    return <video src={url} poster={safeUrl(file.thumbnailUrl)} controls playsInline preload="metadata" aria-label={`Video đính kèm ${number}`} onError={() => setFailed(true)} className="max-h-72 w-full rounded-xl bg-slate-950" />;
  }

  return (
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Mở ảnh đính kèm ${number} ở thẻ mới`} className="block overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
      {/* Review attachments can contain remote URLs and are displayed at their original aspect ratio. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={`Ảnh đính kèm ${number}`} loading="lazy" onError={() => setFailed(true)} className="h-44 w-full object-contain" />
    </a>
  );
}

export default function ReviewMediaList({ media }: { media: ReviewMedia[] }) {
  if (!media.length) return null;
  return (
    <section className="space-y-2">
      <h4 className="text-[13px] font-semibold text-slate-900">Tệp đính kèm</h4>
      <div className="grid gap-3 sm:grid-cols-2">
        {media.map((file, index) => <Attachment key={`${file.id}:${file.mediaUrl}`} file={file} number={index + 1} />)}
      </div>
    </section>
  );
}
