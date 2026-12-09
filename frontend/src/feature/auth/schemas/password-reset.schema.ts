import { z } from "zod";

export const resetEmailSchema = z.string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "Vui lòng nhập email hợp lệ." }));

export const resetOtpSchema = z.string()
  .regex(/^[0-9]{6}$/, "Vui lòng nhập mã OTP gồm 6 chữ số.");

// Match the character classes and length checks used by the backend DTO.
const symbols = "-#!$@£%^&*()_+|~=`{}[]:\";'<>?,./\\ ";

export const passwordRequirements = [
  { label: "Tối thiểu 8 ký tự", check: (value: string) => value.length >= 8 },
  { label: "Có chữ hoa và chữ thường", check: (value: string) => /[A-Z]/.test(value) && /[a-z]/.test(value) },
  { label: "Có chữ số", check: (value: string) => /[0-9]/.test(value) },
  { label: "Có ký tự đặc biệt, ví dụ ! hoặc @", check: (value: string) => [...value].some((char) => symbols.includes(char)) },
  { label: "Tối đa 72 byte UTF-8", check: (value: string) => new TextEncoder().encode(value).length <= 72 },
];

export const passwordResetSchema = z.object({
  password: z.string().refine(
    (value) => passwordRequirements.every(({ check }) => check(value)),
    "Mật khẩu mới chưa đáp ứng các điều kiện bên dưới.",
  ),
  confirmation: z.string(),
}).refine(({ password, confirmation }) => password === confirmation, {
  path: ["confirmation"],
  message: "Mật khẩu xác nhận không trùng khớp.",
});
