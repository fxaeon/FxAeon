import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
assert.ok(!/ignoreGhsas|ignoreCves/.test(readFileSync(resolve(root, 'pnpm-workspace.yaml'), 'utf8')), 'Do not persist global audit exceptions');
await import('./verify_minimatch_security.mjs');
assert.ok(process.env.npm_execpath, 'Run this gate through pnpm run audit:all');
// --ignore writes a persistent workspace exception in pnpm 11. Read the raw
// report instead, so running this gate never changes normal pnpm audit behavior.
const result = spawnSync(process.execPath, [process.env.npm_execpath, 'audit', '--json'], {
  cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
});
if (result.error) throw result.error;
if (result.stderr) process.stderr.write(result.stderr);
assert.ok(result.status === 0 || result.status === 1, 'Registry audit did not complete');
const report = JSON.parse(result.stdout);
assert.ok(!report.error && report.metadata?.vulnerabilities && report.advisories && typeof report.advisories === 'object', 'Unrecognized or failed registry audit response');
const advisories = Object.values(report.advisories);
assert.ok(result.status === 0 || advisories.length > 0, 'Audit failed without an advisory report');
let failed = false;
for (const advisory of advisories) {
  console.log(`[audit] ${advisory.severity}: ${advisory.github_advisory_id} ${advisory.module_name} — ${advisory.title}`);
  if (!['info', 'low', 'moderate'].includes(advisory.severity)) failed = true;
}
process.exit(failed ? 1 : 0);
