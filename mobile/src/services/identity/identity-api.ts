import { ApiClient } from '@/services/api/api-client';

export type IdentityVerificationResponse = {
  success: boolean;
  message: string;
  data: {
    id: string;
    user_id: string;
    ocr: Record<string, unknown>;
    face_verification: {
      selfie_image: string;
      cropfromCCCD: string;
      status: 'match' | 'review' | 'not_match';
      is_match: boolean;
      needs_review: boolean;
      similarity: number;
    };
  };
};

function imageFile(uri: string, name: string): Blob {
  const extension = uri.match(/\.([a-z0-9]+)(?:[?#]|$)/i)?.[1]?.toLowerCase();
  const isPng = extension === 'png';
  return {
    uri,
    name: `${name}.${isPng ? 'png' : 'jpg'}`,
    type: isPng ? 'image/png' : 'image/jpeg',
  } as unknown as Blob;
}

export const IdentityApi = {
  verify: async (payload: { idFrontUri: string; selfieUri: string }): Promise<IdentityVerificationResponse> => {
    const formData = new FormData();
    formData.append('cccd_image', imageFile(payload.idFrontUri, 'cccd'));
    formData.append('selfie_image', imageFile(payload.selfieUri, 'selfie'));

    return ApiClient.post<IdentityVerificationResponse>(
      '/identity/verify',
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120_000,
      },
    );
  },
};
