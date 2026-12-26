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
