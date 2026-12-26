import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { Redis } from 'ioredis';

const port = Number(process.env.PORT ?? 3001);
const redisUrl = process.env.REDIS_URL ?? 'redis://redis:6379';
const expectedSecret = process.env.INTERNAL_SERVICE_SECRET ?? '';
const sessionKeyPrefix = 'hg64:test:session:';

const redis = new Redis(redisUrl);
redis.on('error', (err) => {
  console.error(`HG64 auth session stub Redis error: ${err.message}`);
});

function hasValidSecret(received) {
  if (typeof received !== 'string' || !expectedSecret) {
    return false;
  }
  const a = Buffer.from(received);
  const b = Buffer.from(expectedSecret);
  return a.length === b.length && timingSafeEqual(a, b);
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  if (req.method === 'POST' && req.url === '/api/v1/internal/auth/session-status') {
    if (!hasValidSecret(req.headers['x-internal-secret'])) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }));
      return;
    }

    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', async () => {
      let parsed;
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ statusCode: 400, message: 'Invalid request' }));
        return;
      }

      try {
        const { accountId, userId, sid } = parsed;
        const raw =
          typeof sid === 'string'
            ? await redis.get(`${sessionKeyPrefix}${sid}`)
            : null;
        const session = raw ? JSON.parse(raw) : null;
        const nowMs = Date.now();
        const active = Boolean(
          session &&
            session.accountId === accountId &&
            session.userId === userId &&
            typeof session.expiresAtMs === 'number' &&
            session.expiresAtMs > nowMs,
        );

        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            statusCode: 200,
            message: 'Access session status',
            data: active
              ? {
                  active: true,
                  createdAtMs: session.createdAtMs,
                  expiresAtMs: session.expiresAtMs,
                }
              : { active: false },
          }),
        );
      } catch {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ statusCode: 503, message: 'Service Unavailable' }));
      }
    });
    return;
  }

  res.writeHead(404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ statusCode: 404, message: 'Not Found' }));
});

server.listen(port, '0.0.0.0', () => {
  console.log(`HG64 auth session stub listening on ${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    server.close();
    await redis.quit().catch(() => {});
    process.exit(0);
  });
}
