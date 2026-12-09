import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkEnv } from '../env-preflight.mjs';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const env = {
  JWT_PRIVATE_KEY: `base64:${Buffer.from(keys.privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64')}`,
  JWT_PUBLIC_KEY: `base64:${Buffer.from(keys.publicKey.export({ type: 'spki', format: 'pem' })).toString('base64')}`,
  DATABASE_URL_AUTH: 'postgresql://auth:private-value@auth-db/handygo_auth?schema=auth_service',
  DATABASE_URL_USER_TRUST: 'postgresql://trust:private-value@trust-db/handygo_user_trust?schema=user_trust_service',
  DATABASE_URL_NOTIFICATION: 'postgresql://notif:private-value@notif-db/handygo_notification?schema=notification_service',
  DATABASE_URL_ORDER: 'postgresql://order:private-value@order-db/handygo_order?schema=order_service',
  DATABASE_URL_BIDDING: 'postgresql://bidding:private-value@bidding-db/handygo_bidding?schema=bidding_service',
  DATABASE_URL_MATCHING: 'postgresql://matching:private-value@matching-db/handygo_matching?schema=matching_service',
  DATABASE_URL_TRACKING: 'postgresql://tracking:private-value@tracking-db/handygo_tracking?schema=tracking_service',
  DATABASE_URL_WALLET: 'postgresql://wallet:private-value@wallet-db/handygo_wallet?schema=wallet_service',
  DATABASE_URL_CATALOG: 'postgresql://catalog:private-value@catalog-db/handygo_catalog?schema=catalog_service',
  DATABASE_URL_PAYMENT: 'postgresql://payment:private-value@payment-db/handygo_payment?schema=payment_service',
  REDIS_URL: 'rediss://fixture:private-value@redis',
  RABBITMQ_URL: 'amqps://fixture:private-value@broker',
  NODE_ENV: 'production', USER_TRUST_SERVICE_URL: 'http://10.77.0.1:3002',
  SMTP_USER: 'fixture@example.com', SMTP_PASS: 'private-value',
};
const messageEnv = {
  ...env,
  DATABASE_URL_MESSAGE: 'postgresql://message:private-value@message-db/message',
  MESSAGE_CURSOR_SECRET: 'c'.repeat(48),
  INTERNAL_SERVICE_SECRET: 'i'.repeat(48),
  BIDDING_SERVICE_URL: 'http://10.77.0.2:3005',
  ORDER_SERVICE_URL: 'http://10.77.0.2:3004',
  AUTH_SERVICE_URL: 'http://10.77.0.1:3001',
  MEDIA_SERVICE_URL: 'http://10.77.0.1:3000',
};

function fixture(failing, overprivilegedSchema) {
  const calls = [];
  const check = name => {
    calls.push(name);
    if (name === failing) throw new Error(`private-value ${env.DATABASE_URL_AUTH}`);
  };
  const modules = {
    pg: { Client: class {
      constructor(options) { calls.push(['database', options.connectionString]); }
      on() {}
      async connect() { check('postgres-connect'); }
      async query(sql, [schema] = []) {
        if (sql === 'SELECT 1') return check('postgres-query');
        assert.match(sql, /COALESCE\(has_schema_privilege\(current_user, to_regnamespace\(\$1\)::oid, 'CREATE'\), false\)/);
        check('role-query');
        calls.push(['postgres-role-check', schema]);
        return { rows: [{ restricted: schema !== overprivilegedSchema }] };
      }
      async end() { calls.push('postgres-close'); }
    } },
    ioredis: class {
      on() {}
      async connect() { check('redis-connect'); }
      async ping() { check('redis-ping'); return 'PONG'; }
      disconnect() { calls.push('redis-close'); }
    },
    amqplib: { async connect() {
      check('rabbit-connect');
      return { on() {}, async close() { calls.push('rabbit-close'); } };
    } },
    nodemailer: { createTransport(options) {
      calls.push(['smtp-options', options]);
      return {
        async verify() { check('smtp-verify'); },
        close() { calls.push('smtp-close'); },
        sendMail() { assert.fail('Preflight must never send mail'); },
      };
    } },
  };
  return { calls, load: async name => ({ default: modules[name] }) };
}

