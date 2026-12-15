import type { IdentityVerificationResponse } from '../identity-api';
import { ApiClient } from '@/services/api/api-client';
import { IdentityApi } from '../identity-api';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('IdentityApi.verify', () => {
  it('submits the CCCD and selfie as a multipart verification request', async () => {
    const appendSpy = jest.spyOn(FormData.prototype, 'append');
    const response: IdentityVerificationResponse = {
      success: true,
      message: 'Verified',
      data: {
        id: 'verification-123',
        user_id: 'user-123',
        ocr: {},
        face_verification: {
          selfie_image: 'selfie',
          cropfromCCCD: 'cccd',
          status: 'match',
          is_match: true,
          needs_review: false,
          similarity: 0.99,
        },
      },
    };
    const postSpy = jest.spyOn(ApiClient, 'post').mockResolvedValue(response);

    await expect(IdentityApi.verify({
      idFrontUri: 'file:///path/to/cccd.jpg',
      selfieUri: 'file:///path/to/selfie.png',
    })).resolves.toEqual(response);

    expect(postSpy).toHaveBeenCalledWith(
      '/identity/verify',
      expect.any(FormData),
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120_000,
      },
    );
    expect(appendSpy).toHaveBeenCalledWith('cccd_image', {
      uri: 'file:///path/to/cccd.jpg',
      name: 'cccd.jpg',
      type: 'image/jpeg',
    });
    expect(appendSpy).toHaveBeenCalledWith('selfie_image', {
      uri: 'file:///path/to/selfie.png',
      name: 'selfie.png',
      type: 'image/png',
    });
  });
});
