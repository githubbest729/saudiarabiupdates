// scripts/report-feed-health.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const HEALTH_FILE = 'data/feed-health.json';
const LABEL = 'rss-health';
const ISSUE_TITLE = '[RSS Health] One or more Saudi news feeds need attention';
const THRESHOLD = 3;

function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

if (!fs.existsSync(HEALTH_FILE)) {
  console.log('No feed-health.json found; skipping health check.');
  process.exit(0);
}

const health = JSON.parse(fs.readFileSync(HEALTH_FILE, 'utf8'));
const entries = Object.entries(health.sources || {});

const broken = entries.filter(([, s]) => (s.consecutiveZeroRuns || 0) >= THRESHOLD);
const degraded = entries.filter(
  ([, s]) => (s.consecutiveZeroRuns || 0) < THRESHOLD && (s.consecutivePrimaryFailures || 0) >= THRESHOLD
);

// Ensure the label exists
try {
  gh(['label', 'create', LABEL, '--color', 'D93F0B', '--description', 'Automated RSS feed health alerts']);
} catch {
  /* label already exists */
}

// Check for an existing open alert issue to avoid duplicate issue spam
const openIssuesRaw = gh([
  'issue', 'list',
  '--label', LABEL,
  '--state', 'open',
  '--json', 'number,updatedAt',
  '--limit', '1'
]);
const openIssue = JSON.parse(openIssuesRaw || '[]')[0] || null;

// Everything recovered: auto-close the open issue
if (broken.length === 0 && degraded.length === 0) {
  if (openIssue) {
    gh([
      'issue', 'close', String(openIssue.number),
      '--comment', `All primary RSS feeds recovered as of \`${health.updatedAt}\`. Closing automatically.`
    ]);
    console.log(`Closed recovered RSS health issue #${openIssue.number}.`);
  }
  process.exit(0);
}

const rows = [...broken, ...degraded].map(([id, s]) => {
  const status = s.consecutiveZeroRuns >= THRESHOLD
    ? `🔴 0 stories (${s.consecutiveZeroRuns} runs)`
    : `🟡 Primary failed, using Google News fallback (${s.consecutivePrimaryFailures} runs)`;
  return `| \`${id}\` | ${s.name} | ${status} | \`${(s.lastError || 'Unknown').replace(/\|/g, '/')}\` |`;
});

const body = [
  `Automated RSS health check detected feed failures for **${THRESHOLD}+ consecutive runs** (checked \`${health.updatedAt}\`).`,
  '',
  '| Source ID | Outlet | Status | Last Error |',
  '| :--- | :--- | :--- | :--- |',
  ...rows,
  '',
  'Update the broken feed URL(s) in your source config; this issue will close automatically once all primary feeds recover.'
].join('\n');

if (!openIssue) {
  const url = gh(['issue', 'create', '--title', ISSUE_TITLE, '--label', LABEL, '--body', body]);
  console.log(`Opened RSS health issue: ${url}`);
} else {
  // Throttle reminder comments to at most once every 24 hours
  const hoursSinceUpdate = (Date.now() - Date.parse(openIssue.updatedAt)) / 3_600_000;
  if (hoursSinceUpdate >= 24) {
    gh(['issue', 'comment', String(openIssue.number), '--body', body]);
    console.log(`Posted 24h status update on issue #${openIssue.number}.`);
  } else {
    console.log(`Issue #${openIssue.number} already open and updated ${hoursSinceUpdate.toFixed(1)}h ago.`);
  }
}
