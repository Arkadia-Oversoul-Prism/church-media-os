/**
 * Prints the measured domain table and tally.
 *
 * The programme register's Media OS domain table has been a prose audit since pulse 05, which is
 * why it still reports domains as ABSENT that have since landed. `npm run acceptance:report`
 * regenerates it from the tree instead of from memory, so the register can be updated by
 * transcription rather than by re-auditing.
 *
 * Exit code is 1 when any domain measures below its audited floor, so this is usable as a gate
 * and not only as a report.
 */
import {
  AUDITED_TALLY,
  MEDIA_DOMAINS,
  describe as describeEvidence,
  findings,
  loadCorpus,
  measure,
  tally,
} from "./domain-contract";

const corpus = loadCorpus();

const rows = MEDIA_DOMAINS.map((domain) => {
  const result = measure(domain, corpus);
  const absent = describeEvidence(result.missing);
  return {
    id: domain.id,
    domain: domain.title,
    audited: domain.audit,
    measured: result.measured,
    evidence: `${result.found}/${result.declared}`,
    absent: absent === "nothing" ? "" : absent,
  };
});

console.log("| # | Domain | Audited | Measured | Evidence | Still absent |");
console.log("| --- | --- | --- | --- | --- | --- |");
for (const row of rows) {
  console.log(
    `| ${row.id} | ${row.domain} | ${row.audited} | ${row.measured} | ${row.evidence} | ${row.absent} |`,
  );
}

const counts = tally(MEDIA_DOMAINS, corpus);
console.log(
  `\nmeasured: ${counts.PRESENT} PRESENT / ${counts.PARTIAL} PARTIAL / ${counts.ABSENT} ABSENT` +
    `  (audited at f53fe438: ${AUDITED_TALLY.PRESENT} / ${AUDITED_TALLY.PARTIAL} / ${AUDITED_TALLY.ABSENT})`,
);

const problems = findings(MEDIA_DOMAINS, corpus);
if (problems.length > 0) {
  console.error(`\n${problems.length} domain(s) below their audited floor:`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
