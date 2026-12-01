"""Static Production contracts; no cloud credentials or Docker daemon needed."""
import json
from pathlib import Path
import yaml

ROOT = Path(__file__).resolve().parents[1]
PROD = ROOT / 'deploy/production'
registry = json.loads((PROD / 'services.json').read_text())['services']
services = yaml.safe_load((PROD / 'compose.production.yml').read_text())['services']
# CLI entry points live under apps/ but are not long-running production services.
non_service_apps = {'tracking-replay'}
apps = {p.name for p in (ROOT / 'apps').iterdir()
        if (p / 'src/main.ts').exists() and p.name not in non_service_apps}
foundations = {p.name for p in (ROOT / 'foundations').iterdir() if (p / 'src/main.ts').exists()} if (ROOT / 'foundations').is_dir() else set()
all_services = apps | foundations
assert set(registry) == all_services
assert set(services) == all_services | {'nginx'}
assert not any(PROD.glob('compose.vps*.yml'))
assert set(p.name for p in (PROD / 'env').glob('*') if not p.name.startswith('.')) == {'production.env.example'}
totals = {'vps1': 32, 'vps2': 0, 'vps3': 0, 'vps4': 0}
for name, item in registry.items():
    service = services[name]
    assert item['state'] in ('READY', 'PARTIAL', 'NOT_READY')
    assert not (item['state'] == 'NOT_READY' and item['deploy'])
    assert service['profiles'] == ([item['host']] if item['deploy'] else ['disabled'])
    assert service['env_file'] == [{'path': '${SERVICE_ENV_DIR:?Service ENV directory required}/' + name + '.env', 'format': 'raw'}]
    assert service['environment']['PORT'] == str(item['port'])
    assert service['mem_limit'] == f'{item["memory_mib"]}m'
    assert service['memswap_limit'] == f'{2 * item["memory_mib"]}m'
    assert service['read_only'] and service['cap_drop'] == ['ALL']
    assert service['logging']['options']['max-file'] == '3'
    assert 'build' not in service and 'depends_on' not in service
    if item.get('url_env'):
        assert item.get('wireguard_http') == bool(service.get('ports')), name
    if item['host'] == 'vps1' and item.get('wireguard_http'):
        assert service['ports'] == [f'${{PRIVATE_IP:?WireGuard IP required}}:{item["port"]}:{item["port"]}']
    elif item['host'] == 'vps1':
        assert 'ports' not in service
    else:
        assert service['ports'] == [f'${{PRIVATE_IP:?WireGuard IP required}}:{item["port"]}:{item["port"]}']
    if item['deploy']:
        totals[item['host']] += item['memory_mib']
assert services['nginx']['profiles'] == ['vps1']
assert 'env_file' not in services['nginx']
assert services['nginx']['ports'] == ['80:8080', '443:8443']
assert services['nginx']['mem_limit'] == '32m'
assert services['nginx']['memswap_limit'] == '64m'
user_trust_port = services['user-trust-service']['ports']
assert user_trust_port == ['${PRIVATE_IP:?WireGuard IP required}:3002:3002']
example = (PROD / 'env/production.env.example').read_text()
production_env = dict(line.partition('=')[::2] for line in example.splitlines() if line and not line.startswith('#'))
assert production_env['USER_TRUST_SERVICE_URL'] == 'http://10.77.0.1:3002'
import sys
sys.path.insert(0, str(PROD))
from host import validate_service_endpoints
validate_service_endpoints(production_env, registry)
for role, total in totals.items():
    assert total + 280 <= 1024, f'{role}: container caps plus host reserve exceed 1 GiB'
    assert total * 2 + 280 <= 2048, f'{role}: RAM + swap caps plus host reserve exceed 2 GiB'
    print(f'{role}: RAM cap {total} MiB, optional swap cap {total} MiB; '
          'preflight checks actual RAM + active swap')
keys = [line.partition('=')[0] for line in example.splitlines() if line and not line.startswith('#')]
assert len(keys) == len(set(keys))
workflow = yaml.safe_load((ROOT.parent / '.github/workflows/backend-production.yml').read_text())
trigger = workflow.get('on', workflow.get(True))  # PyYAML YAML 1.1 `on` versus Actions YAML 1.2.
assert set(trigger) == {'push', 'workflow_dispatch'}
assert trigger['push']['branches'] == ['release']
assert workflow['concurrency']['cancel-in-progress'] is False
assert workflow['jobs']['deploy']['environment'] == 'production'
assert trigger['workflow_dispatch']['inputs']['bypass_pr_ci']['type'] == 'boolean'
assert trigger['workflow_dispatch']['inputs']['bypass_pr_ci']['default'] is False
deploy_steps = workflow['jobs']['deploy']['steps']
ssh_setup = next(step for step in deploy_steps if 'VPS1_SSH_KEY' in step.get('env', {}))
for role in ('VPS1', 'VPS2', 'VPS3', 'VPS4'):
    name = role + '_SSH_KEY'
    assert ssh_setup['env'][name] == '${{ secrets.' + name + ' }}'
assert 'SSH_PRIVATE_KEY' not in ssh_setup['env']
assert 'SSH_KNOWN_HOSTS' not in ssh_setup['env']
cleanup = next(step for step in deploy_steps if step.get('name') == 'Remove runner secrets')
assert cleanup['if'] == 'always()'
assert all('~/.ssh/handygo_' + role in cleanup['run'] for role in ('vps1', 'vps2', 'vps3', 'vps4'))
verification = workflow['jobs']['verify']['steps']
assert any(step.get('run') == 'python3 scripts/verify-production-ci.py' for step in verification)
proof_step = next(step for step in verification if step.get('run') == 'python3 scripts/verify-production-ci.py')
assert proof_step['env']['BYPASS_PR_CI'] == '${{ inputs.bypass_pr_ci || false }}'
assert not any('pnpm' in step.get('run', '') or step.get('uses', '').startswith('pnpm/') for step in verification)
assert workflow['permissions']['actions'] == 'read'
assert workflow['permissions']['pull-requests'] == 'read'
pr_workflow = yaml.safe_load((ROOT.parent / '.github/workflows/pr-ci.yml').read_text())
pr_steps = pr_workflow['jobs']['backend-ci']['steps']
assert any('scripts/record-ci-proof.py' in step.get('run', '') for step in pr_steps)
assert any(step.get('with', {}).get('name') == 'backend-ci-proof-${{ github.run_attempt }}' for step in pr_steps)
gate_commands = ['pnpm run lint', 'pnpm run typecheck', 'pnpm run test', 'pnpm run build']
for command in gate_commands:
    assert sum(step.get('run') == command for step in pr_steps) == 1
record_index = next(i for i, step in enumerate(pr_steps) if 'scripts/record-ci-proof.py' in step.get('run', ''))
assert all(next(i for i, step in enumerate(pr_steps) if step.get('run') == command) < record_index
           for command in gate_commands)
filters = pr_workflow['jobs']['detect-changes']['steps'][1]['with']['filters']
assert '.github/workflows/pr-ci.yml' in filters and '.github/workflows/backend-production.yml' in filters
print('Production contracts passed')