test('valid candidate authenticates dependencies without business writes or email', async () => {
  const { calls, load } = fixture();
  await checkEnv('vps1', env, load, () => {});
  for (const name of ['postgres-query', 'redis-ping', 'rabbit-close', 'smtp-verify', 'smtp-close']) {
    assert.ok(calls.includes(name), name);
  }
});

test('VPS4 validates its explicit Message database and shared dependencies', async () => {
  const { calls, load } = fixture();
  await checkEnv('vps4', messageEnv, load, () => {});
  assert.deepEqual(calls.filter(call => Array.isArray(call) && call[0] === 'database'), [
    ['database', messageEnv.DATABASE_URL_MESSAGE],
  ]);
  assert.ok(calls.includes('redis-ping'));
  assert.ok(calls.includes('rabbit-connect'));
  assert.ok(!calls.includes('smtp-verify'));
});

for (const [failure, finding] of [[undefined, 'has CREATE or elevated privileges'], ['role-query', 'could not be assessed']]) {
  test(`VPS4 warns and continues when the Message runtime role ${finding}`, async () => {
    const { calls, load } = fixture(failure, 'message');
    const messages = [];
    await checkEnv('vps4', messageEnv, load, line => messages.push(line));
    assert.deepEqual(messages, [
      `Security warning: PostgreSQL runtime role for DATABASE_URL_MESSAGE ${finding}. Use a least-privilege runtime role where possible.`,
      'Candidate ENV dependency checks passed for vps4',
    ]);
    for (const probe of ['postgres-query', 'postgres-close', 'redis-ping', 'rabbit-close']) {
      assert.ok(calls.includes(probe), probe);
    }
  });
}

for (const [invalid, url] of [
  ['PostgreSQL URL', 'https://message-db/message'],
  ['service schema', `${messageEnv.DATABASE_URL_MESSAGE}?schema=auth_service`],
]) {
  test(`VPS4 rejects an invalid ${invalid} before connecting`, async () => {
    const { calls, load } = fixture();
    await assert.rejects(checkEnv('vps4', { ...messageEnv, DATABASE_URL_MESSAGE: url }, load, () => {}));
    assert.equal(calls.length, 0);
  });
}

test('VPS4 does not fall back to the shared database URL', async () => {
  const { calls, load } = fixture();
  const { DATABASE_URL_MESSAGE, ...withoutMessageDatabase } = messageEnv;
  await assert.rejects(checkEnv('vps4', withoutMessageDatabase, load, () => {}), /Message Service configuration/);
  assert.equal(calls.length, 0);
});

test('VPS4 rejects missing Message Service configuration without revealing values', async () => {
  const { load } = fixture();
  for (const key of ['MESSAGE_CURSOR_SECRET', 'INTERNAL_SERVICE_SECRET', 'JWT_PUBLIC_KEY',
    'RABBITMQ_URL', 'BIDDING_SERVICE_URL', 'ORDER_SERVICE_URL', 'AUTH_SERVICE_URL', 'MEDIA_SERVICE_URL']) {
    const invalid = { ...messageEnv };
    delete invalid[key];
    await assert.rejects(checkEnv('vps4', invalid, load, () => {}), error => {
      assert.match(error.message, /Message Service configuration/);
      assert.ok(!error.message.includes('private-value'));
      return true;
    }, key);
  }
});

for (const [failure, expected] of [
  ['postgres-connect', 'PostgreSQL'],
  ['postgres-query', 'PostgreSQL'],
  ['rabbit-connect', 'RabbitMQ'],
  ['redis-ping', 'Redis'],
]) {
  test(`VPS4 ${failure} failure rejects before release with sanitized diagnostics`, async () => {
    const { calls, load } = fixture(failure, 'message');
    await assert.rejects(checkEnv('vps4', messageEnv, load, () => {}), error => {
      assert.match(error.message, new RegExp(expected));
      assert.ok(!error.message.includes('private-value'));
      assert.ok(!error.message.includes('postgresql:'));
      return true;
    });
    assert.ok(!calls.includes('smtp-verify'));
  });
}

