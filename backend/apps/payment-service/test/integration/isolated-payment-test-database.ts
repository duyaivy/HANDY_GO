export function isolatedPaymentTestDatabase(owner: 'WALLET' | 'ORDER'): void {
  const raw = process.env[`DATABASE_URL_${owner}`];
  if (!raw) throw new Error(`DATABASE_URL_${owner} is required`);
  const { hostname, pathname } = new URL(raw);
  if (!['localhost', '127.0.0.1'].includes(hostname) ||
      pathname !== `/handygo_hg51_${owner.toLowerCase()}_test`) {
    throw new Error(`Isolated ${owner} test DB required`);
  }
}
