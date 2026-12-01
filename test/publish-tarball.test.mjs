import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// Exercise publication against a fake registry boundary: a retry must not overwrite/confuse releases.
test('publish uploads the packed bytes once and rejects collisions and unavailable registries', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sdk-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tarball = join(dir, 'sdk.tgz'), uploaded = join(dir, 'uploaded');
  writeFileSync(tarball, 'packed bytes');
  const digest = 'sha512-' + createHash('sha512').update(readFileSync(tarball)).digest('base64');
  const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;
  writeFileSync(join(dir, 'npm'), `#!/bin/sh
case "$1:$3" in
  view:versions) [ "$VERSIONS" != OFFLINE ] || exit 17; printf '%s' "$VERSIONS";;
  view:dist.integrity) printf '%s' "$INTEGRITY";;
  publish:--ignore-scripts) cp "$2" "$RUNNER_TEMP/uploaded";;
  *) exit 23;;
esac\n`);
  chmodSync(join(dir, 'npm'), 0o755);
  const run = (versions, integrity = '') => spawnSync('bash', ['scripts/publish-tarball.sh', 'https://registry.npmjs.org'], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`,
      RUNNER_TEMP: dir, SDK_TARBALL: tarball, NODE_AUTH_TOKEN: 'fixture', VERSIONS: versions, INTEGRITY: integrity }
  });
  const first = run('[]');
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(readFileSync(uploaded), readFileSync(tarball));
  rmSync(uploaded);
  const retry = run(JSON.stringify([version]), digest);
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(existsSync(uploaded), false);
  const collision = run(JSON.stringify([version]), 'sha512-other');
  assert.notEqual(collision.status, 0);
  assert.match(collision.stderr, /Different tarball/);
  assert.equal(run('OFFLINE').status, 17);
  assert.notEqual(run('{"error":"unavailable"}').status, 0);
  assert.equal(existsSync(uploaded), false);
});
