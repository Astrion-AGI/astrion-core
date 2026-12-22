import { mkdir, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const API = "https://api.github.com";
const HEADERS = {
  accept: "application/vnd.github+json",
  "x-github-api-version": "2022-11-28",
};

async function githubGet(path, token, fetchImpl = fetch) {
  const response = await fetchImpl(`${API}${path}`, {
    headers: { ...HEADERS, authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    throw new Error(`GitHub API ${response.status} for ${path}: ${detail}`);
  }
  return response.json();
}

export async function collectRepositoryHealth({ owner, repo, token, fetchImpl = fetch }) {
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(owner ?? "") ||
      !/^[A-Za-z0-9_.-]{1,100}$/.test(repo ?? "") ||
      typeof token !== "string" || token.length < 1) {
    throw new Error("Valid owner, repo and token are required.");
  }

  const root = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const [repository, pulls, issues, runs] = await Promise.all([
    githubGet(root, token, fetchImpl),
    githubGet(`${root}/pulls?state=open&per_page=100&sort=updated&direction=desc`, token, fetchImpl),
    githubGet(`${root}/issues?state=open&per_page=100&sort=updated&direction=desc`, token, fetchImpl),
    githubGet(`${root}/actions/runs?per_page=30`, token, fetchImpl),
  ]);

  const issueOnly = issues.filter((item) => !item.pull_request);
  const failedRuns = (runs.workflow_runs ?? [])
    .filter((run) => ["failure", "cancelled", "timed_out", "action_required"].includes(run.conclusion))
    .slice(0, 10)
    .map((run) => ({
      name: run.name,
      branch: run.head_branch,
      conclusion: run.conclusion,
      created_at: run.created_at,
      html_url: run.html_url,
    }));

  return {
    generated_at: new Date().toISOString(),
    repository: {
      full_name: repository.full_name,
      default_branch: repository.default_branch,
      html_url: repository.html_url,
      private: repository.private,
    },
    counts: {
      open_pull_requests: pulls.length,
      open_issues: issueOnly.length,
      recent_workflow_runs: (runs.workflow_runs ?? []).length,
      recent_failed_workflow_runs: failedRuns.length,
    },
    open_pull_requests: pulls.slice(0, 30).map((pr) => ({
      number: pr.number,
      title: pr.title,
      draft: pr.draft,
      updated_at: pr.updated_at,
      html_url: pr.html_url,
    })),
    open_issues: issueOnly.slice(0, 30).map((issue) => ({
      number: issue.number,
      title: issue.title,
      updated_at: issue.updated_at,
      html_url: issue.html_url,
    })),
    recent_failed_workflow_runs: failedRuns,
    limitations: [
      "Read-only inventory; this report does not modify repository state.",
      "Workflow history is limited to the latest 30 runs returned by GitHub.",
      "This report is deterministic automation, not an AI engineering agent.",
      "No issue, pull request, workflow, deployment, or external service is changed.",
    ],
  };
}

export function renderMarkdown(report) {
  const lines = [
    `# E.V.O. repository health — ${report.repository.full_name}`,
    "",
    `Generated: ${report.generated_at}`,
    `Default branch: \`${report.repository.default_branch}\``,
    "",
    "## Snapshot",
    "",
    `- Open pull requests: **${report.counts.open_pull_requests}**`,
    `- Open issues: **${report.counts.open_issues}**`,
    `- Recent workflow runs inspected: **${report.counts.recent_workflow_runs}**`,
    `- Recent failed/cancelled runs: **${report.counts.recent_failed_workflow_runs}**`,
    "",
    "## Open pull requests",
    "",
    "| PR | Title | Draft | Last updated |",
    "|---|---|---:|---|",
    ...report.open_pull_requests.map((pr) =>
      `| [#${pr.number}](${pr.html_url}) | ${pr.title.replaceAll("|", "\\|")} | ${pr.draft ? "yes" : "no"} | ${pr.updated_at} |`),
    "",
    "## Open issues",
    "",
    "| Issue | Title | Last updated |",
    "|---|---|---|",
    ...report.open_issues.map((issue) =>
      `| [#${issue.number}](${issue.html_url}) | ${issue.title.replaceAll("|", "\\|")} | ${issue.updated_at} |`),
    "",
    "## Recent unsuccessful workflow runs",
    "",
    ...(report.recent_failed_workflow_runs.length
      ? report.recent_failed_workflow_runs.map((run) =>
          `- [${run.name}](${run.html_url}) — ${run.conclusion}; branch \`${run.branch}\`; ${run.created_at}`)
      : ["No unsuccessful runs found in the latest 30 workflow runs."]),
    "",
    "## Boundaries",
    "",
    ...report.limitations.map((item) => `- ${item}`),
    "",
  ];
  return lines.join("\n");
}

async function main() {
  const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? "").split("/");
  const report = await collectRepositoryHealth({
    owner,
    repo,
    token: process.env.GITHUB_TOKEN,
  });
  const outputDir = resolve(process.env.EVO_REPORT_DIR ?? "evo-report");
  await mkdir(outputDir, { recursive: true });
  await writeFile(resolve(outputDir, "repository-health.json"), JSON.stringify(report, null, 2));
  await writeFile(resolve(outputDir, "repository-health.md"), renderMarkdown(report));
  console.log(renderMarkdown(report));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`E.V.O. repository health report failed: ${error.message}`);
    process.exitCode = 1;
  });
}
