const SECRET_ENV_NAME = /([_-](?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIALS?)(?:[_-]|$))/i;

export function getBrowserChildEnvironment(env = process.env) {
  const safe = {};
  for (const [name, value] of Object.entries(env)) {
    if (!SECRET_ENV_NAME.test(name) && typeof value === "string") safe[name] = value;
  }
  return safe;
}
