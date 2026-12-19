"use client";

import React, { useState } from "react";
import { ImageOff } from "lucide-react";

interface SafeServiceImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackClassName?: string;
  iconSize?: number;
  fallbackText?: string;
  loading?: "eager" | "lazy";
}

/**
 * Renders a service or category image with resilient fallback when the URL is
 * missing, blank, or fails to load (`onError`). Keyed by `src` via `failedSrc`
 * comparison so switching to a valid URL retries automatically.
 */
export function SafeServiceImage({
  src,
  alt,
  className = "h-full w-full object-cover",
  fallbackClassName = "",
  iconSize = 28,
  fallbackText,
  loading = "lazy",
}: SafeServiceImageProps) {
  const normalizedSrc = src?.trim() || null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!normalizedSrc || failedSrc === normalizedSrc) {
    return (
      <div
        className={`flex h-full w-full flex-col items-center justify-center gap-2 text-slate-400 ${fallbackClassName}`}
      >
        <ImageOff size={iconSize} strokeWidth={1.6} aria-hidden="true" />
        {fallbackText && (
          <span className="px-2 text-center text-xs font-medium text-slate-400">
            {fallbackText}
          </span>
        )}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={normalizedSrc}
      alt={alt}
      loading={loading}
      onError={() => setFailedSrc(normalizedSrc)}
      className={className}
    />
  );
}
