"use client";

import {
    useEffect,
    useRef,
    useState,
} from "react";

import {
    Camera,
    Loader2,
    Trash2,
    Upload,
    X,
} from "lucide-react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import {
    useIsProfileMutating,
    useUploadAvatar,
    useRemoveAvatar,
} from "../hooks/use-profile";



import {
    getProfileErrorMessage,
} from "../profile-utils";

import ProfileAvatar from "./ProfileAvatar";
import { ACCEPTED_AVATAR_TYPES, avatarSchema } from "../schema/profile.schema";

interface Props {
    avatarUrl: string | null;
    fullName: string | null;
}

export default function AvatarUpload({
    avatarUrl,
    fullName,
}: Props) {
    const inputRef = useRef<HTMLInputElement>(null);

    const [selectedFile, setSelectedFile] =
        useState<File | null>(null);

    const [previewUrl, setPreviewUrl] = useState<
        string | null
    >(null);

    const [isOpen, setIsOpen] = useState(false);

    const [isRemoveOpen, setIsRemoveOpen] =
        useState(false);

    const uploadAvatar = useUploadAvatar();
    const removeAvatar = useRemoveAvatar();
    const isProfileMutating = useIsProfileMutating();

    const isProcessing =
        uploadAvatar.isPending ||
        removeAvatar.isPending ||
        isProfileMutating;

    useEffect(() => {
        if (!previewUrl) {
            return;
        }

        return () => {
            URL.revokeObjectURL(previewUrl);
        };
    }, [previewUrl]);

    const resetSelection = () => {
        setSelectedFile(null);
        setPreviewUrl(null);

        if (inputRef.current) {
            inputRef.current.value = "";
        }
    };

    const handleSelectFile = (
        event: React.ChangeEvent<HTMLInputElement>,
    ) => {
        const file = event.target.files?.[0];

        event.target.value = "";

        if (!file || isProcessing) return;

        const result = avatarSchema.safeParse(file);

        if (!result.success) {
            toast.error(
                result.error.issues[0]?.message ||
                "Ảnh không hợp lệ",
            );

            return;
        }

        setSelectedFile(result.data);
        setPreviewUrl(URL.createObjectURL(result.data));
        setIsOpen(true);
    };

    const handleUpload = () => {
        if (!selectedFile || isProcessing) return;

        uploadAvatar.mutate(selectedFile, {
            onSuccess: () => {
                toast.success(
                    "Cập nhật ảnh đại diện thành công",
                );

                resetSelection();
                setIsOpen(false);
            },

            onError: (error) => {
                toast.error(
                    getProfileErrorMessage(
                        error,
                        "Không thể cập nhật ảnh đại diện",
                    ),
                );
            },
        });
    };

    const handleRemove = () => {
        if (isProcessing) return;

        removeAvatar.mutate(undefined, {
            onSuccess: () => {
                toast.success(
                    "Đã xóa ảnh đại diện",
                );

                setIsRemoveOpen(false);
            },

            onError: (error) => {
                toast.error(
                    getProfileErrorMessage(
                        error,
                        "Không thể xóa ảnh đại diện",
                    ),
                );
            },
        });
    };

    return (
        <>
            <input
                ref={inputRef}
                type="file"
                accept={ACCEPTED_AVATAR_TYPES.join(",")}
                onChange={handleSelectFile}
                className="hidden"
                aria-label="Chọn ảnh đại diện"
            />

            <div className="flex flex-col items-center gap-3">
                <div className="relative">
                    <ProfileAvatar
                        avatarUrl={avatarUrl}
                        fullName={fullName}
                        size="xl"
                        className="ring-4 ring-white shadow-sm"
                    />

                    <button
                        type="button"
                        disabled={isProcessing}
                        aria-label="Thay đổi ảnh đại diện"
                        title="Thay đổi ảnh đại diện"
                        onClick={() => inputRef.current?.click()}
                        className="
              absolute bottom-0 right-0
              flex h-9 w-9 items-center
              justify-center rounded-full
              border-2 border-white
              bg-[#FF5E14] text-white
              shadow-sm transition
              hover:bg-[#E8510D]
              disabled:opacity-50
            "
                    >
                        <Camera size={17} />
                    </button>
                </div>

                {avatarUrl && (
                    <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => setIsRemoveOpen(true)}
                        className="
              flex items-center gap-1.5
              text-xs font-medium text-rose-600
              hover:text-rose-700
              disabled:opacity-50
            "
                    >
                        <Trash2 size={13} />
                        Xóa ảnh
                    </button>
                )}
            </div>

            <Dialog
                open={isOpen}
                onOpenChange={(open) => {
                    if (!open && isProcessing) return;

                    setIsOpen(open);

                    if (!open) {
                        resetSelection();
                    }
                }}
            >
                <DialogContent
                    showCloseButton={!isProcessing}
                    className="sm:max-w-md"
                >
                    <DialogHeader>
                        <DialogTitle>
                            Thay đổi ảnh đại diện
                        </DialogTitle>

                        <DialogDescription>
                            Xem trước ảnh trước khi cập nhật.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="flex flex-col items-center gap-4 py-6">
                        <ProfileAvatar
                            avatarUrl={previewUrl}
                            fullName={fullName}
                            size="xl"
                            className="h-36 w-36"
                        />

                        {selectedFile && (
                            <div className="max-w-full text-center">
                                <p className="break-all text-sm font-medium text-slate-700">
                                    {selectedFile.name}
                                </p>

                                <p className="text-xs text-slate-400">
                                    {(selectedFile.size / 1024).toFixed(1)} KB
                                </p>
                            </div>
                        )}

                        <Button
                            type="button"
                            variant="outline"
                            disabled={isProcessing}
                            onClick={() => inputRef.current?.click()}
                        >
                            <Upload size={15} />
                            Chọn ảnh khác
                        </Button>

                        <p className="text-xs text-slate-400">
                            JPEG, PNG hoặc WebP. Tối đa 4 MB.
                        </p>
                    </div>

                    <div className="flex justify-end gap-3">
                        <Button
                            type="button"
                            variant="outline"
                            disabled={isProcessing}
                            onClick={() => {
                                setIsOpen(false);
                                resetSelection();
                            }}
                        >
                            <X size={15} />
                            Hủy
                        </Button>

                        <Button
                            type="button"
                            onClick={handleUpload}
                            disabled={
                                !selectedFile || isProcessing
                            }
                            className="bg-[#FF5E14] text-white hover:bg-[#E8510D]"
                        >
                            {uploadAvatar.isPending && (
                                <Loader2
                                    size={16}
                                    className="animate-spin"
                                />
                            )}

                            {uploadAvatar.isPending
                                ? "Đang cập nhật..."
                                : "Cập nhật ảnh"}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            <AlertDialog
                open={isRemoveOpen}
                onOpenChange={(open) => {
                    if (!open && isProcessing) return;
                    setIsRemoveOpen(open);
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Xóa ảnh đại diện
                        </AlertDialogTitle>

                        <AlertDialogDescription>
                            Bạn có chắc chắn muốn xóa ảnh đại diện?
                            Hệ thống sẽ sử dụng ảnh đại diện mặc định.
                        </AlertDialogDescription>
                    </AlertDialogHeader>

                    <AlertDialogFooter>
                        <AlertDialogCancel
                            disabled={isProcessing}
                        >
                            Hủy
                        </AlertDialogCancel>

                        <AlertDialogAction
                            disabled={isProcessing}
                            onClick={(event) => {
                                event.preventDefault();
                                handleRemove();
                            }}
                            className="bg-red-600 text-white hover:bg-red-700"
                        >
                            {removeAvatar.isPending && (
                                <Loader2
                                    size={16}
                                    className="animate-spin"
                                />
                            )}

                            {removeAvatar.isPending
                                ? "Đang xóa..."
                                : "Xóa ảnh"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}