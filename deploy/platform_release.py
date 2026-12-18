"""Trusted host helper. Never execute package code as root or restore a stale DB."""
import fcntl
import gzip
import hashlib
import io
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tarfile
import tempfile
import time
import urllib.request
import zipfile
from contextlib import closing, contextmanager
from pathlib import Path

BASE = Path('/opt/nan-table')
CURRENT = BASE / 'current'
RELEASES = BASE / 'releases'
LIVE = Path('/var/lib/nan-table/live/table.sqlite')
BACKUPS = Path('/var/backups/nan-table')
SERVICE = 'nan-table.service'
TIMERS = ('nan-table-queue.timer', 'nan-table-poll.timer', 'nan-table-wake.path')
MAX_ZIP = 8 * 1024 * 1024
MAX_TAR = 32 * 1024 * 1024


def require(condition, code):
    if not condition:
        raise ValueError(code)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def unpack(raw):
    require(0 < len(raw) <= MAX_ZIP, 'size')
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        require(archive.namelist() == ['platform.tgz'], 'archive')
        with archive.open('platform.tgz') as entry:
            compressed = entry.read(MAX_ZIP + 1)
        require(len(compressed) <= MAX_ZIP, 'compressed size')
    with gzip.GzipFile(fileobj=io.BytesIO(compressed)) as stream:
        tar = stream.read(MAX_TAR + 1)
    require(len(tar) <= MAX_TAR, 'expanded size')
    files = {}
    remaining = MAX_TAR
    with tarfile.open(mode='r:', fileobj=io.BytesIO(tar)) as archive:
        for member in archive:
            if member.isdir():
                continue  # No archive-provided directories, permissions, links or owners.
            name = member.name.removeprefix('./')
            require(member.isreg() and name not in files and 0 <= member.size <= remaining
                    and re.fullmatch(r'[\w.-]+(/[\w.-]+)*', name, re.ASCII)
                    and not {'.', '..'}.intersection(name.split('/')), 'member')
            remaining -= member.size
            files[name] = archive.extractfile(member).read()
    sums = sorted(digest(b) + '  ' + n for n, b in files.items() if n != 'SHA256SUMS')
    require(files.get('SHA256SUMS') == ('\n'.join(sums) + '\n').encode(), 'checksums')
    return files


# Positive grammar, not a SQL blacklist. Never run incoming SQL in the privileged helper.
# Only new standalone STRICT tables, ordinary scalar columns and literal string enums.
IDENT = r'[A-Za-z][A-Za-z0-9_]{0,62}'
VALUE = r"'[A-Za-z0-9_-]{1,64}'"
COLUMN = re.compile(
    rf'(?P<name>{IDENT})\s+(?:TEXT|INTEGER|BLOB|REAL)(?:\s+PRIMARY\s+KEY)?(?:\s+NOT\s+NULL)?'
    rf'(?:\s+CHECK\s*\(\s*(?P=name)\s+IN\s*\(\s*{VALUE}(?:\s*,\s*{VALUE})*\s*\)\s*\))?'
    r'\s*(?P<end>[,)])\s*', re.ASCII | re.I)
NEW_FILE = re.compile(r'(?:server|sdk)/[a-zA-Z0-9_-]+\.(?:m?js|d\.ts)|tools/logs\.js|dist/handlers\.cjs')


def new_tables(data):
    error = 'migration review'
    require(0 < len(data) <= 65536, error)
    # Strip only whole comment lines. Delimiters, quoted identifiers and free-form
    # expressions are not part of the grammar.
    text = re.sub(r'(?m)^[ \t]*--[^\n]*', '', data.decode('utf-8')).strip()
    require(text.isascii() and '\x00' not in text, error)
    tables = {}
    pos = 0
    while pos < len(text):
        start = pos
        table = re.compile(rf'CREATE\s+TABLE\s+({IDENT})\s*\(\s*', re.I).match(text, pos)
        require(table and not table[1].lower().startswith('sqlite_'), error)
        pos = table.end()
        while True:
            col = COLUMN.match(text, pos)
            require(col, error)
            pos = col.end()
            if col['end'] == ')':
                break
        end = re.compile(r'STRICT\s*;', re.I).match(text, pos)
        require(end and table[1].lower() not in tables, error)
        tables[table[1].lower()] = ' '.join(text[start:end.end()-1].split())
        pos = end.end()
        while pos < len(text) and text[pos].isspace():
            pos += 1
    require(tables, error)
    return tables


