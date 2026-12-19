"use client";

import React, { useState } from "react";
import { User } from "lucide-react";

interface PublicWorkerAvatarProps {
  src?: string | null;
  displayName: string;
  sizeClassName?: string;
}

export function PublicWorkerAvatar({
  src,
  displayName,
  sizeClassName = "h-14 w-14",
}: PublicWorkerAvatarProps) {
  const normalizedSrc = src?.trim() || null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const initial = displayName.trim().charAt(0).toUpperCase();

  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100 text-slate-600 ${sizeClassName}`}
    >
      {normalizedSrc && failedSrc !== normalizedSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={normalizedSrc}
          alt={`Ảnh đại diện ${displayName}`}
          loading="lazy"
          onError={() => setFailedSrc(normalizedSrc)}
          className="h-full w-full object-cover"
        />
      ) : initial ? (
        <span aria-hidden="true" className="text-base font-semibold text-slate-700">
          {initial}
        </span>
      ) : (
        <User size={22} aria-hidden="true" className="text-slate-400" />
      )}
    </div>
  );
}
