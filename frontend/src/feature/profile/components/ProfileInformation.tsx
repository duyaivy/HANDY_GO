"use client";

import { useState } from "react";
import type { ReactNode } from "react";

import {
    CalendarDays,
    CheckCircle2,
    Mail,
    Pencil,
    Phone,
    Shield,
    ShieldCheck,
    ShieldAlert,
    UserRound,
} from "lucide-react";

import { Button } from "@/components/ui/button";


import { useIsProfileMutating } from "../hooks/use-profile";
import {
    formatProfileDate,
    formatRoles,
    getAccountStatus,
} from "../profile-utils";
import { AccountInformation, UserProfile } from "../types/type";
import ProfileEditForm from "./ProfileEditForm";



interface Props {
    account: AccountInformation;
    profile: UserProfile;
}

interface InformationFieldProps {
    label: string;
    icon: ReactNode;
    children: ReactNode;
}

function InformationField({
    label,
    icon,
    children,
}: InformationFieldProps) {
    return (
        <div className="space-y-2">
            <p className="text-sm font-medium text-slate-500">
                {label}
            </p>

            <div className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
                <span className="shrink-0 text-slate-400">
                    {icon}
                </span>

                <div className="min-w-0 flex-1 break-words text-sm font-medium text-slate-800">
                    {children}
                </div>
            </div>
        </div>
    );
}

export default function ProfileInformation({
    account,
    profile,
}: Props) {
    const [isEditing, setIsEditing] = useState(false);
    const isProfileMutating = useIsProfileMutating();

    const status = getAccountStatus(account.status);

    return (
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-5 sm:px-6">
                <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-[#EA580C]">
                        <UserRound size={20} />
                    </div>

                    <div>
                        <h2 className="text-base font-semibold text-slate-800">
                            Thông tin cá nhân
                        </h2>

                        <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">
                            Xem và cập nhật hồ sơ của bạn.
                        </p>
                    </div>
                </div>

                {!isEditing && (
                    <Button
                        type="button"
                        variant="outline"
                        disabled={isProfileMutating}
                        onClick={() => setIsEditing(true)}
                        className="
              border-orange-200
              text-[#EA580C]
              hover:bg-orange-50
              hover:text-[#EA580C]
            "
                    >
                        <Pencil size={15} />
                        Chỉnh sửa
                    </Button>
                )}
            </div>

            <div className="space-y-5 p-5 sm:p-6">
                {isEditing ? (
                    <ProfileEditForm
                        fullName={profile.fullName}
                        onCancel={() => setIsEditing(false)}
                        onSuccess={() => setIsEditing(false)}
                    />
                ) : (
                    <InformationField
                        label="Họ và tên"
                        icon={<UserRound size={17} />}
                    >
                        {profile.fullName || "Chưa cập nhật"}
                    </InformationField>
                )}

                <div className="grid grid-cols-1 gap-x-6 gap-y-5 md:grid-cols-2">
                    <InformationField
                        label="Số điện thoại"
                        icon={<Phone size={17} />}
                    >
                        {account.phone || "Chưa cập nhật"}
                    </InformationField>

                    <InformationField
                        label="Email"
                        icon={<Mail size={17} />}
                    >
                        {account.email || "Chưa cập nhật"}
                    </InformationField>

                    <InformationField
                        label="Vai trò"
                        icon={<Shield size={17} />}
                    >
                        {formatRoles(account.roles)}
                    </InformationField>

                    <InformationField
                        label="Ngày tạo tài khoản"
                        icon={<CalendarDays size={17} />}
                    >
                        {formatProfileDate(account.createdAt)}
                    </InformationField>

                    <InformationField
                        label="Trạng thái tài khoản"
                        icon={<CheckCircle2 size={17} />}
                    >
                        <span
                            className={`
                inline-flex items-center gap-1.5
                rounded-full px-2.5 py-1
                text-xs font-medium
                ${status.className}
              `}
                        >
                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                            {status.label}
                        </span>
                    </InformationField>

                    <InformationField
                        label="Trạng thái xác thực"
                        icon={
                            account.isVerified ? (
                                <ShieldCheck size={17} />
                            ) : (
                                <ShieldAlert size={17} />
                            )
                        }
                    >
                        {account.isVerified ? (
                            <span className="inline-flex items-center gap-1.5 text-emerald-600">
                                <CheckCircle2 size={16} />
                                Đã xác thực
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 text-amber-600">
                                <ShieldAlert size={16} />
                                Chưa xác thực
                            </span>
                        )}
                    </InformationField>
                </div>

                <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
                    <ShieldCheck
                        size={17}
                        className="mt-0.5 shrink-0 text-slate-400"
                    />

                    <p>
                        Các thông tin tài khoản như số điện thoại,
                        email, vai trò và trạng thái chỉ được hiển thị
                        trong phần thông tin cá nhân.
                    </p>
                </div>
            </div>
        </section>
    );
}