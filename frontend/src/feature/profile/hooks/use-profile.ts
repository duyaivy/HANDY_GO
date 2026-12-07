"use client";

import {
    useQuery,
    useMutation,
    useQueryClient,
    useIsMutating,
} from "@tanstack/react-query";

import {
    useAuthUser,
} from "@/feature/auth/component/auth-session";

import profileApiRequest from "../api/profile.api";
import { UpdateProfileBody, UserProfile } from "../types/type";



export const profileKeys = {
    all: ["profile"] as const,

    account: (userId: string) =>
        ["profile", userId, "account"] as const,

    detail: (userId: string) =>
        ["profile", userId, "detail"] as const,

    mutations: (userId: string) =>
        ["profile", userId, "mutation"] as const,

    update: (userId: string) =>
        ["profile", userId, "mutation", "update"] as const,

    uploadAvatar: (userId: string) =>
        ["profile", userId, "mutation", "upload-avatar"] as const,

    removeAvatar: (userId: string) =>
        ["profile", userId, "mutation", "remove-avatar"] as const,
};

export function useIsProfileMutating() {
    const user = useAuthUser();

    return (
        useIsMutating({
            mutationKey: profileKeys.mutations(user.id),
        }) > 0
    );
}

export function useAccountInformation() {
    const user = useAuthUser();

    return useQuery({
        queryKey: profileKeys.account(user.id),

        queryFn: async () => {
            const response =
                await profileApiRequest.getAccount();

            return response.payload.data;
        },

        staleTime: 60_000,
        retry: false,
    });
}

export function useUserProfile() {
    const user = useAuthUser();

    return useQuery({
        queryKey: profileKeys.detail(user.id),

        queryFn: async () => {
            const response =
                await profileApiRequest.getProfile();

            return response.payload.data;
        },

        staleTime: 60_000,
        retry: false,
    });
}

export function useUpdateProfile() {
    const queryClient = useQueryClient();
    const user = useAuthUser();

    return useMutation({
        mutationKey: profileKeys.update(user.id),

        mutationFn: async (body: UpdateProfileBody) => {
            const response =
                await profileApiRequest.updateProfile(body);

            return response.payload.data;
        },

        onSuccess: async (data) => {
            const queryKey = profileKeys.detail(user.id);

            await queryClient.cancelQueries({ queryKey });

            queryClient.setQueryData<UserProfile>(
                queryKey,
                (previous) => ({
                    ...previous,
                    ...data,
                }),
            );

            await queryClient.invalidateQueries({
                queryKey,
            });
        },
    });
}

export function useUploadAvatar() {
    const queryClient = useQueryClient();
    const user = useAuthUser();

    return useMutation({
        mutationKey: profileKeys.uploadAvatar(user.id),

        mutationFn: async (file: File) => {
            const response =
                await profileApiRequest.uploadAvatar(file);

            return response.payload.data;
        },

        onSuccess: async (data) => {
            const queryKey = profileKeys.detail(user.id);

            await queryClient.cancelQueries({ queryKey });

            queryClient.setQueryData<UserProfile>(
                queryKey,
                (previous) =>
                    previous
                        ? {
                            ...previous,
                            fullName: data.fullName,
                            avatarUrl: data.avatarUrl,
                            updatedAt: data.updatedAt,
                        }
                        : previous,
            );

            await queryClient.invalidateQueries({
                queryKey,
            });
        },
    });
}

export function useRemoveAvatar() {
    const queryClient = useQueryClient();
    const user = useAuthUser();

    return useMutation({
        mutationKey: profileKeys.removeAvatar(user.id),

        mutationFn: async () => {
            const response =
                await profileApiRequest.removeAvatar();

            return response.payload.data;
        },

        onSuccess: async (data) => {
            const queryKey = profileKeys.detail(user.id);

            await queryClient.cancelQueries({ queryKey });

            queryClient.setQueryData<UserProfile>(
                queryKey,
                (previous) => ({
                    ...previous,
                    ...data,
                    avatarUrl: null,
                }),
            );

            await queryClient.invalidateQueries({
                queryKey,
            });
        },
    });
}