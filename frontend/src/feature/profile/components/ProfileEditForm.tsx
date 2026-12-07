"use client";

import { useState } from "react";
import {
    Check,
    Loader2,
    X,
} from "lucide-react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import {
    useIsProfileMutating,
    useUpdateProfile,
} from "../hooks/use-profile";

import { getProfileErrorMessage } from "../profile-utils";
import { profileSchema } from "../schema/profile.schema";

interface Props {
    fullName: string | null;
    onCancel: () => void;
    onSuccess: () => void;
}

export default function ProfileEditForm({
    fullName,
    onCancel,
    onSuccess,
}: Props) {
    const [name, setName] = useState(fullName || "");
    const [error, setError] = useState("");

    const updateProfile = useUpdateProfile();
    const isProfileMutating = useIsProfileMutating();
    const isBusy = updateProfile.isPending || isProfileMutating;

    const isChanged =
        name.trim() !== (fullName || "").trim();

    const handleSubmit = (
        event: React.FormEvent<HTMLFormElement>,
    ) => {
        event.preventDefault();

        if (isBusy || !isChanged) {
            return;
        }

        setError("");

        const result = profileSchema.safeParse({
            fullName: name,
        });

        if (!result.success) {
            setError(
                result.error.issues[0]?.message ||
                "Họ và tên không hợp lệ",
            );

            return;
        }

        updateProfile.mutate(result.data, {
            onSuccess: () => {
                toast.success(
                    "Cập nhật thông tin cá nhân thành công",
                );

                onSuccess();
            },

            onError: (error) => {
                toast.error(
                    getProfileErrorMessage(
                        error,
                        "Không thể cập nhật thông tin cá nhân",
                    ),
                );
            },
        });
    };

    return (
        <form
            onSubmit={handleSubmit}
            className="space-y-4"
        >
            <div className="space-y-2">
                <label
                    htmlFor="profile-full-name"
                    className="text-sm font-medium text-slate-700"
                >
                    Họ và tên
                    <span className="ml-1 text-red-500">*</span>
                </label>

                <Input
                    id="profile-full-name"
                    value={name}
                    onChange={(event) => {
                        setName(event.target.value);
                        setError("");
                    }}
                    placeholder="Nhập họ và tên"
                    maxLength={150}
                    autoComplete="name"
                    disabled={isBusy}
                    aria-invalid={Boolean(error)}
                    aria-describedby={
                        error ? "profile-name-error" : undefined
                    }
                    className={
                        error
                            ? "border-red-500 focus-visible:ring-red-500"
                            : "focus-visible:ring-orange-500"
                    }
                />

                {error && (
                    <p
                        id="profile-name-error"
                        role="alert"
                        className="text-xs text-red-500"
                    >
                        {error}
                    </p>
                )}

                <p className="text-right text-xs text-slate-400">
                    {name.length}/150
                </p>
            </div>

            <div className="flex flex-wrap justify-end gap-3">
                <Button
                    type="button"
                    variant="outline"
                    onClick={onCancel}
                    disabled={isBusy}
                >
                    <X size={16} />
                    Hủy
                </Button>

                <Button
                    type="submit"
                    disabled={
                        isBusy || !isChanged
                    }
                    className="bg-[#FF5E14] text-white hover:bg-[#E8510D]"
                >
                    {updateProfile.isPending ? (
                        <Loader2
                            size={16}
                            className="animate-spin"
                        />
                    ) : (
                        <Check size={16} />
                    )}

                    {updateProfile.isPending
                        ? "Đang lưu..."
                        : "Lưu thay đổi"}
                </Button>
            </div>
        </form>
    );
}