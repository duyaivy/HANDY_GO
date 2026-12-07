export interface AccountInformation {
    id: string;
    phone: string | null;
    email: string | null;
    isVerified: boolean;
    status: string;
    roles: string[];
    permissions: string[];
    createdAt: string;
}

export interface UserProfile {
    id: string;
    fullName: string | null;
    avatarUrl: string | null;
    status: string;
    createdAt: string;
    updatedAt: string;
}

export interface UpdateProfileBody {
    fullName?: string;
    avatarUrl?: string;
}

export interface UploadAvatarResponse {
    id: string;
    fullName: string | null;
    avatarUrl: string;
    updatedAt: string;
}