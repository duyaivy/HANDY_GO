import { MAX_WHOLE_VND } from '@app/common';

export interface InspectionTerms {
  inspectionFeeSnapshot: bigint;
  inspectionPolicyVersion: string;
}

export function parseInspectionTerms(
  snapshot: unknown,
  policyVersion: unknown,
  agreedAmount: bigint,
): InspectionTerms | null {
  if (snapshot == null && policyVersion == null) return null;
  if (typeof snapshot !== 'string' || !/^(0|[1-9][0-9]{0,9})$/.test(snapshot) ||
    typeof policyVersion !== 'string' || !/^[a-zA-Z0-9_-]{1,40}$/.test(policyVersion)) {
    throw new RangeError('Invalid inspection terms');
  }
  const fee = BigInt(snapshot);
  if (fee > agreedAmount || fee > BigInt(MAX_WHOLE_VND)) throw new RangeError('Invalid inspection fee');
  return { inspectionFeeSnapshot: fee, inspectionPolicyVersion: policyVersion };
}