def cli_only(before, after, files):
    # No new lifecycle hooks or shell fragments. Keep all previous commands and
    # every other package field identical, including runtime dependency versions.
    def unique(pairs):
        require(len(dict(pairs)) == len(pairs), 'dependency review')
        return dict(pairs)
    a, b = (json.loads(raw, object_pairs_hook=unique) for raw in (before, after))
    previous, current = a.pop('scripts', {}), b.pop('scripts', {})
    return (a == b and 'logs' not in previous and 'tools/logs.js' in files
            and current == {**previous, 'logs': 'node tools/logs.js'})


def compatible(files, old):
    allowed = {line.split('  ', 1)[1] for line in (old / 'SHA256SUMS').read_text().splitlines()}
    require(allowed <= files.keys(), 'inventory')
    for path in allowed:
        if path.startswith('migrations/'):
            require(files[path] == (old / path).read_bytes(), 'migration review')
        if path in ('package.json', 'package-lock.json'):
            before = (old / path).read_bytes()
            require(files[path] == before or (path == 'package.json' and cli_only(before, files[path], files)),
                    'dependency review')
    last = max((int(p[11:-4]) for p in allowed if re.fullmatch(r'migrations/[0-9]{3}\.sql', p)), default=0)
    migrations = {}
    for path in sorted(files.keys() - allowed - {'SHA256SUMS'}):
        if path.startswith('migrations/'):
            last += 1
            require(last <= 999 and path == f'migrations/{last:03}.sql', 'migration review')
            migrations[path[11:]] = new_tables(files[path])
        else:
            require(NEW_FILE.fullmatch(path), 'inventory')
    return migrations


def run(*args, **kw):
    subprocess.run(args, check=True, timeout=90, **kw)


def prepare(files, old, target):
    migrations = compatible(files, old)
    if target.exists():
        require(not target.is_symlink() and all((target / n).read_bytes() == b for n, b in files.items()),
                'existing release differs')
        run('diff', '-qr', old / 'node_modules', target / 'node_modules', stdout=subprocess.DEVNULL)
        return migrations
    with tempfile.TemporaryDirectory(dir=RELEASES) as tmp:
        stage = Path(tmp) / 'package'
        stage.mkdir()
        for name, body in files.items():
            path = stage / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(body)
        # The dependency lock and dependency fields must match even for CLI additions.
        shutil.copytree(old / 'node_modules', stage / 'node_modules', symlinks=True)
        run('chgrp', '-R', 'nantable', stage)
        run('chmod', '-R', 'u=rwX,g=rX,o=', stage)
        stage.rename(target)
    return migrations


@contextmanager
def delivery_lock():
    with (LIVE.parent / 'delivery.lock').open('rb') as lock:
        # The signed game poll also runs at 06:00. Give it a short head start
        # without holding a database transaction or blocking the serving loop.
        deadline = time.monotonic() + 30
        while True:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise
                time.sleep(.5)
        yield


def snapshot(db):
    with closing(sqlite3.connect(db.as_uri() + '?mode=ro', uri=True)) as con:
        con.execute('BEGIN')
        require(not con.execute('SELECT 1 FROM site_maintenance').fetchone(), 'scheduled maintenance')
        games = con.execute('SELECT game,version,digest FROM releases WHERE active=1 ORDER BY game').fetchall()
        rooms = con.execute('SELECT count(*) FROM rooms WHERE closed IS NULL').fetchone()[0]
        matches = con.execute('SELECT count(*) FROM matches WHERE ended IS NULL').fetchone()[0]
        return games, rooms, matches


def backup(dest):
    require(not LIVE.is_symlink(), 'db')
    with closing(sqlite3.connect(LIVE.as_uri() + '?mode=ro', uri=True)) as src, \
            closing(sqlite3.connect(dest)) as out:
        src.backup(out)
        require(out.execute('PRAGMA quick_check').fetchall() == [('ok',)]
                and not out.execute('PRAGMA foreign_key_check').fetchone(), 'database integrity')


def verify_schema(original, copy, migrations):
    def read(path):
        with closing(sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)) as con:
            con.execute('PRAGMA trusted_schema=OFF')
            schema = {(t, name.lower()): sql for t, name, sql in con.execute(
                'SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL')}
            return schema, dict(con.execute('SELECT name,applied FROM migrations'))
    before, history = read(original)
    after, applied = read(copy)
    expected = {('table', name): sql for tables in migrations.values() for name, sql in tables.items()}
    require(history.items() <= applied.items() and applied.keys() == history.keys() | migrations.keys()
            and before.items() <= after.items() and after.keys() == before.keys() | expected.keys()
            and all(' '.join(after[k].split()) == sql for k, sql in expected.items()),
            'schema mismatch')


