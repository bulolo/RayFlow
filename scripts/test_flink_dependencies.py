"""Runtime installer regression checks; fake S3, no host JAR management or network."""
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'deploy/docker/flink/start-rayflow-standalone.sh'

class RuntimeDependencyInstallerTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name)
        self.flink = self.path / 'flink'
        for d in ['lib/rayflow', 'opt', 'plugins']:
            (self.flink / d).mkdir(parents=True)
        (self.flink / 'lib/flink-dist-2.2.1.jar').touch()
        (self.flink / 'opt/flink-s3-fs-hadoop-2.2.1.jar').touch()
        (self.flink / 'lib/rayflow/old.jar').write_bytes(b'existing installation')
        self.s3 = self.path / 's3'
        self.profile = self.s3 / 'flink-runtime/flink-2.2.1'
        self.profile.mkdir(parents=True)
        self.content = b'verified artifact snapshot'
        self.digest = hashlib.sha256(self.content).hexdigest()
        self.key = f'flink-runtime/flink-2.2.1/{self.digest}/component.jar'
        jar = self.s3 / self.key
        jar.parent.mkdir(parents=True)
        jar.write_bytes(self.content)
        self.entry = f'{self.digest}\tcomponent.jar\t{self.key}\n'
        self.manifest('rayflow-flink-runtime-v1\t2.2.1\t1\n' + self.entry)
        tools = self.path / 'bin'
        tools.mkdir()
        curl = tools / 'curl'
        curl.write_text('''#!/usr/bin/env python3
import os, pathlib, sys
args=sys.argv[1:]
output=args[args.index('--output')+1]
key=args[-1].split('/artifacts/',1)[1]
source=pathlib.Path(os.environ['FAKE_S3'])/key
if not source.exists(): sys.exit(22)
with open(os.environ['CURL_LOG'], 'a') as log: log.write(key+'\\n')
pathlib.Path(output).write_bytes(source.read_bytes())
''')
        curl.chmod(0o755)
        self.curl_log = self.path / 'curl.log'
        self.env = dict(os.environ, PATH=str(tools)+os.pathsep+os.environ['PATH'], FLINK_HOME=str(self.flink), FAKE_S3=str(self.s3), CURL_LOG=str(self.curl_log), RAYFLOW_VALIDATE_ONLY='1', RAYFLOW_FLINK_DEPENDENCY_PROFILE='flink-2.2.1', RAYFLOW_ARTIFACT_S3_ENDPOINT='http://s3.test', RAYFLOW_ARTIFACT_S3_BUCKET='artifacts', RAYFLOW_ARTIFACT_S3_ACCESS_KEY='test', RAYFLOW_ARTIFACT_S3_SECRET_KEY='test-secret')
        self.env.pop('RAYFLOW_RUNTIME_LIB_DIR', None)

    def manifest(self, text):
        (self.profile / 'manifest.tsv').write_text(text)

    def run_installer(self):
        return subprocess.run(['bash', str(SCRIPT)], env=self.env, capture_output=True, text=True, timeout=10)

    def test_installs_verified_bundle_and_plugin_without_host_mount(self):
        result = self.run_installer()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual(self.content, (self.flink / 'lib/rayflow/component.jar').read_bytes())
        self.assertFalse((self.flink / 'lib/rayflow/old.jar').exists())
        self.assertTrue((self.flink / 'plugins/s3-fs-hadoop/flink-s3-fs-hadoop-2.2.1.jar').is_symlink())
        self.assertNotIn('test-secret', result.stdout + result.stderr)

    def test_reuses_verified_bundle_when_manifest_is_unchanged(self):
        self.assertEqual(0, self.run_installer().returncode)
        result = self.run_installer()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn('Reusing 1 verified dependencies', result.stdout)
        requests = self.curl_log.read_text().splitlines()
        self.assertEqual(1, requests.count(self.key))
        self.assertEqual(2, requests.count('flink-runtime/flink-2.2.1/manifest.tsv'))

    def test_replaces_bundle_when_an_unlisted_jar_is_present(self):
        self.assertEqual(0, self.run_installer().returncode)
        (self.flink / 'lib/rayflow/stale.jar').write_bytes(b'stale')
        result = self.run_installer()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn('Installed 1 verified dependencies', result.stdout)
        self.assertFalse((self.flink / 'lib/rayflow/stale.jar').exists())
        self.assertEqual(1, self.curl_log.read_text().splitlines().count(self.key))

    def test_rejects_corruption_without_replacing_installed_bundle(self):
        (self.s3 / self.key).write_bytes(b'corrupt')
        result = self.run_installer()
        self.assertNotEqual(0, result.returncode)
        self.assertTrue((self.flink / 'lib/rayflow/old.jar').exists())

    def test_rejects_incomplete_or_duplicate_manifest(self):
        for text in ['rayflow-flink-runtime-v1\t2.2.1\t2\n'+self.entry, 'rayflow-flink-runtime-v1\t2.2.1\t2\n'+self.entry*2]:
            self.manifest(text)
            self.assertNotEqual(0, self.run_installer().returncode)
            self.assertTrue((self.flink / 'lib/rayflow/old.jar').exists())

    def test_rejects_version_mismatch_and_path_traversal(self):
        for text in ['rayflow-flink-runtime-v1\t2.3.0\t1\n'+self.entry, 'rayflow-flink-runtime-v1\t2.2.1\t1\n'+self.entry.replace('component.jar', '../outside.jar')]:
            self.manifest(text)
            self.assertNotEqual(0, self.run_installer().returncode)
            self.assertTrue((self.flink / 'lib/rayflow/old.jar').exists())

    def test_missing_manifest_never_starts_flink(self):
        (self.profile / 'manifest.tsv').unlink()
        self.assertNotEqual(0, self.run_installer().returncode)
        self.assertTrue((self.flink / 'lib/rayflow/old.jar').exists())

    def test_incremental_manifest_reuses_unchanged_jar_and_adds_only_new_jar(self):
        self.assertEqual(0, self.run_installer().returncode)
        content = b'new component'
        digest = hashlib.sha256(content).hexdigest()
        key = f'flink-runtime/flink-2.2.x/{digest}/new-1.0.jar'
        target = self.s3 / key
        target.parent.mkdir(parents=True)
        target.write_bytes(content)
        current = self.s3 / 'flink-runtime/flink-2.2.x/manifest.tsv'
        current.write_text('rayflow-flink-runtime-v1\t2.2.x\t2\t2.2.1\n' + self.entry + f'{digest}\tnew-1.0.jar\t{key}\n')
        result = self.run_installer()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual(1, self.curl_log.read_text().splitlines().count(self.key))
        self.assertEqual(content, (self.flink / 'lib/rayflow/new-1.0.jar').read_bytes())

    def test_enforces_manifest_minimum_runtime_version(self):
        self.manifest('rayflow-flink-runtime-v1\t2.2.x\t1\t2.2.2\n' + self.entry)
        self.assertNotEqual(0, self.run_installer().returncode)
        self.assertTrue((self.flink / 'lib/rayflow/old.jar').exists())

    def test_136_legacy_jars_start_without_first_s3_publication(self):
        (self.profile / 'manifest.tsv').unlink()
        source = self.path / 'legacy'
        (source / 'rayflow').mkdir(parents=True)
        for name in ['paimon-flink-2.2-1.4.0.jar', 'paimon-s3-1.4.0.jar',
                     'paimon-flink-action-1.4.0.jar', 'paimon-flink-cdc-1.4.0.jar',
                     'flink-shaded-hadoop-2-uber-2.8.3.jar', 'flink-sql-connector-mysql-cdc-3.6.0.jar',
                     'mysql-connector-java-8.0.27.jar', 'flink-sql-connector-kafka-5.0.0-2.2.jar']:
            (source / 'rayflow' / name).write_bytes(b'legacy jar')
        (source / 'custom').mkdir()
        (source / 'custom/business-1.0.jar').write_bytes(b'business jar')
        self.env['RAYFLOW_FLINK_LIB_SOURCE'] = str(source)
        result = self.run_installer()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn('Using existing 1.3.6-compatible Flink JARs', result.stdout)
        self.assertTrue((self.flink / 'lib/rayflow/business-1.0.jar').is_symlink())
        # A retained 1.3.6 container has no new artifact environment variables.
        for key in list(self.env):
            if key.startswith('RAYFLOW_ARTIFACT_S3_'):
                del self.env[key]
        result = self.run_installer()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn('Using existing 1.3.6-compatible Flink JARs', result.stdout)
        self.assertTrue((self.flink / 'lib/rayflow/business-1.0.jar').is_symlink())

    def test_s3_outage_reuses_last_verified_bundle(self):
        self.assertEqual(0, self.run_installer().returncode)
        (self.profile / 'manifest.tsv').unlink()
        result = self.run_installer()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn('Reusing 1 verified dependencies', result.stdout)
        self.assertEqual(1, self.curl_log.read_text().splitlines().count(self.key))

    def test_compose_and_helm_share_installer_with_production_upgrade_bridge(self):
        self.assertEqual(SCRIPT.read_text(), (ROOT / 'deploy/helm/rayflow/files/start-rayflow-standalone.sh').read_text())
        development = (ROOT / 'docker-compose.dev.yml').read_text()
        production = (ROOT / 'deploy/docker-compose.yml').read_text()
        self.assertNotIn('/opt/rayflow/flink-lib', development)
        self.assertIn('/opt/rayflow/flink-lib', production)
        for content in [development, production]:
            self.assertIn('start-rayflow-standalone.sh:/opt/flink/bin/rayflow-standalone.sh:ro', content)
            backend = content.split('  backend:', 1)[1].split('\n  worker:', 1)[0]
            self.assertNotIn('      flink:', backend)
        production_backend = production.split('  backend:', 1)[1].split('\n  worker:', 1)[0]
        self.assertIn('/var/run/docker.sock:/var/run/docker.sock', production_backend)
        self.assertIn('COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker', (ROOT / 'backend/Dockerfile.prod').read_text())
        make = (ROOT / 'Makefile').read_text()
        self.assertNotIn('prepare-flink-runtime', make)
        self.assertNotIn('setup-flink-paimon', make)

if __name__ == '__main__':
    unittest.main()
