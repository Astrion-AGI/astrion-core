const SECRET_ENV_NAME = /(API[_-]?KEY|TOKEN|SECRET|PRIVATE[_-]?KEY|SERVICE[_-]?ROLE|BACKEND[_-]?KEY|PASSWORD|CREDENTIAL)/i;

export function getBrowserChildEnvironment(env = process.env) {
  const safe = {};
  for (const [name, value] of Object.entries(env)) {
    if (!SECRET_ENV_NAME.test(name) && typeof value === "string") safe[name] = value;
  }
  return safe;
}