for (const [failure, expected, closed] of [
  ['postgres-connect', 'PostgreSQL', 'postgres-close'],
  ['postgres-query', 'PostgreSQL', 'postgres-close'],
  ['redis-connect', 'Redis', 'redis-close'],
  ['redis-ping', 'Redis', 'redis-close'],
  ['rabbit-connect', 'RabbitMQ', null],
  ['smtp-verify', 'SMTP', 'smtp-close'],
]) {
  test(`${failure} rejects candidate without disclosing credentials`, async () => {
    const { calls, load } = fixture(failure);
    await assert.rejects(checkEnv('vps1', env, load, () => {}), error => {
      assert.match(error.message, new RegExp(expected));
      assert.ok(!error.message.includes('private-value'));
      assert.ok(!error.message.includes('postgresql:'));
      return true;
    });
    if (closed) assert.ok(calls.includes(closed));
  });
}

test('cross-VPS User Trust calls require the VPS1 WireGuard IP', async () => {
  const { calls, load } = fixture();
  await assert.rejects(checkEnv('vps2', { ...env, USER_TRUST_SERVICE_URL: 'http://user-trust-service:3002' }, load, () => {}), /service endpoint configuration/);
  assert.equal(calls.length, 0);
  await checkEnv('vps2', env, load, () => {});
});

test('mismatched signing keys fail before dependency connections', async () => {
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const { calls, load } = fixture();
  await assert.rejects(checkEnv('vps1', {
    ...env, JWT_PUBLIC_KEY: other.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  }, load, () => {}), /JWT key pair/);
  assert.equal(calls.length, 0);
});

test('host database overrides are checked once and SMTP runs only on VPS1', async () => {
  const { calls, load } = fixture();
  await assert.rejects(checkEnv('vps2', {
    ...env,
    DATABASE_URL_ORDER: 'postgresql://order/app?schema=order_service',
    DATABASE_URL_BIDDING: 'postgresql://order/app?schema=order_service',
  }, load, () => {}), /database configuration/);
  assert.equal(calls.length, 0);

  const calls2 = fixture();
  await checkEnv('vps2', {
    ...env,
    DATABASE_URL_ORDER: 'postgresql://order:private-value@order-db/app',
    DATABASE_URL_BIDDING: 'postgresql://order:private-value@order-db/app',
    DATABASE_URL_MATCHING: 'postgresql://matching:private-value@matching-db/app',
    DATABASE_URL_TRACKING: 'postgresql://tracking:private-value@tracking-db/app',
  }, calls2.load, () => {});
  assert.deepEqual(calls2.calls.filter(call => Array.isArray(call) && call[0] === 'database'), [
    ['database', 'postgresql://order:private-value@order-db/app'],
    ['database', 'postgresql://matching:private-value@matching-db/app'],
    ['database', 'postgresql://tracking:private-value@tracking-db/app'],
  ]);
  assert.deepEqual(calls2.calls.filter(call => Array.isArray(call) && call[0] === 'postgres-role-check'), [
    ['postgres-role-check', 'order_service'],
    ['postgres-role-check', 'bidding_service'],
    ['postgres-role-check', 'matching_service'],
    ['postgres-role-check', 'tracking_service'],
  ]);
  assert.ok(!calls2.calls.includes('smtp-verify'));
});

for (const blank of [undefined, '', '   ']) {
  test(`missing or blank host database URL is rejected without shared DATABASE_URL fallback: ${JSON.stringify(blank)}`, async () => {
    const { calls, load } = fixture();
    await assert.rejects(
      checkEnv('vps1', {
        ...env,
        DATABASE_URL: 'postgresql://shared:private-value@shared/app',
        DATABASE_URL_AUTH: blank,
      }, load, () => {}),
      /database configuration/,
    );
    assert.ok(!calls.some(call => Array.isArray(call) && call[0] === 'database' && call[1].includes('shared')));
  });
}

