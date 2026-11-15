"""No network or Docker needed: verify the release gate and rollback boundary."""
import importlib.util
import io
from pathlib import Path
import signal
import tarfile
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('release', Path(__file__).parents[2] / 'deploy/lightsail-release.py')
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)
SHA = 'a' * 40
TOKEN = 'ghs_' + 'f' * 36
requires_data_filter = unittest.skipUnless(
    hasattr(tarfile, 'data_filter'),
    'Deployment requires Python 3.12+ tarfile data-filter support',
)


class ReleaseTests(unittest.TestCase):
    def test_health_verifies_assets_on_the_production_hostname(self):
        asset = b'export const release = "current";\n'

        def open_url(url, timeout):
            if url == 'https://schematica.bionicloud.net/healthz':
                response = io.BytesIO(b'{"status":"ok"}')
                response.status = 200
                return response
            if url == 'https://schematica.bionicloud.net/src/engineering.js':
                return io.BytesIO(asset)
            raise OSError('The former hostname no longer resolves')

        with tempfile.TemporaryDirectory() as folder:
            deployed = Path(folder)
            (deployed / 'src').mkdir()
            (deployed / 'src/engineering.js').write_bytes(asset)
            with patch.object(release.urllib.request, 'urlopen', side_effect=open_url), patch.object(release.time, 'sleep'):
                release.healthy(deployed)

    def test_gate_rejects_stale_main(self):
        with patch.object(release, 'api', return_value={'sha': 'b' * 40}):
            with self.assertRaises(ValueError):
                release.eligible(SHA, TOKEN)

    def test_gate_requires_latest_successful_push_from_this_repository(self):
        good = {'id': 1, 'head_sha': SHA, 'head_branch': 'main', 'event': 'push',
                'head_repository': {'full_name': release.REPO}, 'status': 'completed', 'conclusion': 'success'}
        for runs, allowed in [([good], True), ([], False),
                              ([good, dict(good, id=2, conclusion='failure')], False),
                              ([dict(good, event='pull_request')], False),
                              ([dict(good, head_repository={'full_name': 'someone/fork'})], False)]:
            with self.subTest(runs=runs), patch.object(release, 'api', side_effect=[{'sha': SHA}, {'workflow_runs': runs}]):
                if allowed:
                    release.eligible(SHA, TOKEN)
                else:
                    with self.assertRaises(ValueError):
                        release.eligible(SHA, TOKEN)

    @requires_data_filter
    def test_bad_input_never_reaches_deployment(self):
        try:
            with patch.object(release.sys, 'argv', ['deploy']), patch.object(release.sys, 'stdin', io.StringIO('{"sha":"main; shell","token":"' + TOKEN + '"}\n')), patch.object(release, 'deploy') as deploy:
                with self.assertRaises(ValueError):
                    release.main()
                deploy.assert_not_called()
        finally:
            signal.alarm(0)

    def simulate(self, failure=None, public_archive=False):
        with tempfile.TemporaryDirectory() as folder:
            base = Path(folder).resolve()
            previous = base / 'releases' / 'old'
            previous.mkdir(parents=True)
            (previous / '.env').write_text('SCHEMATICA_DOMAIN=schematica.bionicloud.net\n')
            (previous / 'REVISION').write_text('b' * 40)
            (base / 'current').symlink_to(previous)
            archive_ref = SHA[:7] if public_archive else SHA
            prefix = f'{release.REPO.replace("/", "-")}-{archive_ref}/'
            archive = io.BytesIO()
            with tarfile.open(fileobj=archive, mode='w:gz') as tar:
                root = tarfile.TarInfo(prefix.rstrip('/'))
                root.type = tarfile.DIRTYPE
                tar.addfile(root)
                entry = tarfile.TarInfo(prefix + 'compose.yaml')
                entry.size = 0
                tar.addfile(entry, io.BytesIO())
                env = tarfile.TarInfo(prefix + '.env')
                env.size = len('SCHEMATICA_DOMAIN=evil.example\n')
                tar.addfile(env, io.BytesIO(b'SCHEMATICA_DOMAIN=evil.example\n'))
            archive.seek(0)
            calls = []
            overrides = []

            def compose(path, *args, **kwargs):
                calls.append((path, args, kwargs))
                if kwargs.get('override'):
                    overrides.append(kwargs['override'].read_text())
                if failure in ('activation', 'rollback') and args[0] == 'up' and path != previous:
                    raise RuntimeError('activation failed')
                if failure == 'rollback' and args[0] == 'up' and path == previous:
                    raise RuntimeError('rollback failed')

            def run(*args, **kwargs):
                if failure == 'tests' and args[:2] == ('docker', 'run'):
                    raise RuntimeError('tests failed')
                return 'old-image-id' if kwargs.get('capture') else None

            def healthy(path):
                self.assertEqual((base / 'current').resolve(), previous)
                if failure == 'health' and path != previous:
                    raise RuntimeError('health failed')
            with patch.object(release, 'prune') as prune, patch.object(release, 'BASE', base), patch.object(release, 'eligible') as gate, patch.object(release, 'github_open', return_value=archive), patch.object(release, 'run', side_effect=run), patch.object(release, 'compose', side_effect=compose), patch.object(release, 'healthy', side_effect=healthy):
                if failure == 'gate':
                    gate.side_effect = [None, ValueError('main changed during build')]
                if failure:
                    with self.assertRaises((RuntimeError, ValueError)):
                        release.deploy(SHA, TOKEN)
                    self.assertEqual((base / 'current').resolve(), previous)
                    attempts = [p for p in (base / 'releases').iterdir() if p != previous]
                    if failure == 'rollback':
                        self.assertEqual(len(attempts), 1, 'a release whose rollback failed stays for inspection')
                    else:
                        self.assertEqual(attempts, [], 'a failed attempt never becomes a rollback target')
                    self.assertFalse((base / 'previous').exists())
                else:
                    release.deploy(SHA, TOKEN)
                    self.assertEqual((base / 'current' / 'REVISION').read_text().strip(), SHA)
                    self.assertEqual((base / 'current' / '.env').read_text(), 'SCHEMATICA_DOMAIN=schematica.bionicloud.net\n')
                    self.assertEqual((base / 'previous').resolve(), previous, 'the manual rollback target is recorded')
                builds = [c for c in calls if c[1][0] == 'build']
                if builds:
                    self.assertEqual(builds[0][1], ('build', '--pull', '--build-arg', f'SCHEMATICA_RELEASE={SHA}', 'app'),
                                     'the image carries the release commit and the current base image')
                verbs = [c[1][0] for c in calls if c[0] != previous]
                if 'up' in verbs:
                    self.assertLess(verbs.index('pull'), verbs.index('up'), 'Caddy is refreshed before activation')
                    self.assertEqual(next(c[1] for c in calls if c[1][0] == 'pull'), ('pull', 'web'))
                self.assertEqual(prune.called, failure is None, 'only a healthy activation prunes')
                rollback = [c for c in calls if c[0] == previous and c[1][0] == 'up']
                if failure in ('tests', 'gate'):
                    self.assertFalse(any(c[1][0] == 'up' for c in calls))
                self.assertEqual(bool(rollback), failure in ('activation', 'health', 'rollback'))
                if rollback:
                    self.assertIn('--no-build', rollback[0][1])
                    self.assertIsNotNone(rollback[0][2]['override'])
                    self.assertIn(f'image: schematica-rollback:{SHA[:12]}', overrides[0])
                    self.assertIn(f'image: schematica-rollback-web:{SHA[:12]}', overrides[0], 'the previous Caddy image comes back too')

    @requires_data_filter
    def test_success_switches_current_only_after_health(self):
        self.simulate()

    @requires_data_filter
    def test_public_archive_switches_current_after_health(self):
        self.simulate(public_archive=True)

    @requires_data_filter
    def test_activation_failure_restores_previous_image(self):
        self.simulate('activation')

    @requires_data_filter
    def test_public_health_failure_restores_previous_image(self):
        self.simulate('health')

    @requires_data_filter
    def test_failed_rollback_keeps_the_attempt_for_inspection(self):
        self.simulate('rollback')

    @requires_data_filter
    def test_test_failure_leaves_live_release_untouched(self):
        self.simulate('tests')

    @requires_data_filter
    def test_main_changing_during_build_prevents_activation(self):
        self.simulate('gate')

    def test_prune_keeps_current_previous_and_newest_rollback_images(self):
        with tempfile.TemporaryDirectory() as folder:
            base = Path(folder).resolve()
            releases = base / 'releases'
            names = ['20261101-000000-old', '20261102-000000-older', '20261103-000000-prev', '20261104-000000-cur']
            for name in names:
                (releases / name).mkdir(parents=True)
            calls = []

            def run(*args, capture=False):
                calls.append(args)
                if args[:2] == ('docker', 'images'):
                    return f'{SHA[:12]} bbbbbbbbbbbb cccccccccccc'
                return '' if capture else None
            with patch.object(release, 'BASE', base), patch.object(release, 'run', side_effect=run):
                release.prune(releases / names[3], releases / names[2], SHA)
            self.assertEqual(sorted(p.name for p in releases.iterdir()), names[2:])
            removals = [c for c in calls if c[:2] == ('docker', 'rmi')]
            self.assertEqual(removals, [('docker', 'rmi', 'schematica-rollback:bbbbbbbbbbbb', 'schematica-rollback:cccccccccccc'),
                                        ('docker', 'rmi', 'schematica-rollback-web:bbbbbbbbbbbb', 'schematica-rollback-web:cccccccccccc')],
                             'the newest rollback images, tagged with the live commit, stay')
            self.assertIn(('docker', 'image', 'prune', '--force'), calls)
            self.assertIn(('docker', 'builder', 'prune', '--force'), calls)

    def test_prune_failure_never_fails_a_finished_deployment(self):
        with tempfile.TemporaryDirectory() as folder:
            base = Path(folder).resolve()
            (base / 'releases' / 'cur').mkdir(parents=True)
            with patch.object(release, 'BASE', base), patch.object(release, 'run', side_effect=RuntimeError('docker unavailable')):
                release.prune(base / 'releases' / 'cur', base / 'releases' / 'cur', SHA)
            self.assertTrue((base / 'releases' / 'cur').is_dir())


if __name__ == '__main__':
    unittest.main()
