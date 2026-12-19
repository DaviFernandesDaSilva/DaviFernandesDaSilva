// Fetches public GitHub data for the profile cards via the GraphQL API.
// Needs GITHUB_TOKEN (the workflow passes the built-in one).
// Without a token it prints a message and exits cleanly, so render.mjs
// falls back to sample data labelled "Sample data".
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(join(here, "config.json"), "utf8"));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log("GITHUB_TOKEN not set. Skipping fetch; render will use sample data.");
  process.exit(0);
}

const query = `
query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 20, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name } }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays { date contributionCount }
        }
      }
    }
  }
}`;

const res = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "User-Agent": "davi-github-profile",
  },
  body: JSON.stringify({ query, variables: { login: config.username } }),
});

if (!res.ok) {
  console.error(`GraphQL request failed: ${res.status} ${res.statusText}`);
  process.exit(1);
}

const json = await res.json();
if (json.errors?.length) {
  console.error("GraphQL errors:", JSON.stringify(json.errors));
  process.exit(1);
}

const user = json.data.user;
const repos = user.repositories.nodes;
const stars = repos.reduce((sum, r) => sum + r.stargazerCount, 0);

const langBytes = new Map();
for (const repo of repos) {
  for (const edge of repo.languages.edges) {
    langBytes.set(edge.node.name, (langBytes.get(edge.node.name) || 0) + edge.size);
  }
}
const totalBytes = [...langBytes.values()].reduce((a, b) => a + b, 0);
const sorted = [...langBytes.entries()].sort((a, b) => b[1] - a[1]);
const named = sorted.filter(([, bytes]) => (100 * bytes) / totalBytes >= 1);
const otherBytes = totalBytes - named.reduce((sum, [, bytes]) => sum + bytes, 0);
const languages = named.map(([name, bytes]) => ({ name, bytes }));
if (otherBytes > 0) languages.push({ name: "Other", bytes: otherBytes });

const calendar = user.contributionsCollection.contributionCalendar;
const days = calendar.weeks.flatMap((w) => w.contributionDays);

// Streaks: a day counts when contributionCount > 0. Today may still be
// empty early in the day, so the current streak tolerates a zero today.
function computeStreaks(days) {
  let longest = { length: 0, start: null, end: null };
  let run = 0;
  let runStart = null;
  for (const day of days) {
    if (day.contributionCount > 0) {
      if (run === 0) runStart = day.date;
      run += 1;
      if (run > longest.length) longest = { length: run, start: runStart, end: day.date };
    } else {
      run = 0;
      runStart = null;
    }
  }
  let current = 0;
  let i = days.length - 1;
  if (i >= 0 && days[i].contributionCount === 0) i -= 1;
  const currentEnd = i >= 0 ? days[i].date : null;
  while (i >= 0 && days[i].contributionCount > 0) {
    current += 1;
    i -= 1;
  }
  const currentStart = current > 0 ? days[i + 1].date : null;
  return { current: { length: current, start: currentStart, end: currentEnd }, longest };
}

const data = {
  fetchedAt: new Date().toISOString(),
  source: "graphql",
  followers: user.followers.totalCount,
  stats: {
    commits: user.contributionsCollection.totalCommitContributions,
    pullRequests: user.contributionsCollection.totalPullRequestContributions,
    issues: user.contributionsCollection.totalIssueContributions,
    stars,
    repos: user.repositories.totalCount,
  },
  languages,
  contributions: {
    total: calendar.totalContributions,
    days,
    streaks: computeStreaks(days),
  },
};

mkdirSync(join(here, "data"), { recursive: true });
writeFileSync(join(here, "data", "github.json"), JSON.stringify(data, null, 2));
console.log(
  `Fetched: ${data.stats.commits} commits (last year), ${stars} stars, ` +
    `${data.stats.repos} repos, ${calendar.totalContributions} contributions, ` +
    `longest streak ${data.contributions.streaks.longest.length} days.`
);
