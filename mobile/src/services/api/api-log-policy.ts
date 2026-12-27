/** Keep chat, order, booking and upload payloads out of API logs. */
export function privateApiPayload(url: string): boolean {
  return /(?:^|\/)(?:conversations|uploads|service-requests|orders|booking-proposals|auth)(?:\/|\?|$)/.test(
    url,
  );
}

export function apiLogPath(url: string): string {
  const orderResource = /(?:^|\/)(orders|booking-proposals)(?:\/|\?|$)/.exec(url)?.[1];
  return orderResource ? `/${orderResource}` : url;
}
