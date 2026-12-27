import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
try {
  const [container] = JSON.parse(execFileSync('docker', ['inspect', 'handy-go-backend-order-service-1'], { encoding: 'utf8' }));
  const environment = Object.fromEntries(container.Config.Env.map(entry => {
    const separator = entry.indexOf('=');
    return [entry.slice(0, separator), entry.slice(separator + 1)];
  }));
  if (environment.NODE_ENV !== 'development') throw new Error('Requires the development stack');
  // Re-running after recreation keeps the original TLS upstream separately.
  const original = new URL(environment.RABBITMQ_UPSTREAM_URL ?? environment.RABBITMQ_URL);
  if (original.protocol !== 'amqps:') throw new Error('Requires the original TLS broker URL');
  const proxy = new URL(original);
  proxy.protocol = 'amqp:';
  proxy.hostname = 'amqproxy';
  proxy.port = '5673';
  const override = resolve(root, 'docker-compose.amqproxy.yml');
  const files = [...new Set([
    ...container.Config.Labels['com.docker.compose.project.config_files'].split(','), override,
  ])];
  const args = process.argv.slice(2);
  const command = args.length ? args : ['up', '-d', '--no-build'];
  const result = spawnSync('docker', ['compose', ...files.flatMap(file => ['-f', file]), ...command], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      RABBITMQ_PROXY_URL: proxy.toString(),
      AMQPROXY_UPSTREAM_URL: `${original.protocol}//${original.hostname}:${original.port || '5671'}`,
      RABBITMQ_UPSTREAM_URL: original.toString(),
    },
  });
  process.exitCode = result.status ?? 1;
} catch {
  // Never print Docker inspect/environment contents or credential-bearing URLs.
  console.error('Local AMQProxy setup failed. Verify the running development Order container and original TLS broker configuration.');
  process.exitCode = 1;
}
