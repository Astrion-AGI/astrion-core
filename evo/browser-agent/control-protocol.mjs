const EMPTY_COMMANDS = new Set(["start","status","stop","inspect"]);
const COMMANDS = new Set([...EMPTY_COMMANDS,"navigate","plan","prepare","execute"]);

export function validateControlCommand(row) {
  if (!row || typeof row !== "object" || !COMMANDS.has(row.command)) {
    throw new Error("Unsupported remote command.");
  }
  const payload = row.payload && typeof row.payload === "object" && !Array.isArray(row.payload) ? row.payload : {};
  const keys = Object.keys(payload);
  const exact = (...allowed) => {
    if (keys.some(key => !allowed.includes(key))) throw new Error("Command contains unsupported payload fields.");
  };
  if (EMPTY_COMMANDS.has(row.command)) {
    exact();
  } else if (row.command === "navigate") {
    exact("url");
    if (typeof payload.url !== "string" || !payload.url.trim() || payload.url.length > 2048) {
      throw new Error("navigate requires one URL up to 2048 characters.");
    }
  } else if (row.command === "plan") {
    exact("goal");
    if (typeof payload.goal !== "string" || !payload.goal.trim() || payload.goal.length > 1000) {
      throw new Error("plan requires a task between 1 and 1000 characters.");
    }
  } else if (row.command === "prepare") {
    exact("action");
    if (!payload.action || typeof payload.action !== "object" || Array.isArray(payload.action) ||
        JSON.stringify(payload.action).length > 4000) {
      throw new Error("prepare requires one bounded structured action.");
    }
  } else if (row.command === "execute") {
    exact("approvalId");
    if (typeof payload.approvalId !== "string" || !/^[a-f0-9]{36}$/.test(payload.approvalId)) {
      throw new Error("execute requires a valid one-time approval ID.");
    }
  }
  return payload;
}

export const CONTROL_COMMANDS = Object.freeze([...COMMANDS]);
