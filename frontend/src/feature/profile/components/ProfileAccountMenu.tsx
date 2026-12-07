
"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import {
    ChevronDown,
    LogOut,
    UserRound,
} from "lucide-react";

import { useAuthUser } from "@/feature/auth/component/auth-session";

import { useUserProfile } from "../hooks/use-profile";
import { formatRoles } from "../profile-utils";

import ProfileAvatar from "./ProfileAvatar";
import ProfileDialog from "./ProfileDialog";

interface Props {
    isLoggingOut: boolean;
    onLogout: () => void;
}

type DropdownProps = {
    accountLabel: string;
    avatarUrl?: string | null;
    accountSubLabel: string;
    roleLabel: string;
    isLoggingOut: boolean;
    onOpenProfile: () => void;
    onLogout: () => void;
};

function ProfileAccountDropdown({
    accountLabel,
    avatarUrl,
    accountSubLabel,
    roleLabel,
    isLoggingOut,
    onOpenProfile,
    onLogout,
}: DropdownProps) {
    const [isOpen, setIsOpen] = useState(false);

    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setIsOpen(false);
            }
        };

        window.addEventListener(
            "keydown",
            handleKeyDown,
        );

        return () => {
            window.removeEventListener(
                "keydown",
                handleKeyDown,
            );
        };
    }, [isOpen]);

    const handleProfile = () => {
        setIsOpen(false);
        onOpenProfile();
    };

    const handleLogout = () => {
        setIsOpen(false);
        onLogout();
    };

    return (
        <div className="relative">
            <button
                type="button"
                aria-label="Menu tài khoản"
                aria-expanded={isOpen}
                onClick={() => setIsOpen((prev) => !prev)}
                className="flex items-center gap-2 rounded-full border border-orange-200/80 bg-white/80 p-1 pr-1.5 transition hover:bg-white sm:gap-2.5 sm:pr-2"
            >
                <ProfileAvatar
                    avatarUrl={avatarUrl}
                    fullName={accountLabel}
                    size="sm"
                    className="h-8 w-8 sm:h-9 sm:w-9"
                />

                <span className="hidden max-w-40 truncate text-sm font-semibold text-slate-800 md:inline">
                    {accountLabel}
                </span>

                <ChevronDown
                    size={15}
                    className={`hidden text-slate-400 transition-transform sm:block ${isOpen ? "rotate-180" : ""
                        }`}
                />
            </button>

            {isOpen && (
                <>
                    <button
                        type="button"
                        aria-label="Đóng menu tài khoản"
                        onClick={() => setIsOpen(false)}
                        className="fixed inset-0 z-40 cursor-default"
                    />

                    <div className="absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                        {/* THÔNG TIN TÀI KHOẢN */}
                        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-4">
                            <ProfileAvatar
                                avatarUrl={avatarUrl}
                                fullName={accountLabel}
                                size="md"
                            />

                            <div className="min-w-0 flex-1 space-y-1">
                                <p className="truncate text-sm font-bold text-slate-800">
                                    {accountLabel}
                                </p>

                                <p className="truncate text-xs text-slate-500">
                                    {accountSubLabel}
                                </p>

                                <p className="text-xs font-medium text-[#EA580C]">
                                    {roleLabel}
                                </p>
                            </div>
                        </div>

                        {/* HỒ SƠ CÁ NHÂN */}
                        <div className="p-1.5">
                            <button
                                type="button"
                                onClick={handleProfile}
                                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-slate-700 transition hover:bg-orange-50 hover:text-[#EA580C]"
                            >
                                <UserRound size={17} />

                                <span>Hồ sơ cá nhân</span>
                            </button>
                        </div>

                        {/* ĐĂNG XUẤT */}
                        <div className="border-t border-slate-100 p-1.5">
                            <button
                                type="button"
                                onClick={handleLogout}
                                disabled={isLoggingOut}
                                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                            >
                                <LogOut size={17} />

                                <span>
                                    {isLoggingOut
                                        ? "Đang đăng xuất..."
                                        : "Đăng xuất"}
                                </span>
                            </button>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

export default function ProfileAccountMenu({
    isLoggingOut,
    onLogout,
}: Props) {
    const pathname = usePathname();

    const user = useAuthUser();
    const { data: profile } = useUserProfile();

    const [isProfileDialogOpen, setIsProfileDialogOpen] =
        useState(false);

    const accountLabel =
        profile?.fullName ||
        user.email ||
        user.phone ||
        user.id;

    const roleLabel =
        formatRoles(user.roles ?? []) ||
        "Tài khoản quản lý";

    return (
        <>
            <ProfileAccountDropdown
                key={`menu-${pathname}`}
                accountLabel={accountLabel}
                avatarUrl={profile?.avatarUrl}
                accountSubLabel={user.email || user.phone || "—"}
                roleLabel={roleLabel}
                isLoggingOut={isLoggingOut}
                onOpenProfile={() => setIsProfileDialogOpen(true)}
                onLogout={onLogout}
            />

            {/* PROFILE MODAL */}
            <ProfileDialog
                key={`dialog-${pathname}`}
                open={isProfileDialogOpen}
                onOpenChange={setIsProfileDialogOpen}
            />
        </>
    );
}
