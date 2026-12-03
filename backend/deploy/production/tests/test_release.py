"""Failure-path tests: multi-host deployments are compensating operations, not atomic."""
import argparse
import base64
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import shlex
import tempfile
import sys
import tarfile
import unittest
import zlib
from unittest.mock import Mock, patch

PROD = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROD))


def load(name):
    spec = importlib.util.spec_from_file_location(name, PROD / f'{name}.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


host = load('host')
coordinator = load('orchestrate')
release_log = sys.modules['release_log']
RELEASE = 'prod-20261016-100-a1'
OLD = 'prod-20261015-99-a1'


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def test_env_rejects_duplicate_and_quoted_values(self):
        path = self.root / 'shared.env'
        for text in ('FOO=a\nFOO=b\n', 'FOO="secret"\n', 'FOO=REPLACE_SECRET\n'):
            path.write_text(text)
            with self.assertRaises(ValueError):
                host.validate_env(path)

    def test_env_requires_per_service_database_urls_and_rejects_global_database_url(self):
        values = {
            'NODE_ENV': 'production',
            'RABBITMQ_URL': 'amqps://broker.example.com/vhost',
            'REDIS_URL': 'rediss://cache.example.com',
            'OTP_SECRET': 'a' * 32,
            'INTERNAL_SERVICE_SECRET': 'b' * 32,
            'JWT_PUBLIC_KEY': 'base64:test-public-key',
            'JWT_PRIVATE_KEY': 'base64:test-private-key',
            'SMTP_USER': 'test@example.com',
            'SMTP_PASS': 'test-password',
            'CLOUDINARY_CLOUD_NAME': 'test-cloud',
            'CLOUDINARY_API_KEY': 'test-api-key',
            'CLOUDINARY_API_SECRET': 'test-api-secret',
        }
        for services in host.MIGRATIONS.values():
            for service in services:
                suffix = service.upper().replace('-', '_')
                schema = 'message' if service == 'message' else f"{service.replace('-', '_')}_service"
                values[f'DATABASE_URL_{suffix}'] = (
                    f'postgresql://user:password@db.example.com/handygo_{service}?schema={schema}&sslmode=verify-full'
                )
        path = self.root / 'shared.env'
        optional = tuple('DIRECT_URL_' + service.upper().replace('-', '_') for services in host.MIGRATIONS.values() for service in services) + ('FIREBASE_SA_BASE64', 'GOOGLE_APPLICATION_CREDENTIALS', 'CLOUDINARY_VIDEO_CHUNK_SIZE_MB', 'NOTIFICATION_EVENT_QUEUE', 'AI_SERVICE_TIMEOUT_MS')
        for overrides in ({}, dict.fromkeys(optional, ''), dict.fromkeys(optional, '   '), {'DIRECT_URL_AUTH': values['DATABASE_URL_AUTH']}):
            with self.subTest(overrides=overrides):
                expected = {**values, **overrides}
                path.write_text(''.join(f'{key}={value}\n' for key, value in expected.items()))
                self.assertEqual(host.validate_env(path), expected)

        for required in ('DATABASE_URL_AUTH', 'DATABASE_URL_ORDER', 'SMTP_USER'):
            for replacement in (None, '', '   '):
                with self.subTest(required=required, replacement=replacement):
                    invalid = {**values}
                    if replacement is None:
                        invalid.pop(required)
                    else:
                        invalid[required] = replacement
                    path.write_text(''.join(f'{key}={value}\n' for key, value in invalid.items()))
                    with self.assertRaises(ValueError):
                        host.validate_env(path)

        path.write_text(''.join(f'{key}={value}\n' for key, value in {**values, 'DATABASE_URL': values['DATABASE_URL_AUTH']}.items()))
        with self.assertRaisesRegex(ValueError, 'Global DATABASE_URL'):
            host.validate_env(path)

        path.write_text(''.join(f'{key}={value}\n' for key, value in {**values, 'DATABASE_URL_AUTH': 'postgresql://user:pw@db/handygo_auth?schema=wallet_service'}.items()))
        with self.assertRaisesRegex(ValueError, 'invalid schema'):
            host.validate_env(path)

    def test_host_isolates_database_credentials_per_runtime_container_and_migration(self):
        bundle = self.root / 'releases' / RELEASE
        bundle.mkdir(parents=True)
        shared = (PROD / 'env/production.env.example').read_text().replace('REPLACE_', 'fixture-secret-at-least-thirty-two-characters-')
        shared += '\nDIRECT_URL_AUTH=postgresql://auth_ddl:ddl_pw@direct-auth/handygo_auth?schema=auth_service\n'
        (bundle / 'shared.env').write_text(shared)
        (bundle / 'compose.production.yml').write_bytes((PROD / 'compose.production.yml').read_bytes())
        host.write(self.root / 'host.json', {'role': 'vps1', 'private_ip': '10.77.0.1'})
        host.write(bundle / 'manifest.json', {
            'schema_version': 1,
            'release_id': RELEASE,
            'hosts': {'vps1': ['api-gateway', 'auth-service', 'user-trust-service', 'notification-service']},
            'app_image': 'ghcr.io/example/backend@sha256:' + 'a' * 64,
            'migration_image': 'ghcr.io/example/backend@sha256:' + 'b' * 64,
            'nginx_image': 'nginx@sha256:' + 'c' * 64,
        })
        with patch.object(host, 'ROOT', self.root):
            obj = host.Host('vps1', RELEASE)
            obj._prepare_isolated_env_files()
            gateway_env = (bundle / 'service-envs/api-gateway.env').read_text()
            self.assertNotIn('DATABASE_URL', gateway_env)
            self.assertNotIn('DIRECT_URL', gateway_env)
            auth_env = (bundle / 'service-envs/auth-service.env').read_text()
            self.assertIn('DATABASE_URL_AUTH=', auth_env)
            self.assertNotIn('DATABASE_URL_USER_TRUST=', auth_env)
            self.assertNotIn('DATABASE_URL_ORDER=', auth_env)
            self.assertNotIn('DIRECT_URL_AUTH=', auth_env)
            mig_env = obj._migration_env_file('auth').read_text()
            self.assertIn('DIRECT_URL_AUTH=', mig_env)
            self.assertNotIn('DATABASE_URL_AUTH=', mig_env)
            self.assertNotIn('DATABASE_URL_ORDER=', mig_env)
            self.assertNotIn('SMTP_PASS=', mig_env)
            user_trust_mig_env = obj._migration_env_file('user-trust').read_text().splitlines()
            self.assertEqual([line.partition('=')[0] for line in user_trust_mig_env],
                             ['NODE_ENV', 'DATABASE_URL_USER_TRUST'])

    def make_coordinator(self, failure=None, unreachable=False, bootstrap=False):
        obj = coordinator.Coordinator.__new__(coordinator.Coordinator)
        obj.args = argparse.Namespace(rollback_release='', run_migrations=False, domain='api.example.com')
        obj.transaction = obj.target = RELEASE
        obj.output = self.root / 'output'
        obj.journal = {'hosts': {}, 'rollback': {}, 'status': 'PREPARING'}
        manifest = {'migration_hash': 'same', 'domain': 'api.example.com', 'rollback_compatible': True}
        states = {r: {'stable': None if bootstrap else {'release_id': OLD}, 'pending': None,
                      'manifests': {OLD: manifest, RELEASE: manifest}} for r in coordinator.ROLES}
        obj.cluster_lock = contextlib.nullcontext
        obj.inspect_cluster = Mock(side_effect=lambda: states)
        obj.bundle = Mock(return_value=(manifest, b'archive'))
        obj.ssh_run = Mock(return_value=b'')
        obj.executor = Mock(return_value={})
        obj.public_smoke = Mock()
        calls = []

        def remote(role, action, target=None, **kwargs):
            calls.append((role, action, target))
            if (role, action) == failure:
                if action == 'apply':
                    states[role]['pending'].update(touched=True, phase='APPLYING')
                raise RuntimeError('Injected failure')
            if action == 'restore' and unreachable and role == 'vps2':
                raise RuntimeError('Unreachable')
            state = states[role]
            if action == 'begin':
                state['pending'] = {'transaction': RELEASE, 'target': RELEASE, 'previous': state['stable'], 'touched': False, 'phase': 'SNAPSHOT'}
                result = {'previous': None if bootstrap else {'release_id': OLD},
                          'previous_manifest': manifest, 'migration_hash': 'same'}
            elif action == 'restore':
                state['stable'] = None if bootstrap else {'release_id': OLD}
                state['pending']['phase'] = 'RESTORED'
                result = {'rollback': 'NO_PREVIOUS_RELEASE' if bootstrap else 'RESTORED', 'release_id': OLD}
            else:
                result = {}
                if action == 'apply':
                    state['pending'].update(touched=True, phase='VERIFIED')
                elif action == 'commit':
                    state['pending']['phase'] = 'COMMITTED'
                    state['stable'] = {'release_id': RELEASE}
                elif action == 'finish':
                    state['pending'] = None
            obj.journal['hosts'].setdefault(role, {})[action] = result
            return result

        obj.remote = remote
        return obj, calls

    def test_last_host_failure_restores_every_participant(self):
        obj, calls = self.make_coordinator(('vps1', 'apply'))
        with self.assertRaisesRegex(RuntimeError, 'FAILED_ROLLBACK_SUCCESS'):
            obj.execute()
        self.assertEqual({r for r, a, _ in calls if a == 'restore'}, set(coordinator.ROLES))
        self.assertEqual(sum(a == 'verify' and t == OLD for _, a, t in calls), len(coordinator.ROLES))
        self.assertFalse(any(a == 'commit' for _, a, _ in calls))

    def test_unreachable_host_never_reports_rollback_success_or_unlocks(self):
        obj, calls = self.make_coordinator(('vps1', 'apply'), unreachable=True)
        with self.assertRaisesRegex(RuntimeError, 'FAILED_NEEDS_INTERVENTION'):
            obj.execute()
        self.assertIn('Unreachable', obj.journal['recovery_error'])
        self.assertFalse(any(a == 'finish' for _, a, _ in calls))

    def test_first_deploy_does_not_invent_previous_release(self):
        obj, calls = self.make_coordinator(('vps1', 'apply'), bootstrap=True)
        with self.assertRaisesRegex(RuntimeError, 'FAILED_NEEDS_INTERVENTION'):
            obj.execute()
        self.assertIn('bootstrap', obj.journal['recovery_error'])

    def test_prepare_failure_never_applies_and_unlocks_untouched_hosts(self):
        obj, calls = self.make_coordinator(('vps1', 'prepare'), bootstrap=True)
        remote = obj.remote
        def untouched_restore(role, action, target=None, **kwargs):
            result = remote(role, action, target, **kwargs)
            if action == 'restore':
                result['rollback'] = 'NOT_NEEDED'
            return result
        obj.remote = untouched_restore
        with self.assertRaisesRegex(RuntimeError, 'FAILED_ROLLBACK_SUCCESS'):
            obj.execute()
        self.assertFalse(any(a == 'apply' for _, a, _ in calls))
        self.assertEqual({r for r, a, _ in calls if a == 'finish'}, set(coordinator.ROLES))

    def test_uncertain_begin_is_included_in_compensation(self):
        obj, calls = self.make_coordinator(('vps2', 'begin'))
        with self.assertRaises(RuntimeError):
            obj.execute()
        self.assertNotIn(('vps2', 'restore', None), calls)
        self.assertEqual(obj.journal['ownership']['vps2'], 'NO_JOURNAL')
        self.assertFalse(any(a == 'apply' for _, a, _ in calls))

    def test_staging_failure_does_not_require_transaction_recovery(self):
        obj, calls = self.make_coordinator()
        obj.executor.side_effect = RuntimeError('vps2: SSH failed')
        with self.assertRaisesRegex(RuntimeError, 'FAILED_BEFORE_ROLLOUT'):
            obj.execute()
        self.assertEqual(obj.journal['status'], 'FAILED_BEFORE_ROLLOUT')
        self.assertEqual(calls, [])

    def test_changed_migration_plan_requires_review_before_apply(self):
        obj, calls = self.make_coordinator()
        obj.bundle.return_value = ({'migration_hash': 'new-wallet-owner', 'domain': 'api.example.com'}, b'archive')
        with self.assertRaisesRegex(RuntimeError, 'FAILED_ROLLBACK_SUCCESS'):
            obj.execute()
        self.assertFalse(any(action == 'apply' for _, action, _ in calls))
        self.assertIn('run_migrations', obj.journal['error'])

    def test_bundle_ships_logging_helper_without_putting_env_in_artifacts(self):
        obj, _ = self.make_coordinator()
        env_path = self.root / 'shared.env'
        template = (PROD / 'env/production.env.example').read_text()
        env_path.write_text(template.replace('=false\n', '=true\n').replace('REPLACE_', 'fixture-secret-at-least-thirty-two-characters-')
                           .replace('SMTP_PASS=fixture-secret-at-least-thirty-two-characters-APP_PASSWORD',
                                    'SMTP_PASS=private-smtp-value'))
        evidence_path = self.root / 'evidence.json'
        evidence_path.write_text(json.dumps({'tree_sha': 'b' * 40}))
        obj.args = argparse.Namespace(commit='a' * 40, tree='b' * 40, evidence=str(evidence_path),
                                      domain='handygo.duyaivy.id.vn', env_file=str(env_path),
                                      app_image='ghcr.io/example/backend@sha256:' + 'c' * 64,
                                      migration_image='ghcr.io/example/backend@sha256:' + 'd' * 64,
                                      nginx_image='nginx@sha256:' + 'e' * 64,
                                      run_id=100, attempt=1, run_migrations=True)
        manifest, data = coordinator.Coordinator.bundle(obj)
        with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
            self.assertIn('release_log.py', archive.getnames())
            self.assertFalse(any(name.endswith(('.pem', '.key')) for name in archive.getnames()))
            self.assertEqual(archive.getmember('shared.env').mode, 0o600)
            # Host prepare normalizes only the two public Nginx configs on VPS1.
            self.assertEqual(archive.getmember('nginx/nginx.conf').mode, 0o600)
            self.assertEqual(archive.extractfile('shared.env').read(), env_path.read_bytes())
            nginx = archive.extractfile('nginx/handygo.conf').read().decode()
            self.assertEqual(nginx.count('server_name handygo.duyaivy.id.vn;'), 2)
            self.assertIn('return 301 https://handygo.duyaivy.id.vn$request_uri;', nginx)
            self.assertNotIn('API_DOMAIN', nginx)
        self.assertEqual(manifest['domain'], 'handygo.duyaivy.id.vn')
        migrations = sorted((PROD.parents[1] / 'apps').glob('*/prisma/migrations/**/migration.sql'))
        sql_only = b''.join(str(p.relative_to(PROD.parents[1])).encode() + b'\0' + p.read_bytes() for p in migrations)
        self.assertNotEqual(manifest['migration_hash'], coordinator.digest(sql_only))
        self.assertEqual(manifest['migration_hash'], coordinator.digest(
            sql_only + b'\0owners\0' + json.dumps(host.MIGRATIONS, sort_keys=True).encode()))
        self.assertIn('release_log.py', manifest['files'])
        self.assertNotIn('private-smtp-value', (obj.output / 'manifest.json').read_text())

    def test_commit_failure_restores_even_already_committed_hosts(self):
        obj, calls = self.make_coordinator(('vps1', 'commit'))
        with patch.object(coordinator.time, 'sleep'), self.assertRaisesRegex(RuntimeError, 'FAILED_ROLLBACK_SUCCESS'):
            obj.execute()
        self.assertIn(('vps3', 'commit', None), calls)
        self.assertIn(('vps3', 'restore', None), calls)

    def test_unlock_failure_does_not_start_another_rollout(self):
        obj, calls = self.make_coordinator(('vps1', 'finish'))
        with patch.object(coordinator.time, 'sleep'), self.assertRaisesRegex(RuntimeError, 'lock cleanup'):
            obj.execute()
        self.assertEqual(obj.journal['status'], 'STABLE')
        self.assertFalse(any(a == 'restore' for _, a, _ in calls))

    def test_host_cannot_steal_existing_transaction(self):
        obj = host.Host.__new__(host.Host)
        obj._prepare_isolated_env_files = Mock()
        obj.role, obj.release_id = 'vps1', RELEASE
        host.write(self.root / 'pending.json', {'transaction': OLD})
        with patch.object(host, 'ROOT', self.root), self.assertRaisesRegex(RuntimeError, 'Unfinished'):
            obj.begin(RELEASE)

    def test_first_deploy_partial_commit_is_preserved_for_bootstrap_recovery(self):
        obj = host.Host.__new__(host.Host)
        obj._prepare_isolated_env_files = Mock()
        obj.release_id, obj.names = RELEASE, ['catalog-service']
        obj.owner = Mock(return_value={'touched': True, 'previous': None, 'phase': 'COMMITTED'})
        obj.compose = Mock()
        host.write(self.root / 'stable.json', {'release_id': RELEASE})
        with patch.object(host, 'ROOT', self.root), self.assertRaisesRegex(RuntimeError, 'bootstrap'):
            obj.restore(RELEASE)
        self.assertEqual(host.read(self.root / 'stable.json'), {'release_id': RELEASE})
        obj.compose.assert_not_called()

    def test_command_error_is_visible_without_credentials(self):
        path = self.root / 'shared.env'
        path.write_text('DATABASE_URL=postgresql://alice:p%40ssword@db.example/app\nSMTP_PASS=smtp-private\n')
        output = io.StringIO()
        result = Mock(returncode=1, stdout='', stderr='Cannot connect postgresql://alice:p%40ssword@db.example/app p@ssword smtp-private')
        with patch.object(release_log, 'SECRETS', set()):
            release_log.load_secrets(path)
            with patch.object(host.subprocess, 'run', return_value=result), contextlib.redirect_stderr(output):
                with self.assertRaisesRegex(RuntimeError, 'exit 1'):
                    host.run(['docker', 'compose'], label='vps1 compose up auth-service')
        logs = output.getvalue()
        self.assertIn('Cannot connect', logs)
        self.assertIn('vps1 compose up auth-service', logs)
        for secret in ('alice', 'p%40ssword', 'p@ssword', 'smtp-private', 'db.example'):
            self.assertNotIn(secret, logs)

    def test_remote_output_cannot_inject_actions_commands(self):
        output = io.StringIO()
        with contextlib.redirect_stderr(output):
            release_log.emit('vps1', '\x1b[31mfailed\n::add-mask::hidden')
        self.assertIn('[vps1] failed', output.getvalue())
        self.assertNotIn('::add-mask::', output.getvalue())
        self.assertNotIn('\x1b', output.getvalue())

    def test_ssh_keeps_json_stdout_and_streams_stderr(self):
        obj = coordinator.Coordinator.__new__(coordinator.Coordinator)
        obj.ssh = ['ssh']
        obj.targets = {role: f'deploy@{role}.example.com' for role in coordinator.ROLES}
        obj.identities = {role: f'/tmp/handygo_{role}' for role in coordinator.ROLES}
        result = Mock(returncode=0, stdout=b'{"prepared": true}')
        for role in coordinator.ROLES:
            with self.subTest(role=role), patch.object(coordinator.subprocess, 'run', return_value=result) as run:
                self.assertEqual(obj.ssh_run(role, 'remote', label='prepare'), result.stdout)
            self.assertEqual(run.call_args.kwargs['stdout'], coordinator.subprocess.PIPE)
            self.assertNotIn('stderr', run.call_args.kwargs)
            self.assertEqual(run.call_args.args[0], ['ssh', '-i', f'/tmp/handygo_{role}', obj.targets[role], 'remote'])

    def test_remote_command_fits_linux_argument_limit_and_transports_reviewed_sources(self):
        obj = coordinator.Coordinator.__new__(coordinator.Coordinator)
        obj.target = obj.transaction = RELEASE
        obj.ssh_run = Mock(return_value=b'{}')
        obj.executor('vps3', 'inspect')
        command = obj.ssh_run.call_args.args[1]
        self.assertLess(len(command.encode()), 128 * 1024)
        payload = shlex.split(command)[4]
        sources = json.loads(zlib.decompress(base64.b64decode(payload)))
        self.assertEqual(sources, {name: (PROD / name).read_text()
                                  for name in ('host.py', 'release_log.py', 'services.json', 'database-identity.mjs')})

    def test_missing_role_key_blocks_before_ssh(self):
        args = argparse.Namespace(run_id=100, attempt=1, rollback_release='', env_file=None,
                                  output=str(self.root / 'output'))
        env = {'DEPLOY_USER': 'deploy', **{role.upper() + '_HOST': f'{role}.example.com' for role in coordinator.ROLES}}
        with patch.dict(coordinator.os.environ, env), patch.object(coordinator.Path, 'home', return_value=self.root), \
                patch.object(coordinator.subprocess, 'run') as run:
            with self.assertRaisesRegex(ValueError, f'{coordinator.ROLES[0].upper()}_SSH_KEY'):
                coordinator.Coordinator(args)
        run.assert_not_called()

    def test_rollback_never_executes_migrations_from_old_manifest(self):
        obj = host.Host.__new__(host.Host)
        obj._prepare_isolated_env_files = Mock()
        obj.role, obj.release_id = 'vps1', OLD
        obj.manifest = {'run_migrations': True}
        obj.names = ['auth-service', 'user-trust-service', 'api-gateway', 'nginx']
        obj.owner = Mock(return_value={'previous': None})
        obj.compose, obj.verify = Mock(), Mock()
        with patch.object(host, 'ROOT', self.root), patch.object(host, 'run') as run:
            obj.apply(RELEASE)
        run.assert_not_called()
        starts = [c.args[-1] for c in obj.compose.call_args_list]
        self.assertLess(starts.index('user-trust-service'), starts.index('auth-service'))
        self.assertLess(starts.index('auth-service'), starts.index('api-gateway'))

    def test_host_only_unlocks_terminal_or_untouched_state(self):
        obj = host.Host.__new__(host.Host)
        obj._prepare_isolated_env_files = Mock()
        obj.owner = Mock(return_value={'phase': 'APPLYING'})
        with self.assertRaisesRegex(RuntimeError, 'not safe'):
            obj.finish(RELEASE)

    def test_preflight_rejects_old_compose_and_wrong_wireguard_address(self):
        obj = host.Host.__new__(host.Host)
        obj._prepare_isolated_env_files = Mock()
        obj.owner, obj.validate_bundle = Mock(return_value={}), Mock()
        obj.metadata = {'private_ip': '10.77.0.1'}
        obj.manifest = {'run_migrations': False}
        for replies, message in ((['2.29.0'], 'Compose >= 2.30'),
                                 (['v2.30.0', '7: wg0 inet 10.77.0.10/24 scope global wg0'], 'WireGuard IP')):
            with self.subTest(replies=replies), patch.object(host, 'run', side_effect=replies):
                with self.assertRaisesRegex(RuntimeError, message):
                    obj.prepare(RELEASE)

    def test_memory_budget_accepts_active_swap_or_sufficient_physical_ram(self):
        obj = host.Host.__new__(host.Host)
        obj._prepare_isolated_env_files = Mock()
        obj.role, obj.manifest = 'vps1', {'memory_mib': {'vps1': 704}}
        for ram, swap in ((900, 1024), (984, 0), (1024, 1024), (900, 84)):
            with self.subTest(ram=ram, swap=swap):
                meminfo = f'MemTotal: {ram * 1024} kB\nSwapTotal: {swap * 1024} kB\n'
                with patch.object(Path, 'read_text', return_value=meminfo), \
                        patch.object(host, 'run', return_value='true') as run:
                    result = obj.check_memory()
                self.assertEqual(result, {'ram_mib': ram, 'swap_mib': swap, 'required_mib': 984})
                if ram < 984:
                    run.assert_called_once_with(['docker', 'info', '--format', '{{.SwapLimit}}'])
                else:
                    run.assert_not_called()

    def test_memory_budget_rejects_inactive_insufficient_or_unsupported_swap(self):
        obj = host.Host.__new__(host.Host)
        obj._prepare_isolated_env_files = Mock()
        obj.role, obj.manifest = 'vps1', {'memory_mib': {'vps1': 704}}
        for ram, swap, supported, message in (
                (900, 0, 'true', 'RAM \\+ active swap'),
                (900, 83, 'true', 'RAM \\+ active swap'),
                (900, 1024, 'false', 'swap limit support'),
                (279, 1024, 'true', 'physical RAM for host reserve')):
            with self.subTest(ram=ram, swap=swap, supported=supported):
                meminfo = f'MemTotal: {ram * 1024} kB\nSwapTotal: {swap * 1024} kB\n'
                with patch.object(Path, 'read_text', return_value=meminfo), \
                        patch.object(host, 'run', return_value=supported), self.assertRaisesRegex(RuntimeError, message):
                    obj.check_memory()

    def test_preflight_records_memory_capacity_before_pulling(self):
        obj = host.Host.__new__(host.Host)
        obj._prepare_isolated_env_files = Mock()
        obj.role, obj.names = 'vps2', ['order-service']
        obj.metadata = {'private_ip': '10.77.0.2'}
        obj.manifest = {'memory_mib': {'vps2': 528}, 'run_migrations': False}
        obj.owner, obj.validate_bundle, obj.compose = Mock(return_value={}), Mock(), Mock()
        obj.uses_isolated_env = Mock(return_value=False)
        meminfo = 'MemTotal: 716800 kB\nSwapTotal: 1048576 kB\n'
        with patch.object(Path, 'read_text', return_value=meminfo), \
                patch.object(host, 'run', side_effect=['2.30.0', 'inet 10.77.0.2/24', 'x86_64', 'true']), \
                patch.object(host.shutil, 'disk_usage', return_value=Mock(free=3 * 1024 ** 3)):
            result = obj.prepare(RELEASE)
        self.assertEqual(result['memory'], {'ram_mib': 700, 'swap_mib': 1024, 'required_mib': 808})
        self.assertTrue(result['prepared'])
        obj.compose.assert_any_call('pull', 'order-service')

    def test_migration_container_has_bounded_swap(self):
        obj = host.Host.__new__(host.Host)
        obj._prepare_isolated_env_files = Mock()
        obj.role, obj.release_id, obj.bundle = 'vps3', RELEASE, self.root
        (self.root / 'shared.env').write_text('NODE_ENV=production\n')
        obj.names = ['catalog-service']
        obj.manifest = {'run_migrations': True, 'migration_image': 'test-migration-image'}
        obj.owner = Mock(return_value={'previous': None})
        obj.compose, obj.verify = Mock(), Mock()
        with patch.object(host, 'ROOT', self.root), patch.object(host, 'run') as run:
            obj.apply(RELEASE)
        command = run.call_args.args[0]
        self.assertIn('--memory=384m', command)
        self.assertIn('--memory-swap=768m', command)


    def test_run_migrations_false_never_stops_or_invokes_prisma(self):
        obj = host.Host.__new__(host.Host)
        obj._prepare_isolated_env_files = Mock()
        obj.role, obj.release_id, obj.bundle = 'vps2', RELEASE, self.root
        obj.names = ['order-service']
        obj.manifest = {'run_migrations': False}
        obj.owner = Mock(return_value={'phase': 'SNAPSHOT', 'previous': None})
        obj.compose, obj.verify = Mock(), Mock()
        with patch.object(host, 'ROOT', self.root), patch.object(host, 'run') as run:
            obj.apply(RELEASE)
        run.assert_not_called()
        obj.compose.assert_any_call('up', '-d', '--no-build', '--no-deps', '--wait', '--wait-timeout', '240', 'order-service')
        self.assertFalse(any(c.args[0] == 'stop' for c in obj.compose.call_args_list))

    def test_migration_rollout_recreates_a_stopped_container_with_the_same_digest(self):
        obj = host.Host.__new__(host.Host)
        obj.role, obj.release_id, obj.names = 'vps4', RELEASE, ['message-service']
        obj.manifest = {'run_migrations': True, 'migration_image': 'test-image',
                        'container_verification_version': 1, 'app_image': 'same-image'}
        obj._prepare_isolated_env_files = Mock()
        obj._migration_env_file = Mock(return_value=self.root / 'message.env')
        before = {'id': 'original', 'image': 'same-image', 'restart_count': 0, 'created': '2026-10-01T00:00:00Z',
                  'started_at': '2026-10-01T00:00:01Z', 'running': True, 'oom_killed': False, 'health': 'healthy'}
        after = dict(before, id='replacement', created='2026-10-16T00:00:01Z', started_at='2026-10-16T00:00:02Z')
        obj._now = Mock(return_value='2026-10-16T00:00:00Z')
        obj._container_snapshot = Mock(side_effect=[before, before, after])
        obj.owner = Mock(return_value={'previous': None, 'container_evidence': {'baseline': {'message-service': before}}})
        obj.compose, obj.verify = Mock(), Mock()
        with patch.object(host, 'ROOT', self.root), patch.object(host, 'run', return_value='same-image'):
            self.assertTrue(obj.apply(RELEASE)['verified'])
        self.assertEqual(obj.compose.call_args_list[0].args, ('stop', 'message-service'))
        self.assertIn('--force-recreate', obj.compose.call_args.args)

    def test_wallet_migrates_once_on_vps3_before_any_service_starts(self):
        calls = Mock()
        for role in host.ROLES:
            obj = host.Host.__new__(host.Host)
            obj._prepare_isolated_env_files = Mock()
            obj.role, obj.release_id, obj.bundle = role, RELEASE, self.root
            (self.root / 'shared.env').write_text('NODE_ENV=production\n')
            obj.names = ['wallet-service'] if role == 'vps3' else ['auth-service']
            obj.manifest = {'run_migrations': True, 'migration_image': 'test-image'}
            obj.owner = Mock(return_value={'previous': None})
            obj.compose, obj.verify = Mock(), Mock()
            calls.attach_mock(obj.compose, role)
            with patch.object(host, 'ROOT', self.root), patch.object(host, 'run') as run:
                calls.attach_mock(run, 'migration_' + role)
                obj.apply(RELEASE)
        wallet = [c for c in calls.mock_calls if c.args and isinstance(c.args[0], list)
                  and c.args[0][-1] == 'prisma:migrate:wallet']
        self.assertEqual(len(wallet), 1)
        self.assertEqual(wallet[0][0], 'migration_vps3')
        first_start = next(c for c in calls.mock_calls if c[0] == 'vps3' and c.args[0] == 'up')
        self.assertLess(calls.mock_calls.index(wallet[0]), calls.mock_calls.index(first_start))

    def test_onboarding_runs_only_approved_message_order_notification_and_tracking_migrations(self):
        commands = []
        roles = {'vps4': ('message-service',), 'vps1': ('notification-service',),
                 'vps3': ('catalog-service',), 'vps2': ('order-service',)}
        for role, names in roles.items():
            obj = host.Host.__new__(host.Host)
            obj._prepare_isolated_env_files = Mock()
            obj.role, obj.release_id, obj.bundle = role, RELEASE, self.root
            (self.root / 'shared.env').write_text('NODE_ENV=production\n')
            obj.names = list(names)
            obj.manifest = {'run_migrations': True, 'onboard_vps4': True,
                            'migration_image': 'test-image'}
            obj.owner = Mock(return_value={'previous': None, 'onboarding': role == 'vps4'})
            obj.compose, obj.verify = Mock(), Mock()
            with patch.object(host, 'ROOT', self.root), patch.object(host, 'run',
                    side_effect=lambda args, **_: commands.append((role, args))):
                obj.apply(RELEASE)
        migrations = [(role, args[-1]) for role, args in commands
                      if isinstance(args, list) and args[-1].startswith('prisma:migrate:')]
        self.assertEqual(migrations, [('vps4', 'prisma:migrate:message'),
                                      ('vps1', 'prisma:migrate:notification'),
                                      ('vps2', 'prisma:migrate:order'),
                                      ('vps2', 'prisma:migrate:tracking')])
        self.assertIn(('vps1', 'prisma:migrate:notification'), migrations)
        self.assertIn(('vps2', 'prisma:migrate:order'), migrations)
        self.assertIn(('vps2', 'prisma:migrate:tracking'), migrations)
        self.assertIn(('vps4', 'prisma:migrate:message'), migrations)
        self.assertNotIn('vps3', [role for role, _ in migrations])

    def test_wallet_migration_failure_blocks_service_start(self):
        obj = host.Host.__new__(host.Host)
        obj._prepare_isolated_env_files = Mock()
        obj.role, obj.release_id, obj.bundle = 'vps3', RELEASE, self.root
        (self.root / 'shared.env').write_text('NODE_ENV=production\n')
        obj.names = ['catalog-service', 'wallet-service']
        obj.manifest = {'run_migrations': True, 'migration_image': 'test-image'}
        obj.owner = Mock(return_value={'previous': None})
        obj.compose, obj.verify = Mock(), Mock()
        with patch.object(host, 'ROOT', self.root), patch.object(host, 'run',
                side_effect=[None, RuntimeError('migration failed')]):
            with self.assertRaisesRegex(RuntimeError, 'migration failed'):
                obj.apply(RELEASE)
        self.assertFalse(any(c.args[0] == 'up' for c in obj.compose.call_args_list))
        obj.verify.assert_not_called()

    def test_bundle_tampering_is_rejected_before_any_docker_command(self):
        import hashlib
        shared = self.root / 'shared.env'
        shared.write_text('original')
        obj = host.Host.__new__(host.Host)
        obj._prepare_isolated_env_files = Mock()
        obj.bundle = self.root
        obj.manifest = {'config_sha256': hashlib.sha256(b'original').hexdigest(),
                        'files': {'compose.production.yml': hashlib.sha256(b'approved').hexdigest()}}
        (self.root / 'compose.production.yml').write_text('tampered')
        with patch.object(host, 'validate_env'), self.assertRaisesRegex(ValueError, 'checksum mismatch'):
            obj.validate_bundle()


if __name__ == '__main__':
    unittest.main()