def preflight(target, db, games, migrations=None, previous=None):
    # Only a disposable database and private loopback are visible to the candidate.
    with tempfile.TemporaryDirectory(dir=BASE) as tmp:
        path = Path(tmp)
        copy = path / 'copy.sqlite'
        shutil.copyfile(db, copy)
        run('chown', 'nantable:nantable', tmp, copy)
        code = """
        import {platform} from './server/app.js'
        import './tools/delivery/updater.js'
        const app=platform({path:process.argv[1],releaseLink:process.cwd()})
        await app.start()
        try {
          const get=async p=>(await fetch(app.origin+p)).json()
          if(!(await get('/health')).ok)throw Error('health')
          const items=(await get('/api/v1/games/status')).games
          if(items.length!==Number(process.argv[2]))throw Error('games')
        } finally {await app.close()}
        """
        for version in ([target, previous] if migrations else [target]):
            try:
                run('systemd-run', '--quiet', '--wait', '--pipe', '--collect', '--uid=nantable',
                    '--working-directory=' + str(version), '-p', 'PrivateNetwork=yes', '-p', 'PrivateTmp=yes',
                    '-p', 'ProtectSystem=strict', '-p', 'NoNewPrivileges=yes', '-p', 'RuntimeMaxSec=40',
                    '-p', 'InaccessiblePaths=/var/lib/nan-table /etc/nan-table /var/backups/nan-table',
                    '-p', 'ReadWritePaths=' + tmp, BASE / 'runtime/bin/node', '--input-type=module',
                    '-e', code, copy, str(len(games)))
            except subprocess.SubprocessError:
                raise ValueError('preflight' if version == target else 'rollback test') from None
            require(snapshot(copy)[0] == games, 'preflight changed releases')
            if migrations:
                verify_schema(db, copy, migrations)



# Keep this list in sync with the content-addressed shell in server/app.js.
# Everything else, including the SDK, microphone worker and migrations, stays pinned.
SHELL = ('web/index.html', 'dist/app.js', 'dist/app.css', 'dist/icons.svg')


def shell_only(files, old):
    return all(path in SHELL or path == 'SHA256SUMS'
               or ((old / path).is_file() and data == (old / path).read_bytes())
               for path, data in files.items())


# CI compiles these sources into a single bounded, disposable platform module.
# Everything outside this allowlist must be byte-identical to the running host.
LOGIC = ('server/lobby.js', 'server/people.js', 'server/matches.js', 'server/seating.js')
BUNDLE = 'dist/handlers.cjs'


def can_roll(files, old, status):
    if not status.get('platformLogic') or BUNDLE not in files:
        return False
    source_changed = False
    for path, data in files.items():
        if path in SHELL or path == 'SHA256SUMS':
            continue
        before = old / path
        if not before.is_file():
            return False
        if path == BUNDLE or before.read_bytes() == data:
            continue
        if path not in LOGIC:
            return False
        source_changed = True
    return source_changed and digest(files[BUNDLE]) != status['platformLogic']


def publish_shell(target, old, games, recheck):
    recheck()
    require(CURRENT.resolve() == old and snapshot(LIVE)[0] == games, 'busy or changed')
    point(target)
    try:
        health(target, games, shell=True)
    except BaseException:
        point(old)
        restored = health(old, games, shell=True)
        # A match can start in the newer generation during the preflight.
        if (restored and restored.get('platformCanRoll') is False
                and (target / BUNDLE).is_file()
                and restored.get('platformLogic') != digest((target / BUNDLE).read_bytes())):
            return 'draining'
        raise
    return 'deployed'


@contextmanager
def reserve_idle():
    # The app checks this root-owned marker inside rooms/create's write transaction.
    # Wait out any writer that passed the check before the marker appeared.
    marker = BASE / '.switching'
    marker.touch()
    try:
        with closing(sqlite3.connect(LIVE.as_uri() + '?mode=rw', uri=True)) as con:
            con.execute('BEGIN IMMEDIATE')
            con.rollback()
        yield
    finally:
        marker.unlink(missing_ok=True)

FEEDBACK_CONFIG = Path('/etc/systemd/system/nan-table.service.d/50-feedback.conf')


def expected_document(html):
    # Use the host's opt-in, never the response itself, to decide the exact bytes.
    if not FEEDBACK_CONFIG.is_file():
        return html
    require(html.count(b'</head>') == 1 and b'nan-feedback' not in html, 'feedback document')
    return html.replace(b'</head>', b'<meta name="nan-feedback" content="1"></head>')


