"""Pure policy and failure-path tests. Never contact GitHub or systemd."""
import io
import json
import os
import sqlite3
import shutil
import sys
import tarfile
import tempfile
import unittest
import zipfile
from pathlib import Path
from contextlib import closing
from unittest.mock import Mock, patch

if os.name == 'nt':
    sys.modules['fcntl'] = Mock()
import platform_gate as gate
import platform_release as rel

SHA = '1' * 40
OTHER = '2' * 40
SUM = rel.digest(b'zip')


def claims():
    return dict(repository=gate.REPO, repository_id=str(gate.REPO_ID),
                repository_owner_id=str(gate.OWNER), actor_id=str(gate.OWNER),
                event_name='workflow_dispatch', run_attempt='1', run_id='123', ref='refs/heads/main',
                workflow_ref=gate.REPO + '/' + gate.WORKFLOW + '@refs/heads/main',
                workflow_sha=SHA, sha=SHA, runner_environment='github-hosted', iat=10, exp=310,
                aud=f'nan-platform:99:preview:{SHA}:sha256:{SUM}')


def api():
    owner = {'id': gate.OWNER}
    repo = {'id': gate.REPO_ID}
    return {
        'git/ref/heads/main': {'object': {'sha': SHA}},
        'actions/runs/123': dict(path=gate.WORKFLOW, event='workflow_dispatch', run_attempt=1,
                                 head_branch='main', head_sha=SHA, head_repository=repo, status='in_progress',
                                 actor=owner, triggering_actor=owner, display_title='platform 99 preview'),
        'actions/runs/99': dict(path='.github/workflows/verify.yml', head_sha=SHA, head_repository=repo,
                                head_branch='main', event='workflow_dispatch', conclusion='success'),
        f'actions/runs/99/artifacts?name=platform-{SHA}':
            dict(total_count=1, artifacts=[dict(name='platform-' + SHA, expired=False,
                                                workflow_run={'id': 99}, digest='sha256:' + SUM)])
    }


def archive(path, kind=tarfile.REGTYPE, data=b'ok', checksum=None):
    compressed = io.BytesIO()
    record = (checksum or rel.digest(data)) + '  ' + path + '\n'
    with tarfile.open(fileobj=compressed, mode='w:gz') as tar:
        for name, body in ((path, data), ('SHA256SUMS', record.encode())):
            member = tarfile.TarInfo('./' + name)
            member.size = len(body)
            if name == path:
                member.type = kind
            tar.addfile(member, io.BytesIO(body))
    raw = io.BytesIO()
    with zipfile.ZipFile(raw, 'w') as z:
        z.writestr('platform.tgz', compressed.getvalue())
    return raw.getvalue()


class RuntimeComparisonTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        current = Path(tmp.name)
        self.inventory = current / 'SHA256SUMS'
        shipped = ['dist/app.js', 'server/app.js', 'web/index.html', 'tools/admin.js',
                   'tools/delivery/trust.js', 'docs/discovery.json', 'docs/integration.md']
        self.inventory.write_text(''.join(f'{SUM}  {name}\n' for name in shipped))
        self.enter_patch(gate, 'CURRENT', current)
        self.data = api()
        self.data['git/ref/heads/main']['object']['sha'] = OTHER
        self.data['actions/runs/123']['head_sha'] = OTHER
        self.args = (dict(claims(), sha=OTHER, workflow_sha=OTHER), '99', 'preview', SHA, SUM)
        self.enter_patch(gate, 'github', self.data.__getitem__)
        self.left, self.right = [], []
        self.data['git/trees/' + SHA] = dict(truncated=False, tree=self.left)
        self.data['git/trees/' + OTHER] = dict(truncated=False, tree=self.right)
        for root in ('web', 'server', 'migrations', 'sdk', 'tools', '.github', 'docs', 'projects'):
            self.pair(root, '040000')
        for path in ('package-lock.json', 'package.json', '.gitattributes'):
            self.pair(path)

    def enter_patch(self, obj, name, value):
        context = patch.object(obj, name, value)
        context.start()
        self.addCleanup(context.stop)

    def pair(self, path, mode='100644'):
        item = dict(path=path, mode=mode, sha=rel.digest(path.encode())[:40])
        self.left.append(item)
        self.right.append(item.copy())

    def change(self, name):
        old = next(item for item in self.left if item['path'] == name)
        new = next(item for item in self.right if item['path'] == name)
        new['sha'] = rel.digest(('new ' + name).encode())[:40]
        return old, new

    def mixed(self, root, names):
        old, new = self.change(root)
        trees = []
        for item in (old, new):
            entries = [dict(path=name, mode='100644', sha=SHA) for name in names]
            self.data['git/trees/' + item['sha'] + '?recursive=1'] = dict(truncated=False, tree=entries)
            trees.append(entries)
        return trees

    def test_review_docs_tests_and_games_do_not_expire_successful_build(self):
        self.change('projects')
        for path in ('tests', 'deploy', '.agents'):
            self.pair(path, '040000')
            self.change(path)
        self.right.append(dict(path='README.md', mode='100644', sha=OTHER))
        for root, names in [
                ('.github', ['workflows/verify.yml', 'workflows/review.yml', 'codex-review.mjs']),
                ('docs', ['discovery.json', 'integration.md', 'delivery.md']),
                ('tools', ['build.js', 'production.js', 'admin.js', 'delivery/trust.js', 'delivery/publish.js'])]:
            _, new = self.mixed(root, names)
            new[-1]['sha'] = OTHER
        gate.verify_build(*self.args)
        # Equality of inputs never authorizes a different archive or expired artifact.
        with self.assertRaisesRegex(ValueError, 'artifact'):
            gate.verify_build(*self.args[:-1], '0' * 64)
        self.data[f'actions/runs/99/artifacts?name=platform-{SHA}']['artifacts'][0]['expired'] = True
        with self.assertRaisesRegex(ValueError, 'artifact'):
            gate.verify_build(*self.args)

    def test_preview_then_idle_after_review_merge(self):
        # A verified preview binds the old build. A fresh owner dispatch on a
        # newer main can reuse it, but a release input in the same merge blocks it.
        with patch.object(gate, 'github', api().__getitem__):
            gate.verify_build(claims(), *gate.check_claims(claims(), b'zip'))
        self.data['actions/runs/456'] = dict(self.data['actions/runs/123'], display_title='platform 99 idle')
        request = dict(self.args[0], run_id='456', aud=f'nan-platform:99:idle:{SHA}:sha256:{SUM}')
        args = gate.check_claims(request, b'zip')
        _, workflows = self.mixed('.github', ['workflows/verify.yml', 'workflows/review.yml'])
        workflows[-1]['sha'] = OTHER
        _, docs = self.mixed('docs', ['discovery.json', 'integration.md', 'delivery.md'])
        docs[-1]['sha'] = OTHER
        gate.verify_build(request, *args)
        docs[1]['sha'] = OTHER
        with self.assertRaisesRegex(ValueError, 'stale platform'):
            gate.verify_build(request, *args)

    def test_runtime_and_dependencies_invalidate(self):
        for name in ('web', 'server', 'sdk', 'migrations', 'package.json', 'package-lock.json', '.gitattributes'):
            old, new = self.change(name)
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'stale platform'):
                gate.verify_build(*self.args)
            new.update(old)
        self.right.append(dict(path='.npmrc', mode='100644', sha=OTHER))
        with self.assertRaisesRegex(ValueError, 'stale platform'):
            gate.verify_build(*self.args)

    def test_packaged_docs_tools_and_build_inputs_invalidate(self):
        for root, names in [
                ('.github', ['workflows/verify.yml']),
                ('docs', ['discovery.json', 'integration.md']),
                ('tools', ['build.js', 'production.js', 'admin.js', 'delivery/trust.js'])]:
            old, new = self.mixed(root, names)
            for entry in new:
                with self.subTest(path=entry['path']), self.assertRaisesRegex(ValueError, 'stale platform'):
                    entry['sha'] = OTHER
                    gate.verify_build(*self.args)
                entry['sha'] = SHA
            new[-1]['mode'] = '120000'
            with self.assertRaisesRegex(ValueError, 'stale platform'):
                gate.verify_build(*self.args)
            new.pop()
            with self.assertRaisesRegex(ValueError, 'stale platform'):
                gate.verify_build(*self.args)
            new.append(old[-1].copy())

    def test_new_cli_is_checked_before_first_install(self):
        _, new = self.mixed('tools', ['build.js', 'production.js', 'admin.js', 'delivery/trust.js'])
        new.append(dict(path='logs.js', mode='100644', sha=OTHER))
        self.assertFalse(gate.same_runtime(SHA, OTHER))
        self.assertFalse(gate.same_runtime(OTHER, SHA))

    def test_incomplete_trees_or_inventory_stop_deployment(self):
        _, new = self.mixed('docs', ['discovery.json', 'integration.md'])
        nested = next(x for x in self.data.values() if x.get('tree') is new)
        for item in (nested, self.data['git/trees/' + OTHER]):
            item['truncated'] = True
            with self.assertRaisesRegex(ValueError, 'incomplete tree'):
                gate.verify_build(*self.args)
            item['truncated'] = False
        self.inventory.write_text('')
        with self.assertRaisesRegex(ValueError, 'inventory'):
            gate.verify_build(*self.args)

    def test_main_advances_during_dispatch(self):
        self.data['actions/runs/123']['head_sha'] = SHA
        _, new = self.mixed('.github', ['workflows/verify.yml', 'workflows/deploy-platform.yml', 'review.mjs'])
        new[-1]['sha'] = OTHER
        gate.check_main(claims())
        responses = iter([OTHER, '3' * 40])

        def moving_head(route):
            if route == 'git/ref/heads/main':
                return {'object': {'sha': next(responses)}}
            return self.data[route]

        with patch.object(gate, 'github', moving_head), self.assertRaisesRegex(ValueError, 'main moved'):
            gate.check_main(claims())
        new[1]['sha'] = OTHER
        with self.assertRaisesRegex(ValueError, 'main moved'):
            gate.check_main(claims())
        new[1]['sha'] = SHA
        self.change('web')
        with self.assertRaisesRegex(ValueError, 'main moved'):
            gate.check_main(claims())


