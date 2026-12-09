import { z } from "zod";

export const profileSchema = z.object({
    fullName: z
        .string()
        .trim()
        .min(2, "Họ và tên phải có ít nhất 2 ký tự")
        .max(150, "Họ và tên không được vượt quá 150 ký tự"),
});

export type ProfileFormValues = z.infer<
    typeof profileSchema
>;

export const MAX_AVATAR_SIZE = 4 * 1024 * 1024;

export const ACCEPTED_AVATAR_TYPES = [
    "image/jpeg",
    "image/png",
    "image/webp",
];

export const avatarSchema = z
    .custom<File>(
        (file) =>
            typeof File !== "undefined" &&
            file instanceof File,
        "Vui lòng chọn ảnh đại diện",
    )
    .refine(
        (file) => ACCEPTED_AVATAR_TYPES.includes(file.type),
        "Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP",
    )
    .refine(
        (file) => file.size > 0,
        "File ảnh không hợp lệ",
    )
    .refine(
        (file) => file.size <= MAX_AVATAR_SIZE,
        "Dung lượng ảnh không được vượt quá 4 MB",
    );