def health(target, games, shell=False):
    for _ in range(24):
        try:
            def get(path):
                req = urllib.request.Request('http://127.0.0.1:4310' + path,
                                             headers={'Host': 'table.2b81adad.nip.io'})
                with urllib.request.urlopen(req, timeout=2) as res:
                    return res.read(MAX_TAR)
            status = json.loads(get('/health'))
            require(status['ok'], 'health')
            if (target / BUNDLE).is_file():
                require(status.get('platformLogic') == digest((target / BUNDLE).read_bytes()), 'frontend')
            html = (target / 'web/index.html').read_bytes() if shell else None
            for asset in (('app.js', 'app.css', 'icons.svg') if shell else ('app.js', 'app.css')):
                body = (target / 'dist' / asset).read_bytes()
                require(get('/' + asset) == body, 'frontend')
                if shell:
                    path = '/static/' + digest(body) + '/' + asset
                    require(get(path) == body, 'immutable frontend')
                    html = html.replace(('/' + asset).encode(), path.encode(), 1)
            if shell:
                require(get('/play/' + '0' * 36) == expected_document(html), 'frontend document')
            items = json.loads(get('/api/v1/games/status'))['games']
            require(sorted((x['id'], x['game']['version']) for x in items)
                    == [(g, v) for g, v, _ in games], 'catalog')
            require(snapshot(LIVE)[0] == games, 'release drift')
            return status
        except (OSError, ValueError, KeyError):
            time.sleep(.25)
    raise RuntimeError('health failed')


def point(target):
    link = BASE / ('.next-' + str(os.getpid()))
    link.symlink_to(target)
    link.replace(CURRENT)


def switch(target, old, games, mode, dest):
    timers = [t for t in TIMERS if subprocess.run(['systemctl', 'is-active', '--quiet', t]).returncode == 0]
    try:
        if timers:
            run('systemctl', 'stop', *timers)
        run('systemctl', 'is-active', '--quiet', SERVICE)
        started = time.monotonic()
        try:
            run('systemctl', 'stop', SERVICE)
            locked = snapshot(LIVE)
            require(locked[0] == games, 'busy or changed')
            require(mode == 'reconnect' or locked[1:] == (0, 0), 'busy')
            # Last committed writes after graceful shutdown, never copied over live data.
            backup(dest / 'final.sqlite')
            point(target)
            run('systemctl', 'start', SERVICE)
            health(target, games)
        except BaseException:
            point(old)
            run('systemctl', 'restart', SERVICE)
            health(old, games)
            raise
        print('cutover_ms', int((time.monotonic() - started) * 1000), 'counts', locked[1:], snapshot(LIVE)[1:])
    finally:
        if timers:
            run('systemctl', 'start', *timers)


def deploy(raw, sha, mode, recheck):
    require(mode in ('preview', 'safe', 'idle', 'reconnect') and re.fullmatch('[0-9a-f]{40}', sha), 'request')
    os.umask(0o077)
    old = CURRENT.resolve(strict=True)
    require(old.parent == RELEASES and CURRENT.is_symlink(), 'layout')
    run('sha256sum', '--quiet', '-c', 'SHA256SUMS', cwd=old)
    files = unpack(raw)
    target = RELEASES / sha
    with delivery_lock():
        migrations = prepare(files, old, target)
        games, rooms, matches = snapshot(LIVE)
        print('before', len(games), rooms, matches)
        status = health(old, games)
        if target == old:
            return 'current'
        hot = False
        if mode == 'safe':
            require(status.get('platformHot') is True, 'update platform runtime first')
        if mode in ('safe', 'reconnect') and status.get('platformHot') is True:
            hot = shell_only(files, old)
            if not hot and can_roll(files, old, status):
                hot = status.get('platformCanRoll') is True
                if not hot and mode == 'safe':
                    return 'draining'
            if not hot and mode == 'safe' and (rooms or matches):
                return 'waiting'
        require(mode != 'idle' or not (rooms or matches), 'busy')
        with tempfile.TemporaryDirectory(dir=BACKUPS) as tmp:
            db = Path(tmp) / 'copy.sqlite'
            backup(db)
            preflight(target, db, games, migrations, old)
        if mode == 'preview':
            return 'verified'
        if hot:
            return publish_shell(target, old, games, recheck)
        saved = Path(tempfile.mkdtemp(prefix='platform-' + sha[:12] + '-', dir=BACKUPS))
        media = LIVE.with_name(LIVE.name + '.assets')
        require(not media.is_symlink(), 'assets')
        shutil.copytree(media, saved / 'table.sqlite.assets', symlinks=True)
        (saved / 'previous').write_text(old.name + '\n')
        recheck()
        if mode == 'safe':
            with reserve_idle():
                now = snapshot(LIVE)
                require(CURRENT.resolve() == old and games == now[0], 'busy or changed')
                if now[1:] != (0, 0):
                    return 'waiting'
                switch(target, old, games, mode, saved)
            print('backup', saved.name)
            return 'deployed'
        now = snapshot(LIVE)
        require(CURRENT.resolve() == old and games == now[0], 'busy or changed')
        require(mode == 'reconnect' or now[1:] == (0, 0), 'busy')
        switch(target, old, games, mode, saved)
        print('backup', saved.name)
        return 'deployed'
