/**
 * Classify a scenario result against the known-fault list.
 * - error matching the documented fault pattern -> known-fault
 * - clean pass with every deciding step executed and passing -> stale known fault
 * - clean pass with a deciding step skipped (for example Resolve-only in --no-resolve) -> pass
 */
export function judgeKnownFault({ known, error = null, steps = [] } = {}) {
  if (error !== null && error !== undefined) {
    if (!known) return { status: 'fail', matched: false, stale: false };
    const matched = !known.errorPattern || known.errorPattern.test(String(error));
    return matched ? { status: 'known-fault', matched: true, stale: false } : { status: 'fail', matched: false, stale: false };
  }
  if (!known) return { status: 'pass', matched: false, stale: false };
  const dependsOn = Array.isArray(known.dependsOn) ? known.dependsOn : [];
  if (!dependsOn.length) return { status: 'pass', matched: false, stale: false };
  const decided = dependsOn.every((name) => steps.some((step) => step.name === name && step.status === 'pass'));
  return decided
    ? { status: 'stale-known-fault', matched: false, stale: true }
    : { status: 'pass', matched: false, stale: false };
}
