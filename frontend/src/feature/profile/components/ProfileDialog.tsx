
"use client";

import {
    AlertCircle,
    RefreshCw,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

import {
    useAccountInformation,
    useIsProfileMutating,
    useUserProfile,
} from "../hooks/use-profile";

import {
    getProfileErrorMessage,
} from "../profile-utils";

import ProfileHeader from "./ProfileHeader";
import ProfileInformation from "./ProfileInformation";
import ProfileSkeleton from "./ProfileSkeleton";

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

function ProfileDialogBody() {
    const accountQuery = useAccountInformation();
    const profileQuery = useUserProfile();

    const account = accountQuery.data;
    const profile = profileQuery.data;

    const isLoading =
        accountQuery.isPending ||
        profileQuery.isPending;

    const isFetching =
        accountQuery.isFetching ||
        profileQuery.isFetching;

    const error =
        accountQuery.error || profileQuery.error;

    const handleRefresh = () => {
        void Promise.all([
            accountQuery.refetch(),
            profileQuery.refetch(),
        ]);
    };

    if (isLoading && !error) {
        return <ProfileSkeleton />;
    }

    if (!account || !profile) {
        return (
            <div className="flex min-h-64 flex-col items-center justify-center gap-4 px-4 py-8 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-50 text-rose-500">
                    <AlertCircle size={28} />
                </div>

                <div className="space-y-1">
                    <h3 className="font-semibold text-slate-800">
                        Không thể tải thông tin cá nhân
                    </h3>

                    <p className="text-sm text-slate-500">
                        {getProfileErrorMessage(
                            error,
                            "Vui lòng thử lại sau.",
                        )}
                    </p>
                </div>

                <Button
                    type="button"
                    disabled={isFetching}
                    onClick={handleRefresh}
                    className="bg-[#FF5E14] text-white hover:bg-[#E8510D]"
                >
                    <RefreshCw
                        size={16}
                        className={
                            isFetching ? "animate-spin" : ""
                        }
                    />

                    Thử lại
                </Button>
            </div>
        );
    }

    return (
        <div className="min-w-0 space-y-4">
            {error && (
                <div
                    role="alert"
                    className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700"
                >
                    Không thể làm mới thông tin.
                    Đang hiển thị dữ liệu trước đó.
                </div>
            )}

            <ProfileHeader
                profile={profile}
                account={account}
            />

            <ProfileInformation
                profile={profile}
                account={account}
            />
        </div>
    );
}

export default function ProfileDialog({
    open,
    onOpenChange,
}: Props) {
    const isMutating = useIsProfileMutating();

    const handleOpenChange = (nextOpen: boolean) => {
        if (!nextOpen && isMutating) {
            return;
        }

        onOpenChange(nextOpen);
    };

    return (
        <Dialog
            open={open}
            onOpenChange={handleOpenChange}
        >
            <DialogContent
                showCloseButton={!isMutating}
                className="
          flex max-h-[90dvh] w-full
          flex-col gap-0 overflow-hidden
          rounded-2xl bg-white p-0
          sm:max-w-3xl
        "
            >
                <DialogHeader className="shrink-0 border-b border-slate-200 px-5 py-4 pr-12 sm:px-6 sm:pr-12">
                    <DialogTitle className="text-lg font-bold text-slate-800">
                        Hồ sơ cá nhân
                    </DialogTitle>

                    <DialogDescription className="text-sm text-slate-500">
                        Xem và quản lý thông tin cá nhân của bạn.
                    </DialogDescription>
                </DialogHeader>

                <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50 p-4 sm:p-6">
                    {open && <ProfileDialogBody />}
                </div>

                <div className="flex shrink-0 justify-end border-t border-slate-200 bg-white px-5 py-3 sm:px-6">
                    <Button
                        type="button"
                        variant="outline"
                        disabled={isMutating}
                        onClick={() => handleOpenChange(false)}
                    >
                        Đóng
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
