"""Pure policy and failure-path tests. Never contact GitHub or systemd."""
import io
import os
import sys
import tarfile
import tempfile
import unittest
import zipfile
from pathlib import Path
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
        for route, changes in [('git/ref/heads/main', dict(object={'sha': OTHER})),
                               ('actions/runs/123', dict(triggering_actor={'id': 0})),
                               ('actions/runs/123', dict(status='completed')),
                               ('actions/runs/99', dict(conclusion='failure')),
                               ('actions/runs/99', dict(event='pull_request')),
                               ('actions/runs/99', dict(path='other.yml'))]:
            data = api()
            data[route].update(changes)
            with patch.object(gate, 'github', side_effect=data.__getitem__), self.assertRaises(ValueError):
                gate.verify_build(c, *args)

    def test_newer_game_only_commits(self):
        data = api()
        data['git/ref/heads/main']['object']['sha'] = OTHER
        data['actions/runs/123']['head_sha'] = OTHER
        for sha in (SHA, OTHER):
            data['git/trees/' + sha] = dict(truncated=False, tree=[
                dict(path='projects', mode='040000', sha=sha), dict(path='web', mode='040000', sha=SHA)])
        with patch.object(gate, 'github', side_effect=data.__getitem__):
            args = (dict(claims(), sha=OTHER), '99', 'preview', SHA, SUM)
            gate.verify_build(*args)
            data['git/trees/' + OTHER]['tree'][1]['sha'] = OTHER
            with self.assertRaises(ValueError):
                gate.verify_build(*args)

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

    def test_new_room_blocks_idle_cutover(self):
        with patch.object(rel.subprocess, 'run', return_value=Mock(returncode=0)), \
                patch.object(rel, 'run'), patch.object(rel, 'point') as point, \
                patch.object(rel, 'snapshot', return_value=([], 1, 0)), patch.object(rel, 'health'):
            with self.assertRaisesRegex(ValueError, 'busy'):
                rel.switch(SHA, OTHER, [], 'idle', Path('saved'))
            point.assert_called_once_with(OTHER)


if __name__ == '__main__':
    unittest.main()
