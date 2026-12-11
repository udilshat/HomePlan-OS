import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanupErrorsFor, withPersistentProfile } from '../resource-lifecycle.mjs';

async function exists(path) {
  try { await access(path); return true; } catch { return false; }
}

function browserHarness({ closeError, launchError, launchFailureAt = 0 } = {}) {
  let profilePath;
  const contexts = [];
  const removedProfiles = [];
  return {
    contexts,
    removedProfiles,
    get profilePath() { return profilePath; },
    run: callback => withPersistentProfile({
      createProfile: async () => {
        profilePath = await mkdtemp(join(tmpdir(), 'homeplan-cleanup-'));
        return profilePath;
      },
      launchContext: async path => {
        assert.equal(path, profilePath);
        if (launchError && contexts.length + 1 === launchFailureAt) throw launchError;
        const context = { closeCalls: 0, async close() { this.closeCalls++; if (closeError) throw closeError; } };
        contexts.push(context);
        return context;
      },
      removeProfile: async path => {
        removedProfiles.push(path);
        await rm(path, { recursive: true, force: true });
      },
    }, callback),
  };
}

test('PASS closes two persistent contexts and removes the profile', async () => {
  const harness = browserHarness();
  let profile;
  const result = await harness.run(async resources => {
    profile = resources.profile;
    const first = await resources.launch();
    await resources.launch();
    await resources.close(first);
    return 'done';
  });
  assert.equal(result, 'done');
  assert.deepEqual(harness.contexts.map(context => context.closeCalls), [1, 1]);
  assert.deepEqual(harness.removedProfiles, [profile]);
  assert.equal(await exists(profile), false);
});

test('EXPECTED FAIL closes every open context and removes the profile', async () => {
  const harness = browserHarness();
  let profile;
  const expectedFailure = new Error('expected known-defect assertion');
  await assert.rejects(harness.run(async resources => {
    profile = resources.profile;
    await resources.launch();
    await resources.launch();
    throw expectedFailure;
  }), error => error === expectedFailure);
  assert.deepEqual(harness.contexts.map(context => context.closeCalls), [1, 1]);
  assert.deepEqual(harness.removedProfiles, [profile]);
  assert.equal(await exists(profile), false);
});

test('UNEXPECTED FAIL closes every open context and preserves the original error', async () => {
  const harness = browserHarness();
  let profile;
  const unexpectedFailure = new Error('unexpected assertion failure');
  await assert.rejects(harness.run(async resources => {
    profile = resources.profile;
    await resources.launch();
    await resources.launch();
    throw unexpectedFailure;
  }), error => error === unexpectedFailure);
  assert.deepEqual(harness.contexts.map(context => context.closeCalls), [1, 1]);
  assert.deepEqual(harness.removedProfiles, [profile]);
  assert.equal(await exists(profile), false);
});

test('browser launch failure closes earlier contexts and removes a partial profile', async () => {
  let profile;
  const launchFailure = new Error('browser launch failed');
  const harness = browserHarness({ launchError: launchFailure, launchFailureAt: 2 });
  await assert.rejects(harness.run(async resources => {
    profile = resources.profile;
    await resources.launch();
    await resources.launch();
  }), error => error === launchFailure);
  assert.deepEqual(harness.contexts.map(context => context.closeCalls), [1]);
  assert.deepEqual(harness.removedProfiles, [profile]);
  assert.equal(await exists(profile), false);
});

test('cleanup failures do not replace the primary test failure', async () => {
  const closeFailure = new Error('close failed');
  const primaryFailure = new Error('primary assertion failed');
  const harness = browserHarness({ closeError: closeFailure });
  let profile;
  await assert.rejects(harness.run(async resources => {
    profile = resources.profile;
    await resources.launch();
    throw primaryFailure;
  }), error => error === primaryFailure);
  assert.equal(await exists(profile), false);
  assert.deepEqual(cleanupErrorsFor(primaryFailure), [closeFailure]);
});

test('cleanup diagnostics retain a non-Error thrown value as the primary cause', async () => {
  const closeFailure = new Error('close failed');
  const primaryValue = 'original thrown value';
  const harness = browserHarness({ closeError: closeFailure });
  await assert.rejects(harness.run(async resources => {
    await resources.launch();
    throw primaryValue;
  }), error => error === primaryValue);
  assert.deepEqual(cleanupErrorsFor(primaryValue), [closeFailure]);
});
