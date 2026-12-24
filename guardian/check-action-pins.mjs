import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const workflowDir = path.join(root, ".github", "workflows");
const files = fs.readdirSync(workflowDir).filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"));
const failures = [];

for (const file of files) {
  const source = fs.readFileSync(path.join(workflowDir, file), "utf8");
  for (const match of source.matchAll(/\buses:\s*([^\s#]+)/g)) {
    const reference = match[1].replace(/^["']|["']$/g, "");
    if (reference.startsWith("./")) continue;
    const at = reference.lastIndexOf("@");
    const sha = at >= 0 ? reference.slice(at + 1) : "";
    if (!/^[a-f0-9]{40}$/i.test(sha)) {
      failures.push(`${file}: ${reference}`);
    }
  }
}

if (failures.length) {
  console.error("External GitHub Actions must be pinned to full 40-character commit SHAs:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Verified action pin format in ${files.length} workflow files.`);
}
