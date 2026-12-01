import {
    Mail,
    Phone,
    ShieldCheck,
} from "lucide-react";


import {
    formatRoles,
    getAccountStatus,
} from "../profile-utils";

import AvatarUpload from "./AvatarUpload";
import { AccountInformation, UserProfile } from "../types/type";

interface Props {
    profile: UserProfile;
    account: AccountInformation;
}

export default function ProfileHeader({
    profile,
    account,
}: Props) {
    const status = getAccountStatus(account.status);

    return (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="relative h-28 overflow-hidden bg-gradient-to-r from-[#FF5E14] to-[#FB923C] sm:h-36">
                <div className="absolute -right-12 -top-24 h-64 w-64 rounded-full border-[32px] border-white/10" />

                <div className="absolute -bottom-28 right-40 h-64 w-64 rounded-full border-[32px] border-white/10" />
            </div>

            <div className="relative flex flex-col items-center gap-4 px-5 pb-6 sm:flex-row sm:items-start sm:gap-6 sm:px-8">
                <div className="-mt-12">
                    <AvatarUpload
                        avatarUrl={profile.avatarUrl}
                        fullName={profile.fullName}
                    />
                </div>

                <div className="min-w-0 flex-1 space-y-3 pt-2 text-center sm:pt-5 sm:text-left">
                    <h2 className="break-words text-2xl font-bold text-slate-800">
                        {profile.fullName || "Quản trị viên"}
                    </h2>

                    <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-xs font-semibold text-[#EA580C]">
                            <ShieldCheck size={14} />
                            {formatRoles(account.roles)}
                        </span>

                        <span
                            className={`
                inline-flex items-center gap-1.5
                rounded-full px-3 py-1
                text-xs font-medium
                ${status.className}
              `}
                        >
                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                            {status.label}
                        </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-slate-500 sm:justify-start">
                        {account.email && (
                            <span className="flex min-w-0 items-center gap-2">
                                <Mail size={15} className="shrink-0" />
                                <span className="break-all">
                                    {account.email}
                                </span>
                            </span>
                        )}

                        {account.phone && (
                            <span className="flex items-center gap-2">
                                <Phone size={15} />
                                {account.phone}
                            </span>
                        )}
                    </div>
                </div>
            </div>
        </section>
    );
}