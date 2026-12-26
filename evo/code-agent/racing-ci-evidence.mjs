const REQUIRED_RACING_CHECKS = [
  "Import and headless scene smoke test",
  "Build Android debug APK"
];

export function selectLatestRacingValidationRuns(checkRuns) {
  if (!Array.isArray(checkRuns)) throw new Error("GitHub check-run response is invalid.");
  const latestByName = new Map();
  for (const run of checkRuns) {
    if (!run || !REQUIRED_RACING_CHECKS.includes(run.name)) continue;
    const timestamp = Date.parse(run.started_at || run.created_at || "");
    const previous = latestByName.get(run.name);
    const previousTimestamp = previous ? Date.parse(previous.started_at || previous.created_at || "") : -Infinity;
    if (!previous || (Number.isFinite(timestamp) ? timestamp : -Infinity) >= (Number.isFinite(previousTimestamp) ? previousTimestamp : -Infinity)) {
      latestByName.set(run.name, run);
    }
  }
  const latest = REQUIRED_RACING_CHECKS.map(name => latestByName.get(name));
  if (latest.some(run => !run || run.status !== "completed" || run.conclusion !== "success")) {
    throw new Error("The exact Racing source commit lacks both latest completed successful checks (Godot validation and Android debug export); refusing to ask the models to review unverified source.");
  }
  return latest;
}
