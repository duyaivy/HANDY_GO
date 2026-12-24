/** Keep chat, booking and upload payloads out of API logs. */
export function privateApiPayload(url: string): boolean {
  return /(?:^|\/)(?:conversations|uploads|service-requests|auth)(?:\/|\?|$)/.test(
    url,
  );
}
