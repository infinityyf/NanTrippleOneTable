"""Socket-activated, owner-only GitHub Actions deployment gate. No persistent credentials."""
import fcntl
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

# Isolated (-I) Python loads only host-installed policy, never a release module.
ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from platform_release import CURRENT, MAX_ZIP, deploy, digest, require

REPO = 'infinityyf/NanTrippleOneTable'
REPO_ID = 1495223160
OWNER = 23354228
ISSUER = 'https://token.actions.githubusercontent.com'
WORKFLOW = '.github/workflows/deploy-platform.yml'
STATE = Path('/var/lib/nan-platform-gate')


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'nan-platform', 'Cache-Control': 'no-cache'})
    with urllib.request.urlopen(req, timeout=10) as response:
        require(response.geturl() == url, 'redirect')
        return json.loads(response.read(1024 * 1024))


def github(path):
    return fetch('https://api.github.com/repos/' + REPO + '/' + path)


def check_claims(c, raw):
    expected = dict(repository=REPO, repository_id=str(REPO_ID), repository_owner_id=str(OWNER),
                    actor_id=str(OWNER), event_name='workflow_dispatch', run_attempt='1',
                    ref='refs/heads/main', workflow_ref=REPO + '/' + WORKFLOW + '@refs/heads/main',
                    runner_environment='github-hosted')
    require(all(c.get(k) == v for k, v in expected.items()), 'identity')
    require(re.fullmatch('[a-f0-9]{40}', c['sha']) and c['sha'] == c['workflow_sha']
            and re.fullmatch('[1-9][0-9]{0,18}', c['run_id']), 'source')
    require(0 < c['exp'] - c['iat'] <= 600 and c['iat'] <= time.time() + 30, 'lifetime')
    audience = re.fullmatch(r'nan-platform:([1-9][0-9]{0,18}):(preview|safe|idle|reconnect):'
                            r'([a-f0-9]{40}):sha256:([a-f0-9]{64})', c['aud'])
    require(audience and audience[4] == digest(raw), 'request binding')
    return audience.groups()


def authorize(token, raw):
    import jwt
    header = jwt.get_unverified_header(token)
    require(header['alg'] == 'RS256' and isinstance(header['kid'], str), 'algorithm')
    # GitHub's discovery URL is fixed. Never use keys or URLs supplied by a caller.
    keys = fetch(ISSUER + '/.well-known/jwks')['keys']
    key, = [k for k in keys if k['kid'] == header['kid'] and k['kty'] == 'RSA']
    public = jwt.algorithms.RSAAlgorithm.from_jwk(json.dumps(key))
    claims = jwt.decode(token, public, algorithms=['RS256'], issuer=ISSUER,
                        options={'require': ['iss', 'aud', 'exp', 'iat', 'nbf'], 'verify_aud': False})
    require(claims['iss'] == ISSUER, 'issuer')
    return claims, check_claims(claims, raw)


# Directory object IDs cover additions, removals, permissions and all descendants.
# Mixed directories (e.g. docs and tools) are checked file-by-file below.
RUNTIME_DIRS = {'web', 'server', 'sdk', 'migrations'}
BUILD_INPUTS = {'package.json', 'package-lock.json', '.gitattributes', 'tools/build.js',
                'tools/production.js', '.github/workflows/verify.yml'}
OPTIONAL_INPUTS = {'.npmrc', 'npm-shrinkwrap.json', 'tsconfig.json', 'jsconfig.json'}


def runtime_paths():
    # The host's trusted inventory is also enforced by platform_release.compatible.
    # Never let a requested archive declare which source files must match.
    manifest = (CURRENT / 'SHA256SUMS').read_text().splitlines()
    shipped = {line.split('  ', 1)[1] for line in manifest}
    require({'dist/app.js', 'docs/discovery.json', 'tools/admin.js'} <= shipped, 'inventory')
    # dist is generated from web, the build script and pinned packages.
    covered = RUNTIME_DIRS | {'dist'}
    return BUILD_INPUTS | {p for p in shipped if p.partition('/')[0] not in covered}


def git_tree(sha, recursive=False):
    require(re.fullmatch('[a-f0-9]{40}', sha), 'tree id')
    result = github('git/trees/' + sha + ('?recursive=1' if recursive else ''))
    entries = {x['path']: (x['mode'], x['sha']) for x in result['tree']}
    require(result['truncated'] is False and len(entries) == len(result['tree']), 'incomplete tree')
    return entries


def same_runtime(old, new, *, dispatch=False):
    if old == new:
        return True
    paths = runtime_paths()
    if dispatch:
        # A running request must still use the current owner deployment workflow.
        paths.add(WORKFLOW)
    left, right = git_tree(old), git_tree(new)
    required = RUNTIME_DIRS | {p for p in paths if '/' not in p}
    if not required <= left.keys() or not required <= right.keys():
        return False
    if any(left.get(p) != right.get(p) for p in required | OPTIONAL_INPUTS):
        return False
    # Fetch only changed, mixed subtrees. Never enumerate projects or rely on
    # the bounded file list of a GitHub compare response.
    mixed = {}
    for path in sorted(paths):
        root, _, name = path.partition('/')
        if name:
            mixed.setdefault(root, set()).add(name)
    for root, names in mixed.items():
        if not all(root in tree and tree[root][0] == '040000' for tree in (left, right)):
            return False
        if left[root] == right[root]:
            continue
        a, b = git_tree(left[root][1], True), git_tree(right[root][1], True)
        # The first release containing the log CLI is not in CURRENT yet.
        if root == 'tools' and a.get('logs.js') != b.get('logs.js'):
            return False
        if any(name not in a or a[name] != b.get(name) for name in names):
            return False
    return True


