"""Validate actual Compose profile resolution with example data, never production secrets."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PROD = ROOT / 'deploy/production'
sys.path.insert(0, str(PROD))
from host import Host

registry = json.loads((PROD / 'services.json').read_text())['services']
example = dict(line.split('=', 1) for line in (PROD / 'env/production.env.example').read_text(encoding='utf-8').splitlines()
               if line and not line.startswith('#'))
env = {**os.environ, 'APP_IMAGE': 'ghcr.io/example/backend@sha256:' + 'a' * 64,
       'NGINX_IMAGE': 'nginx@sha256:' + 'b' * 64,
       'PRIVATE_IP': '10.77.0.1', 'COMPOSE_PROFILES': ''}
command = ['docker', 'compose', '--env-file', '/dev/null', '-f', str(PROD / 'compose.production.yml')]


def isolated_env(directory, role, values):
    host = Host.__new__(Host)
    host.bundle = Path(directory) / role
    host.bundle.mkdir()
    host.names = [name for name, item in registry.items() if item['host'] == role and item['deploy']]
    host.manifest = {'services': registry}
    (host.bundle / 'compose.production.yml').write_bytes((PROD / 'compose.production.yml').read_bytes())
    (host.bundle / 'shared.env').write_text(''.join(f'{key}={value}\n' for key, value in values.items()))
    host._prepare_isolated_env_files()
    env['SERVICE_ENV_DIR'] = str(host.bundle / 'service-envs')


with tempfile.TemporaryDirectory(prefix='handygo-compose-') as temporary:
    for role in ('vps1', 'vps2', 'vps3', 'vps4'):
        isolated_env(temporary, role, example)
        env['PRIVATE_IP'] = {'vps1': '10.77.0.1', 'vps2': '10.77.0.2', 'vps3': '10.77.0.3', 'vps4': '10.77.0.4'}[role]
        output = subprocess.check_output([*command, '--profile', role, 'config', '--format', 'json'], env=env, text=True)
        services = json.loads(output)['services']
        expected = {n for n, item in registry.items() if item['host'] == role and item['deploy']}
        if role == 'vps1':
            expected.add('nginx')
        assert set(services) == expected, (role, set(services), expected)
        for name in expected - {'nginx'}:
            assert services[name]['environment']['NODE_ENV'] == 'production'
            assert services[name]['environment']['SMTP_FROM'] == example['SMTP_FROM']
            assert services[name]['environment']['PORT'] == str(registry[name]['port'])
            owner = registry[name]['migration']
            runtime_keys = {'DATABASE_URL_' + owner.upper().replace('-', '_')} if owner else set()
            assert {key for key in services[name]['environment'] if key.startswith(('DATABASE_URL', 'DIRECT_URL'))} == runtime_keys
        if role == 'vps1':
            gateway_env = services['api-gateway']['environment']
            assert gateway_env['AUTH_SERVICE_URL'] == 'http://auth-service:3001'
            assert gateway_env['USER_TRUST_SERVICE_URL'] == 'http://user-trust-service:3002'
            assert gateway_env['NOTIFICATION_SERVICE_URL'] == 'http://notification-service:3008'
        elif role == 'vps4':
            message_env = services['message-service']['environment']
            assert message_env['AUTH_SERVICE_URL'] == 'http://10.77.0.1:3001'
            assert message_env['USER_TRUST_SERVICE_URL'] == 'http://10.77.0.1:3002'
            assert message_env['NOTIFICATION_SERVICE_URL'] == 'http://10.77.0.1:3008'
        for name in expected - {'nginx'}:
            if role == 'vps1' and not registry[name].get('wireguard_http'):
                assert 'ports' not in services[name]
            else:
                port = services[name]['ports'][0]
                assert port['host_ip'] == env['PRIVATE_IP']
                assert port['target'] == registry[name]['port']
                assert port['published'] == str(registry[name]['port'])
        for name in expected:
            assert int(services[name]['memswap_limit']) == 2 * int(services[name]['mem_limit'])
        print(f'{role}: exact service set and service-specific raw ENV resolved correctly')

# A raw ENV snapshot may omit all optional settings. Compose must neither require
# them nor inject empty overrides that mask application defaults.
required_keys = ('NODE_ENV', 'DATABASE_URL_AUTH', 'DATABASE_URL_USER_TRUST',
                 'DATABASE_URL_CATALOG', 'DATABASE_URL_ORDER', 'DATABASE_URL_BIDDING',
                 'DATABASE_URL_MATCHING', 'DATABASE_URL_PAYMENT', 'DATABASE_URL_WALLET',
                 'DATABASE_URL_TRACKING', 'DATABASE_URL_NOTIFICATION', 'DATABASE_URL_MESSAGE',
                 'RABBITMQ_URL', 'REDIS_URL', 'OTP_SECRET',
                 'INTERNAL_SERVICE_SECRET', 'JWT_PUBLIC_KEY', 'JWT_PRIVATE_KEY',
                 'SMTP_USER', 'SMTP_PASS', 'CLOUDINARY_CLOUD_NAME',
                 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET')
with tempfile.TemporaryDirectory(prefix='handygo-compose-') as temporary:
    for role in ('vps1', 'vps2', 'vps3', 'vps4'):
        isolated_env(temporary, role, {key: example[key] for key in required_keys})
        env['PRIVATE_IP'] = {'vps1': '10.77.0.1', 'vps2': '10.77.0.2', 'vps3': '10.77.0.3', 'vps4': '10.77.0.4'}[role]
        output = subprocess.check_output([*command, '--profile', role, 'config', '--format', 'json'], env=env, text=True)
        services = json.loads(output)['services']
        same_host_overrides = {
            ('vps1', 'api-gateway'): {
                'AUTH_SERVICE_URL': 'http://auth-service:3001',
                'USER_TRUST_SERVICE_URL': 'http://user-trust-service:3002',
                'NOTIFICATION_SERVICE_URL': 'http://notification-service:3008',
            },
            ('vps1', 'user-trust-service'): {
                'AUTH_SERVICE_URL': 'http://auth-service:3001',
            },
            ('vps2', 'order-service'): {
                'BIDDING_SERVICE_URL': 'http://bidding-service:3005',
                'MATCHING_SERVICE_URL': 'http://matching-service:3006',
            },
            ('vps2', 'bidding-service'): {
                'ORDER_SERVICE_URL': 'http://order-service:3004',
            },
            ('vps3', 'payment-service'): {
                'WALLET_SERVICE_URL': 'http://wallet-service:3009',
            },
        }
        for name, service in services.items():
            if name == 'nginx':
                continue
            overrides = same_host_overrides.get((role, name), {})
            owner = registry[name]['migration']
            runtime_keys = {'DATABASE_URL_' + owner.upper().replace('-', '_')} if owner else set()
            common_keys = {key for key in required_keys if not key.startswith('DATABASE_URL_')}
            assert set(service['environment']) == common_keys | runtime_keys | {'PORT', 'NODE_OPTIONS'} | set(overrides)
            for key, expected_url in overrides.items():
                assert service['environment'][key] == expected_url
        print(f'{role}: Compose resolves with every optional ENV absent')
    # Infrastructure interpolation remains mandatory.
    env['SERVICE_ENV_DIR'] = str(Path(temporary) / 'vps1/service-envs')
    for required in ('APP_IMAGE', 'SERVICE_ENV_DIR', 'PRIVATE_IP', 'NGINX_IMAGE'):
        missing = {key: value for key, value in env.items() if key != required}
        result = subprocess.run([*command, '--profile', 'vps1', 'config', '--quiet'],
                                env=missing, capture_output=True, text=True)
        assert result.returncode != 0, f'{required} must remain required'
