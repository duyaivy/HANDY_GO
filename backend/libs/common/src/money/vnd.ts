// Catalog prices, bids and Order amounts use NUMERIC(12, 2).
export const MAX_WHOLE_VND = 9_999_999_999;

export function isWholeVndAmount(amount: unknown): amount is number {
  return (
    typeof amount === 'number' &&
    Number.isSafeInteger(amount) &&
    amount > 0 &&
    amount <= MAX_WHOLE_VND
  );
}