test('blank SMTP defaults are unset while per-service DB URLs are verified', async () => {
  const { calls, load } = fixture();
  await checkEnv('vps1', { ...env, SMTP_HOST: '', SMTP_PORT: '   ' }, load, () => {});
  assert.deepEqual(calls.filter(call => Array.isArray(call) && call[0] === 'database'), [
    ['database', env.DATABASE_URL_AUTH],
    ['database', env.DATABASE_URL_USER_TRUST],
    ['database', env.DATABASE_URL_NOTIFICATION],
  ]);
  const options = calls.find(call => Array.isArray(call) && call[0] === 'smtp-options')[1];
  assert.equal(options.host, 'smtp.gmail.com');
  assert.equal(options.port, 465);
});

for (const role of ['vps2', 'vps3']) {
  test(`${role} retains shared dependency checks and rejects dependency failure`, async () => {
    const healthy = fixture();
    await checkEnv(role, env, healthy.load, () => {});
    for (const probe of ['postgres-query', 'redis-ping', 'rabbit-connect']) {
      assert.ok(healthy.calls.includes(probe));
      const failing = fixture(probe);
      await assert.rejects(checkEnv(role, env, failing.load, () => {}));
    }
    assert.ok(!healthy.calls.includes('smtp-verify'));
  });
}

const pgFixtureUrl = `data:text/javascript,${encodeURIComponent(`
  export default { Client: class {
    on() {}
    async connect() {
      if (process.env.DB_PROBE_FIXTURE === 'connect') throw new Error('private-value');
    }
    async query(sql, params) {
      if (params?.[0] === 'message' && sql.includes('pg_catalog.pg_roles')) {
        if (process.env.DB_PROBE_FIXTURE === 'catalog') throw new Error('private-value');
        return { rows: [{ restricted: process.env.DB_PROBE_FIXTURE === 'restricted' }] };
      }
      if (sql !== 'SELECT 1 FROM message.conversations LIMIT 1') throw new Error('Unexpected query');
      if (process.env.DB_PROBE_FIXTURE === 'table') throw new Error('private-value');
      console.log('Application table was read');
    }
    async end() {}
  } };
`)}`;
const verifySetupUrl = `data:text/javascript,${encodeURIComponent(`
  import { registerHooks } from 'node:module';
  registerHooks({ resolve(specifier, context, next) {
    return specifier === 'pg' ? { url: ${JSON.stringify(pgFixtureUrl)}, shortCircuit: true } : next(specifier, context);
  } });
  globalThis.fetch = async () => new Response(null, { status: 200 });
`)}`;

