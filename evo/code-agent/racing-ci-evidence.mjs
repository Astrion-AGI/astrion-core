export function selectLatestRacingValidationRuns(checkRuns) {
  if (!Array.isArray(checkRuns)) throw new Error("GitHub check-run response is invalid.");
  const latestByName = new Map();
  for (const run of checkRuns) {
    if (!run || typeof run.name !== "string" || !/ASTRION Racing.*Godot validation/i.test(run.name)) continue;
    const timestamp = Date.parse(run.started_at || run.created_at || "");
    const previous = latestByName.get(run.name);
    const previousTimestamp = previous ? Date.parse(previous.started_at || previous.created_at || "") : -Infinity;
    if (!previous || (Number.isFinite(timestamp) ? timestamp : -Infinity) >= (Number.isFinite(previousTimestamp) ? previousTimestamp : -Infinity)) {
      latestByName.set(run.name, run);
    }
  }
  const latest = [...latestByName.values()];
  if (!latest.length || latest.some(run => run.status !== "completed" || run.conclusion !== "success")) {
    throw new Error("The exact Racing source commit has no latest completed successful Godot validation check; refusing to ask the models to review unverified source.");
  }
  return latest.slice(0, 4);
}
