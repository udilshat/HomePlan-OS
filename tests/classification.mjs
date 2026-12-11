export const RESULT = Object.freeze({
  PASS: 'PASS',
  EXPECTED_FAIL: 'EXPECTED FAIL',
  UNEXPECTED_PASS: 'UNEXPECTED PASS',
  UNEXPECTED_FAIL: 'UNEXPECTED FAIL',
});

export function classifyTest({ knownDefect = false, defectConfirmed = false, status }) {
  if (!knownDefect) return status === 'passed' ? RESULT.PASS : RESULT.UNEXPECTED_FAIL;
  if (defectConfirmed) return status === 'failed' ? RESULT.EXPECTED_FAIL : RESULT.UNEXPECTED_FAIL;
  return status === 'passed' ? RESULT.UNEXPECTED_PASS : RESULT.UNEXPECTED_FAIL;
}

export function mustFailRun(classification) {
  return classification === RESULT.UNEXPECTED_PASS || classification === RESULT.UNEXPECTED_FAIL;
}
