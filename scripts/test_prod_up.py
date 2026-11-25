"""Compose update boundary tests using a fake command; no Docker mutations."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
ADMIN_VERSION = json.loads((ROOT / 'frontend/admin/package.json').read_text(encoding='utf-8'))['version']

class ProdUpTest(unittest.TestCase):
    def run_update(self, existing=True, stopped='', fail='', tag=ADMIN_VERSION):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            fake = path / 'fake compose'
            log = path / 'calls'
            fake.write_text('''#!/usr/bin/env python3
import json, os, sys
args=sys.argv[1:]
with open(os.environ['CALLS'], 'a') as out: out.write(json.dumps(args)+'\\n')
if args[0] == os.environ['FAIL']: sys.exit(1)
if args == ['config','--images']:
    for service in ['backend','admin','worker']: print('registry/rayflow-'+service+':'+os.environ['TAG'])
elif args == ['ps','-a','-q']:
    if os.environ['EXISTING'] == '1': print('existing-container')
elif args[:2] == ['ps','--status']:
    if args[-1] != os.environ['STOPPED']: print('running-container')
''')
            fake.chmod(0o755)
            result = subprocess.run(['bash', str(ROOT / 'scripts/prod-up.sh'), str(fake)],
                env=dict(os.environ, CALLS=str(log), EXISTING=str(int(existing)), STOPPED=stopped, FAIL=fail, TAG=tag),
                capture_output=True, text=True)
            return result, [json.loads(line) for line in log.read_text().splitlines()]

    def test_existing_update_never_recreates_infrastructure(self):
        result, calls = self.run_update()
        self.assertEqual(0, result.returncode, result.stderr)
        updates = [call for call in calls if call[0] == 'up']
        self.assertEqual([['up','-d','--no-deps','--wait','backend','admin','worker'],
                         ['up','-d','--no-deps','--force-recreate','--wait','nginx']], updates)

    def test_old_image_override_blocks_before_mutations(self):
        result, calls = self.run_update(tag='0.0.0')
        self.assertNotEqual(0, result.returncode)
        self.assertIn('RAYFLOW_IMAGE_TAG', result.stderr)
        self.assertFalse(any(call[0] in ['up','pull'] for call in calls))

    def test_compose_inspection_errors_never_trigger_first_install(self):
        for command in ['config', 'ps']:
            result, calls = self.run_update(fail=command)
            self.assertNotEqual(0, result.returncode)
            self.assertFalse(any(call[0] in ['up','pull'] for call in calls))

    def test_first_install_starts_full_stack(self):
        result, calls = self.run_update(existing=False)
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn(['up','-d'], calls)

    def test_missing_infrastructure_blocks_before_mutations(self):
        for service in ['postgres', 'redis', 'rustfs']:
            result, calls = self.run_update(stopped=service)
            self.assertNotEqual(0, result.returncode)
            self.assertFalse(any(call[0] in ['up','pull'] for call in calls))

    def test_failed_pull_does_not_change_containers(self):
        result, calls = self.run_update(fail='pull')
        self.assertNotEqual(0, result.returncode)
        self.assertFalse(any(call[0] == 'up' for call in calls))

    def test_failed_health_wait_does_not_report_success(self):
        result, calls = self.run_update(fail='up')
        self.assertNotEqual(0, result.returncode)
        self.assertNotIn('平台服务已就绪', result.stdout)
        self.assertEqual(1, sum(call[0] == 'up' for call in calls))

if __name__ == '__main__':
    unittest.main()