for (const [scenario, warning, failure] of [
  ['restricted'],
  ['elevated', 'has CREATE or elevated privileges'],
  ['catalog', 'could not be assessed'],
  ['connect', undefined, 'PostgreSQL connection'],
  ['table', 'has CREATE or elevated privileges', 'PostgreSQL application table read'],
]) {
  test(`Message post-recreate verifier handles ${scenario} database probe`, () => {
    const result = spawnSync(process.execPath, [
      '--import', verifySetupUrl, fileURLToPath(new URL('../verify.mjs', import.meta.url)), 'message-service',
    ], {
      env: { PORT: '3009', DATABASE_URL_MESSAGE: messageEnv.DATABASE_URL_MESSAGE, DB_PROBE_FIXTURE: scenario },
      encoding: 'utf8', timeout: 5000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, failure ? 1 : 0, result.stderr);
    if (warning) assert.ok(result.stderr.includes(`Security warning: PostgreSQL runtime role for message-service ${warning}`));
    else assert.doesNotMatch(result.stderr, /Security warning/);
    assert.doesNotMatch(result.stdout + result.stderr, /private-value|postgresql:\/\//);
    if (failure) assert.ok(result.stderr.includes(`Verification failed for message-service: ${failure}`));
    else assert.match(result.stdout, /Application table was read\nVerified message-service/);
  });
}

const hg99PgFixtureUrl = `data:text/javascript,${encodeURIComponent(`
  export default { Client: class {
    on() {}
    async connect() {}
    async query(sql, params) {
      if (sql.includes('pg_catalog.pg_roles') && params?.[0]) {
        return { rows: [{ restricted: true }] };
      }
      if (process.env.DB_FAIL_SQL && sql === process.env.DB_FAIL_SQL) {
        throw new Error('permission denied: private-value postgresql://secret@db/app');
      }
      console.log('PROBED:' + sql);
    }
    async end() {}
  } };
`)}`;
const hg99VerifySetupUrl = `data:text/javascript,${encodeURIComponent(`
  import { registerHooks } from 'node:module';
  registerHooks({ resolve(specifier, context, next) {
    return specifier === 'pg' ? { url: ${JSON.stringify(hg99PgFixtureUrl)}, shortCircuit: true } : next(specifier, context);
  } });
  globalThis.fetch = async () => new Response(null, { status: 200 });
`)}`;

for (const { service, port, dbEnvKey, dbUrl, expectedQueries, failQueries } of [
  {
    service: 'order-service',
    port: '3004',
    dbEnvKey: 'DATABASE_URL_ORDER',
    dbUrl: env.DATABASE_URL_ORDER,
    expectedQueries: [
      'SELECT 1 FROM order_service.service_requests LIMIT 1',
      'SELECT 1 FROM order_service.order_extra_costs LIMIT 1',
      'SELECT 1 FROM order_service.order_settlement_claim_tombstones LIMIT 1',
    ],
    failQueries: [
      'SELECT 1 FROM order_service.order_extra_costs LIMIT 1',
      'SELECT 1 FROM order_service.order_settlement_claim_tombstones LIMIT 1',
    ],
  },
  {
    service: 'payment-service',
    port: '3007',
    dbEnvKey: 'DATABASE_URL_PAYMENT',
    dbUrl: env.DATABASE_URL_PAYMENT,
    expectedQueries: [
      'SELECT 1 FROM payment_service.payments LIMIT 1',
      'SELECT 1 FROM payment_service.payment_extra_charges LIMIT 1',
    ],
    failQueries: [
      'SELECT 1 FROM payment_service.payment_extra_charges LIMIT 1',
    ],
  },
]) {
  test(`${service} post-deploy verifier probes all required HG-99 tables read-only`, () => {
    const result = spawnSync(process.execPath, [
      '--import', hg99VerifySetupUrl, fileURLToPath(new URL('../verify.mjs', import.meta.url)), service,
    ], {
      env: { PORT: port, [dbEnvKey]: dbUrl },
      encoding: 'utf8', timeout: 5000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const probed = result.stdout
      .split('\n')
      .filter(line => line.startsWith('PROBED:'))
      .map(line => line.slice('PROBED:'.length));
    assert.deepEqual(probed, expectedQueries);
    assert.match(result.stdout, new RegExp(`Verified ${service}`));
    assert.doesNotMatch(result.stdout + result.stderr, /private-value|postgresql:\/\//);
  });

  for (const failSql of failQueries) {
    test(`${service} post-deploy verifier fails closed without leaking credentials when "${failSql}" fails`, () => {
      const result = spawnSync(process.execPath, [
        '--import', hg99VerifySetupUrl, fileURLToPath(new URL('../verify.mjs', import.meta.url)), service,
      ], {
        env: { PORT: port, [dbEnvKey]: dbUrl, DB_FAIL_SQL: failSql },
        encoding: 'utf8', timeout: 5000,
      });
      assert.ifError(result.error);
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes(`Verification failed for ${service}: PostgreSQL application table read`));
      assert.doesNotMatch(result.stdout + result.stderr, /private-value|postgresql:\/\//);
    });
  }
}