class DeploymentTest(unittest.TestCase):
    def test_identity_and_payload_are_bound(self):
        c = claims()
        self.assertEqual(gate.check_claims(c, b'zip'), ('99', 'preview', SHA, SUM))
        for k in ('repository', 'repository_id', 'repository_owner_id', 'actor_id', 'event_name',
                  'run_attempt', 'ref', 'workflow_ref', 'runner_environment', 'workflow_sha', 'aud'):
            with self.subTest(k=k), self.assertRaises(ValueError):
                gate.check_claims({**c, k: 'untrusted'}, b'zip')
        with self.assertRaises(ValueError):
            gate.check_claims(c, b'other')

    def test_fresh_owner_run_and_exact_build(self):
        c = claims()
        args = gate.check_claims(c, b'zip')
        with patch.object(gate, 'github', side_effect=api().__getitem__):
            gate.verify_build(c, *args)
            with self.assertRaises(ValueError):
                gate.verify_build(c, '99', 'reconnect', SHA, SUM)
            with self.assertRaises(ValueError):
                gate.verify_build(c, '99', 'preview', SHA, '0' * 64)
        for route, changes in [('actions/runs/123', dict(triggering_actor={'id': 0})),
                               ('actions/runs/123', dict(status='completed')),
                               ('actions/runs/99', dict(conclusion='failure')),
                               ('actions/runs/99', dict(event='pull_request')),
                               ('actions/runs/99', dict(path='other.yml'))]:
            data = api()
            data[route].update(changes)
            with patch.object(gate, 'github', side_effect=data.__getitem__), self.assertRaises(ValueError):
                gate.verify_build(c, *args)

    def test_no_unsafe_files_or_checksum_drift(self):
        self.assertEqual(rel.unpack(archive('web/index.html'))['web/index.html'], b'ok')
        for raw in (archive('../bad'), archive('/bad'), archive('web/a', tarfile.SYMTYPE),
                    archive('web/a', tarfile.LNKTYPE), archive('web/a', checksum='0' * 64)):
            with self.assertRaises(ValueError):
                rel.unpack(raw)

    def test_manual_migration_and_dependencies(self):
        for name in ('migrations/005.sql', 'package-lock.json', 'package.json'):
            files = rel.unpack(archive(name))
            with tempfile.TemporaryDirectory() as tmp:
                old = Path(tmp)
                for key, data in files.items():
                    (old / key).parent.mkdir(exist_ok=True)
                    (old / key).write_bytes(data)
                rel.compatible(files, old)
                with self.assertRaises(ValueError):
                    rel.compatible(dict(files, extra=b'x'), old)
                with self.assertRaises(ValueError):
                    rel.compatible({**files, name: b'change'}, old)

    def test_additive_log_release_and_rollback_schema(self):
        migration = (Path(__file__).resolve().parents[1] / 'migrations/014.sql').read_bytes()
        with tempfile.TemporaryDirectory() as tmp:
            old = Path(tmp).resolve()
            (old / 'migrations').mkdir()
            original = {'migrations/013.sql': b'-- previous', 'package-lock.json': b'lock',
                        'package.json': b'{"scripts":{"start":"node server/start.js"}}'}
            for name, data in original.items():
                (old / name).write_bytes(data)
            (old / 'SHA256SUMS').write_text(''.join(f'{SUM}  {name}\n' for name in original))
            pkg = json.loads(original['package.json'])
            pkg['scripts']['logs'] = 'node tools/logs.js'
            files = {**original, 'server/logger.js': b'', 'sdk/log.d.ts': b'', 'tools/logs.js': b'',
                     'package.json': json.dumps(pkg).encode(), 'migrations/014.sql': migration}
            migrations = rel.compatible(files, old)
            self.assertEqual(set(migrations['014.sql']), {'log_keys', 'log_overrides'})
            for path, data in [('package-lock.json', b'changed'), ('migrations/013.sql', migration),
                               ('migrations/014.sql', migration + b'DELETE FROM rooms;'),
                               ('migrations/014.sql', migration + b'ALTER TABLE rooms ADD x TEXT;'),
                               ('migrations/016.sql', migration), ('node_modules/pkg.js', b''),
                               ('package.json', files['package.json'].replace(b'logs.js', b'logs.js && cmd')),
                               ('package.json', files['package.json'].replace(b'"logs"', b'"postinstall"'))]:
                with self.subTest(path=path), self.assertRaises(ValueError):
                    rel.compatible({**files, path: data}, old)
            db, copy = old / 'before.sqlite', old / 'copy.sqlite'
            with closing(sqlite3.connect(db)) as con:
                con.executescript('CREATE TABLE migrations(name TEXT, applied INTEGER); CREATE TABLE rooms(id);')
            shutil.copyfile(db, copy)
            with closing(sqlite3.connect(copy)) as con:
                con.executescript(migration.decode() + "INSERT INTO migrations VALUES('014.sql', 1);")
            rel.verify_schema(db, copy, migrations)
            with closing(sqlite3.connect(copy)) as con:
                con.executescript('DROP TABLE rooms;')
            with self.assertRaisesRegex(ValueError, 'schema mismatch'):
                rel.verify_schema(db, copy, migrations)

    def test_reasons_are_safe_and_specific(self):
        self.assertEqual(gate.failure_reason(ValueError('busy')), 'busy')
        self.assertEqual(gate.failure_reason(ValueError('migration review')), 'migration')
        self.assertEqual(gate.failure_reason(ValueError('unexpected sensitive message')), 'host')

    def test_rollback_preserves_db_and_restores_timers(self):
        with patch.object(rel.subprocess, 'run', return_value=Mock(returncode=0)), \
                patch.object(rel, 'run') as run, patch.object(rel, 'point') as point, \
                patch.object(rel, 'backup') as backup, patch.object(rel, 'snapshot', return_value=([], 2, 1)), \
                patch.object(rel, 'health', side_effect=[RuntimeError('health'), None]) as health:
            with self.assertRaisesRegex(RuntimeError, 'health'):
                rel.switch(SHA, OTHER, [], 'reconnect', Path('saved'))
            self.assertEqual([x.args[0] for x in point.call_args_list], [SHA, OTHER])
            backup.assert_called_once_with(Path('saved/final.sqlite'))
            health.assert_called_with(OTHER, [])
            run.assert_called_with('systemctl', 'start', *rel.TIMERS)

    def test_safe_mode_bound_to_owner_and_exact_operation(self):
        c = dict(claims(), aud=f'nan-platform:99:safe:{SHA}:sha256:{SUM}')
        self.assertEqual(gate.check_claims(c, b'zip'), ('99', 'safe', SHA, SUM))
        with patch.object(gate, 'github', side_effect=api().__getitem__), self.assertRaises(ValueError):
            gate.verify_build(c, '99', 'safe', SHA, SUM)

    def test_feedback_document_tracks_host_opt_in(self):
        original = b'<head>/static/hash/app.js</head><body></body>'
        enabled = b'<head>/static/hash/app.js<meta name="nan-feedback" content="1"></head><body></body>'
        with tempfile.TemporaryDirectory() as tmp, patch.object(rel, 'FEEDBACK_CONFIG', Path(tmp) / '50-feedback.conf'):
            self.assertEqual(rel.expected_document(original), original)
            rel.FEEDBACK_CONFIG.touch()
            self.assertEqual(rel.expected_document(original), enabled)
            for invalid in (enabled, b'<head>', original + b'</head>'):
                with self.assertRaisesRegex(ValueError, 'feedback document'):
                    rel.expected_document(invalid)

    def test_only_shell_files_are_eligible(self):
        with tempfile.TemporaryDirectory() as tmp:
            old = Path(tmp)
            files = {k: b'new' for k in rel.SHELL}
            self.assertFalse(rel.shell_only({**files, 'server/new.js': b''}, old))
            for path in ('server/app.js', 'sdk/client.js', 'web/mic.js', 'docs/discovery.json'):
                (old / path).parent.mkdir(exist_ok=True)
                (old / path).write_bytes(b'old')
                files[path] = b'old'
                self.assertTrue(rel.shell_only(files, old))
                self.assertFalse(rel.shell_only({**files, path: b'changed'}, old))

    def test_rolling_only_for_paired_business_sources_and_bundle(self):
        with tempfile.TemporaryDirectory() as tmp:
            old = Path(tmp)
            guard = ['server/app.js', 'server/realtime.js', 'migrations/014.sql']
            files = {k: b'old' for k in [*rel.LOGIC, rel.BUNDLE, *guard]}
            for path, data in files.items():
                (old / path).parent.mkdir(exist_ok=True)
                (old / path).write_bytes(data)
            status = {'platformLogic': rel.digest(b'old')}
            files[rel.BUNDLE] = b'new'
            self.assertFalse(rel.shell_only(files, old))
            self.assertFalse(rel.can_roll(files, old, status))
            self.assertTrue(rel.NEW_FILE.fullmatch(rel.BUNDLE))
            self.assertFalse(rel.NEW_FILE.fullmatch('dist/other.cjs'))
            for source in rel.LOGIC:
                change = {**files, source: b'new', 'dist/app.js': b'new'}
                self.assertTrue(rel.can_roll(change, old, status))
                self.assertFalse(rel.can_roll(change, old, {}))
                for other in [*guard, 'server/new.js']:
                    self.assertFalse(rel.can_roll({**change, other: b'new'}, old, status))

    def test_live_matches_do_not_force_a_restart_or_a_third_generation(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(rel, 'BACKUPS', Path(tmp)), \
                patch.object(rel, 'CURRENT') as current, patch.object(rel, 'run'), \
                patch.object(rel, 'delivery_lock'), patch.object(rel, 'unpack'), \
                patch.object(rel, 'prepare'), patch.object(rel, 'backup'), patch.object(rel, 'preflight'), \
                patch.object(rel, 'switch') as switch, patch.object(rel, 'health') as health, \
                patch.object(rel, 'shell_only', return_value=False), patch.object(rel, 'can_roll', return_value=True), \
                patch.object(rel, 'snapshot', return_value=([], 3, 2)), patch.object(rel, 'point') as point:
            current.resolve.return_value = rel.RELEASES / OTHER
            health.return_value = {'platformHot': True, 'platformCanRoll': False}
            self.assertEqual(rel.deploy(b'zip', SHA, 'safe', Mock()), 'draining')
            point.assert_not_called()
            health.return_value['platformCanRoll'] = True
            self.assertEqual(rel.deploy(b'zip', SHA, 'safe', Mock()), 'deployed')
            point.assert_called_once_with(rel.RELEASES / SHA)
            self.assertEqual(rel.deploy(b'zip', SHA, 'reconnect', Mock()), 'deployed')
            self.assertEqual(point.call_count, 2)
            switch.assert_not_called()

    def test_hot_update_preserves_service_and_reverts_on_failed_check(self):
        with patch.object(rel, 'CURRENT') as current, patch.object(rel, 'snapshot', return_value=([], 2, 1)), \
                patch.object(rel, 'point') as point, patch.object(rel, 'run') as run, \
                patch.object(rel, 'health', side_effect=[None, RuntimeError('bad shell'), None]) as health:
            current.resolve.return_value = OTHER
            recheck = Mock()
            self.assertEqual(rel.publish_shell(SHA, OTHER, [], recheck), 'deployed')
            with self.assertRaisesRegex(RuntimeError, 'bad shell'):
                rel.publish_shell(SHA, OTHER, [], recheck)
            self.assertEqual([x.args[0] for x in point.call_args_list], [SHA, SHA, OTHER])
            health.assert_called_with(OTHER, [], shell=True)
            self.assertEqual(recheck.call_count, 2)
            run.assert_not_called()

    def test_backend_wait_recheck_and_room_reservation(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(rel, 'BASE', Path(tmp)), \
                patch.object(rel, 'BACKUPS', Path(tmp)), patch.object(rel, 'LIVE', Path(tmp) / 'test.db'), \
                patch.object(rel, 'CURRENT') as current, patch.object(rel, 'run'), \
                patch.object(rel, 'delivery_lock'), patch.object(rel, 'unpack'), \
                patch.object(rel, 'prepare'), patch.object(rel, 'backup') as backup, \
                patch.object(rel, 'preflight'), patch.object(rel, 'switch') as switch, \
                patch.object(rel, 'health', return_value={'platformHot': True}) as health, \
                patch.object(rel, 'shell_only', return_value=False), patch.object(rel, 'snapshot') as snapshot:
            rel.LIVE.touch()
            rel.LIVE.with_name('test.db.assets').mkdir()
            current.resolve.return_value = rel.RELEASES / OTHER
            marker = rel.BASE / '.switching'
            recheck = Mock()
            busy, idle = ([], 1, 1), ([], 0, 0)
            snapshot.side_effect = [busy, idle, busy, idle, idle, idle]
            self.assertEqual(rel.deploy(b'zip', SHA, 'safe', recheck), 'waiting')
            backup.assert_not_called()
            self.assertEqual(rel.deploy(b'zip', SHA, 'safe', recheck), 'waiting')
            self.assertFalse(marker.exists())
            switch.assert_not_called()
            switch.side_effect = lambda *args: self.assertTrue(marker.is_file())
            self.assertEqual(rel.deploy(b'zip', SHA, 'safe', recheck), 'deployed')
            self.assertFalse(marker.exists())
            switch.assert_called_once()
            health.return_value = {'ok': True}
            with self.assertRaisesRegex(ValueError, 'runtime'):
                rel.deploy(b'zip', SHA, 'safe', recheck)

    def test_new_room_blocks_idle_cutover(self):
        with patch.object(rel.subprocess, 'run', return_value=Mock(returncode=0)), \
                patch.object(rel, 'run'), patch.object(rel, 'point') as point, \
                patch.object(rel, 'snapshot', return_value=([], 1, 0)), patch.object(rel, 'health'):
            with self.assertRaisesRegex(ValueError, 'busy'):
                rel.switch(SHA, OTHER, [], 'idle', Path('saved'))
            point.assert_called_once_with(OTHER)


if __name__ == '__main__':
    unittest.main()
