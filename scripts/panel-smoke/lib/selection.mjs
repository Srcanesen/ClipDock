export function selectScenarios(catalog, requested = []) {
  if (!requested.length) return catalog.filter((scenario) => !scenario.optIn);
  const known = new Set(catalog.map((scenario) => scenario.id));
  const unknown = requested.filter((name) => !known.has(name));
  if (unknown.length) {
    throw new Error(`Unknown scenario ${unknown.map((name) => JSON.stringify(name)).join(', ')}. Known scenarios: ${catalog.map((scenario) => scenario.id).join(', ')}`);
  }
  const wanted = new Set(requested);
  return catalog.filter((scenario) => wanted.has(scenario.id));
}

export function scenarioUsageList(catalog) {
  return catalog.map((scenario) => `${scenario.id.padEnd(14)} ${scenario.title}${scenario.optIn ? ' (opt-in)' : ''}`);
}
