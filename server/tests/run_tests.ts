import { getDb } from '../database/db.ts';
import { runDeterministicUnitTests } from '../modules/evaluation.ts';

function main() {
  const db = getDb();
  const report = runDeterministicUnitTests(db);
  console.log(`\nTelecom KPA Pipeline Test Suite (${report.executedAt})`);
  console.log(`Passed: ${report.passed}/${report.total} (${report.passRate}%)\n`);
  for (const r of report.results) {
    const icon = r.passed ? 'PASS' : 'FAIL';
    console.log(`[${icon}] [${r.suite}] ${r.name}`);
    console.log(`       ${r.details}`);
  }
  if (report.failed > 0) {
    process.exit(1);
  }
}

main();