def check_main(c):
    head = github('git/ref/heads/main')['object']['sha']
    require(same_runtime(c['sha'], head, dispatch=True), 'main moved')
    job = github('actions/runs/' + c['run_id'])
    require(job['path'] == WORKFLOW and job['event'] == 'workflow_dispatch' and job['run_attempt'] == 1
            and job['status'] == 'in_progress' and job['head_sha'] == c['sha']
            and job['head_branch'] == 'main' and job['head_repository']['id'] == REPO_ID
            and job['actor']['id'] == job['triggering_actor']['id'] == OWNER, 'dispatch')
    if head != c['sha']:
        # A tree comparison may take several round trips. Do not race a second change.
        require(github('git/ref/heads/main')['object']['sha'] == head, 'main moved')
    return job


def verify_build(c, build, mode, sha, checksum):
    job = check_main(c)
    require(job['display_title'] == f'platform {build} {mode}', 'operation')
    run = github('actions/runs/' + build)
    require(run['path'] == '.github/workflows/verify.yml' and run['head_sha'] == sha
            and run['head_branch'] == 'main' and run['head_repository']['id'] == REPO_ID
            and run['event'] in ('push', 'workflow_dispatch') and run['conclusion'] == 'success',
            'platform build')
    require(same_runtime(sha, c['sha']), 'stale platform')
    result = github(f'actions/runs/{build}/artifacts?name=platform-{sha}')
    require(result['total_count'] == 1, 'ambiguous artifact')
    item, = result['artifacts']
    require(item['name'] == 'platform-' + sha and not item['expired']
            and item['workflow_run']['id'] == int(build) and item['digest'] == 'sha256:' + checksum,
            'artifact')


def receive():
    # This child has no privileges, supplementary groups, database or systemd access.
    inp = sys.stdin.buffer
    require(inp.readline(256).split()[:2] == [b'POST', b'/_ops/platform'], 'path')
    headers = {}
    for _ in range(16):
        line = inp.readline(12288)
        if line == b'\r\n':
            break
        name, value = line.split(b':', 1)
        require(name.lower() not in headers, 'header')
        headers[name.lower()] = value.strip()
    else:
        raise ValueError('headers')
    length = int(headers[b'content-length'])
    require(0 < length <= MAX_ZIP and b'transfer-encoding' not in headers, 'length')
    token = re.fullmatch(rb'Bearer ([-_a-zA-Z0-9.]{80,10000})', headers[b'authorization'])[1]
    raw = inp.read(length)
    require(len(raw) == length, 'short body')
    authorize(token, raw)
    sys.stdout.buffer.write(token + b'\n' + raw)


def failure_reason(exc):
    # Public response and journal share a closed vocabulary. Never echo exception text.
    if isinstance(exc, BlockingIOError):
        return 'locked'
    if isinstance(exc, subprocess.SubprocessError):
        return 'service'
    return {
        'inventory': 'inventory', 'dependency review': 'dependency', 'migration review': 'migration',
        'schema mismatch': 'schema', 'database integrity': 'database', 'preflight': 'preflight',
        'rollback test': 'rollback', 'preflight changed releases': 'catalog',
        'scheduled maintenance': 'maintenance', 'busy': 'busy', 'busy or changed': 'changed',
        'stale platform': 'stale', 'main moved': 'stale', 'platform build': 'build',
        'artifact': 'artifact', 'ambiguous artifact': 'artifact', 'checksums': 'artifact',
        'member': 'artifact', 'existing release differs': 'artifact', 'health failed': 'health',
        'expired': 'auth', 'dispatch': 'auth', 'operation': 'auth',
        'update platform runtime first': 'runtime',
    }.get(str(exc), 'host')


def handle():
    child = subprocess.run([sys.executable, '-I', '-B', __file__, 'receive'], user='nobody',
                           group='nogroup', extra_groups=[], stdout=subprocess.PIPE,
                           stderr=subprocess.DEVNULL, timeout=25)
    if child.returncode:
        return 403, {'reason': 'auth'}
    token, raw = child.stdout.split(b'\n', 1)
    c, args = authorize(token, raw)
    build, mode, sha, _ = args
    print('request', c['run_id'], build, mode, sha, file=sys.stderr)
    with (STATE / 'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        verify_build(c, *args)
        # O_EXCL survives reboots. A failed request also needs a fresh owner dispatch.
        (STATE / c['run_id']).touch(exist_ok=False)

        def before_switch():
            require(time.time() < c['exp'], 'expired')
            check_main(c)
            require(time.time() < c['exp'], 'expired')

        result = deploy(raw, sha, mode, before_switch)
        print('confirmed', c['run_id'], result, file=sys.stderr)
        return 200, {'sha': sha, 'result': result}


if __name__ == '__main__':
    if sys.argv[1:] == ['receive']:
        receive()
    else:
        socket = sys.stdout.buffer
        sys.stdout = sys.stderr
        try:
            status, body = handle()
        except Exception as exc:
            reason = failure_reason(exc)
            print('deployment stopped', type(exc).__name__, reason, file=sys.stderr)
            status, body = 409, {'reason': reason}
        payload = json.dumps(body).encode()
        socket.write(f'HTTP/1.1 {status} Result\r\nContent-Type: application/json\r\n'
                     f'Connection: close\r\nContent-Length: {len(payload)}\r\n\r\n'.encode() + payload)
        socket.flush()
