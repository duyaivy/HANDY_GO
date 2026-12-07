import http from "@/shared/api/http";

import type {
    SuccessResponse,
} from "@/shared/constants/type";
import { AccountInformation, UpdateProfileBody, UploadAvatarResponse, UserProfile } from "../types/type";


const BASE_PATH = "/api/profile";

const options = {
    baseUrl: "",
    cache: "no-store" as const,
};

const profileApiRequest = {
    getAccount: () =>
        http.get<SuccessResponse<AccountInformation>>(
            `${BASE_PATH}/account`,
            options,
        ),

    getProfile: () =>
        http.get<SuccessResponse<UserProfile>>(
            BASE_PATH,
            options,
        ),

    updateProfile: (body: UpdateProfileBody) =>
        http.patch<SuccessResponse<UserProfile>>(
            BASE_PATH,
            body,
            options,
        ),

    uploadAvatar: (file: File) => {
        const formData = new FormData();

        formData.append("file", file);

        return http.post<
            SuccessResponse<UploadAvatarResponse>
        >(
            `${BASE_PATH}/avatar`,
            formData,
            options,
        );
    },

    removeAvatar: () =>
        http.patch<SuccessResponse<UserProfile>>(
            BASE_PATH,
            { avatarUrl: "" },
            options,
        ),
};

export default profileApiRequest;