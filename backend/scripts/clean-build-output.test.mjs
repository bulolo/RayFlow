import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, existsSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), 'rayflow-build-clean-test-'));
  try {
    mkdirSync(join(root, 'scripts'));
    const script = join(root, 'scripts/clean-build-output.sh');
    copyFileSync(new URL('./clean-build-output.sh', import.meta.url), script);
    run(root, script);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('removes stale classes/resources while preserving target roots and non-build data', () => {
  fixture((root, script) => {
    for (const module of ['rayflow-common', 'rayflow-flink-core', 'rayflow-flink-sql-runner', 'rayflow-server']) {
      mkdirSync(join(root, module, 'target/classes'), { recursive: true });
      writeFileSync(join(root, module, 'target/classes/Old.class'), 'old class');
      writeFileSync(join(root, module, 'target/classes/removed.sql'), 'old resource');
      writeFileSync(join(root, module, 'pom.xml'), 'source');
    }
    mkdirSync(join(root, 'business-data'));
    writeFileSync(join(root, 'business-data/keep'), 'preserve');
    execFileSync('sh', [script]);
    execFileSync('sh', [script]);
    for (const module of ['rayflow-common', 'rayflow-flink-core', 'rayflow-flink-sql-runner', 'rayflow-server']) {
      assert.ok(existsSync(join(root, module, 'target')));
      assert.ok(existsSync(join(root, module, 'pom.xml')));
      assert.equal(existsSync(join(root, module, 'target/classes')), false);
    }
    assert.ok(existsSync(join(root, 'business-data/keep')));
  });
});

test('refuses symlinked target directories', () => {
  fixture((root, script) => {
    mkdirSync(join(root, 'rayflow-common'));
    mkdirSync(join(root, 'business-data'));
    writeFileSync(join(root, 'business-data/keep'), 'preserve');
    symlinkSync(join(root, 'business-data'), join(root, 'rayflow-common/target'));
    assert.notEqual(spawnSync('sh', [script]).status, 0);
    assert.ok(existsSync(join(root, 'business-data/keep')));
  });
});
