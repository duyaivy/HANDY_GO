"use client";

/* eslint-disable @next/next/no-img-element */

import { useState } from "react";
import { getInitials } from "../profile-utils";

interface Props {
    avatarUrl?: string | null;
    fullName?: string | null;
    size?: "sm" | "md" | "lg" | "xl";
    className?: string;
}

const SIZE_CLASSES = {
    sm: "h-9 w-9 text-xs",
    md: "h-12 w-12 text-sm",
    lg: "h-20 w-20 text-2xl",
    xl: "h-28 w-28 text-3xl",
};

export default function ProfileAvatar({
    avatarUrl,
    fullName,
    size = "lg",
    className = "",
}: Props) {
    const [failedUrl, setFailedUrl] = useState<
        string | null
    >(null);

    const showImage =
        avatarUrl && failedUrl !== avatarUrl;

    return (
        <div
            className={`
        relative flex shrink-0 items-center
        justify-center overflow-hidden
        rounded-full bg-orange-100
        font-semibold text-[#EA580C]
        ${SIZE_CLASSES[size]}
        ${className}
      `}
        >
            {showImage ? (
                <img
                    src={avatarUrl}
                    alt={`Ảnh đại diện của ${fullName || "Admin"}`}
                    className="h-full w-full object-cover"
                    onError={() => setFailedUrl(avatarUrl)}
                    referrerPolicy="no-referrer"
                />
            ) : (
                <span>{getInitials(fullName)}</span>
            )}
        </div>
    );
}