import test from 'node:test';
import assert from 'node:assert/strict';
import ClassificationReporter from '../classification-reporter.mjs';
import { classifyTest, mustFailRun, RESULT } from '../classification.mjs';

test('ordinary successful check is PASS and does not fail the process', () => {
  const classification = classifyTest({ status: 'passed' });
  assert.equal(classification, RESULT.PASS);
  assert.equal(mustFailRun(classification), false);
});

test('a specifically confirmed known defect is EXPECTED FAIL', () => {
  const classification = classifyTest({ knownDefect: true, defectConfirmed: true, status: 'failed' });
  assert.equal(classification, RESULT.EXPECTED_FAIL);
  assert.equal(mustFailRun(classification), false);
});

test('a known-defect scenario that passes is UNEXPECTED PASS and fails the process', () => {
  const classification = classifyTest({ knownDefect: true, status: 'passed' });
  assert.equal(classification, RESULT.UNEXPECTED_PASS);
  assert.equal(mustFailRun(classification), true);
});

test('an unconfirmed error in a known-defect scenario is UNEXPECTED FAIL', () => {
  const classification = classifyTest({ knownDefect: true, status: 'failed' });
  assert.equal(classification, RESULT.UNEXPECTED_FAIL);
  assert.equal(mustFailRun(classification), true);
});

test('a timeout without defect proof is UNEXPECTED FAIL', () => {
  const classification = classifyTest({ knownDefect: true, status: 'timedOut' });
  assert.equal(classification, RESULT.UNEXPECTED_FAIL);
  assert.equal(mustFailRun(classification), true);
});

test('reporter returns a failed process result for unexpected pass or fail', () => {
  for (const scenario of [
    { title: 'HP-999 fixed but not reviewed', annotations: [{ type: 'known-defect', description: 'HP-999' }], status: 'passed', expected: 'UNEXPECTED PASS' },
    { title: 'HP-999 fixture crashed', annotations: [{ type: 'known-defect', description: 'HP-999' }], status: 'failed', expected: 'UNEXPECTED FAIL' },
  ]) {
    const reporter = new ClassificationReporter({ log: () => {}, error: () => {} });
    reporter.onTestEnd(scenario, { status: scenario.status });
    assert.equal(reporter.records[0].classification, scenario.expected);
    assert.deepEqual(reporter.onEnd({ status: 'passed' }), { status: 'failed' });
  }
});

test('reporter allows a normal PASS and an explicitly confirmed expected failure', () => {
  const reporter = new ClassificationReporter({ log: () => {}, error: () => {} });
  reporter.onTestEnd({ title: 'ordinary', annotations: [] }, { status: 'passed' });
  reporter.onTestEnd({ title: 'HP-999 confirmed', annotations: [
    { type: 'known-defect', description: 'HP-999' },
    { type: 'known-defect-confirmed', description: 'specific defect observed' },
  ] }, { status: 'failed' });
  assert.deepEqual(reporter.records.map(record => record.classification), [RESULT.PASS, RESULT.EXPECTED_FAIL]);
  assert.equal(reporter.onEnd({ status: 'passed' }), undefined);
});
