import { classifyTest, mustFailRun, RESULT } from './classification.mjs';

export default class ClassificationReporter {
  constructor({ log = console.log, error = console.error } = {}) {
    this.records = [];
    this.log = log;
    this.error = error;
  }

  onTestEnd(test, result) {
    const annotations = test.annotations || [];
    const id = annotations.find(annotation => annotation.type === 'known-defect')?.description || null;
    const confirmed = annotations.some(annotation => annotation.type === 'known-defect-confirmed');
    const classification = classifyTest({ knownDefect: Boolean(id), defectConfirmed: confirmed, status: result.status });
    this.records.push({ title: test.title, id, classification });
    const label = id ? `${id}: ${test.title}` : test.title;
    this.log(`${classification.padEnd(16)} ${label}`);
  }

  onEnd(result) {
    const counts = Object.fromEntries(Object.values(RESULT).map(classification => [classification, this.records.filter(record => record.classification === classification).length]));
    this.log('\nRegression classification:');
    for (const [classification, count] of Object.entries(counts)) this.log(`  ${classification}: ${count}`);
    const unexpected = this.records.filter(record => mustFailRun(record.classification));
    if (unexpected.length) {
      this.error('\nUnexpected outcomes fail the required test process:');
      for (const record of unexpected) this.error(`  ${record.classification}: ${record.id ? `${record.id}: ` : ''}${record.title}`);
      return { status: 'failed' };
    }
    return undefined;
  }
}
