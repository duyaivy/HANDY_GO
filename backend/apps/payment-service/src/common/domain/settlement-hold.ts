export const DEFAULT_SETTLEMENT_HOLD_HOURS = 36;
export const DEFAULT_SETTLEMENT_HOLD_MS =
  DEFAULT_SETTLEMENT_HOLD_HOURS * 60 * 60 * 1000;

export function resolveSettlementHoldMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const raw = env.SETTLEMENT_HOLD_MS;
  if (raw === undefined || raw.trim().length === 0) {
    return DEFAULT_SETTLEMENT_HOLD_MS;
  }
  if (!/^\d+$/.test(raw.trim())) {
    return DEFAULT_SETTLEMENT_HOLD_MS;
  }
  const parsed = Number(raw.trim());
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return DEFAULT_SETTLEMENT_HOLD_MS;
  }
  return parsed;
}
