// worker/src/features/github/messages.ts
import { escapeMarkdown } from '../../lib/markdown';
import type { GhCommit, GhFileItem, GhIssue, GhPRFile, GhRepo, GhRepoDetails } from './types';

// ---------- message builders ----------
export function buildSearchMessage(result: { repos: GhRepo[]; totalCount: number }, query: string, page: number) {
  const { repos, totalCount } = result;
  if (repos.length === 0) return { text: "No repositories found.", keyboard: [] };
  let text = `🐙 *GitHub Search:* \`${escapeMarkdown(query)}\`\n\n`;
  repos.forEach((r, i) => {
    const idx = (page - 1) * 5 + i + 1;
    const desc = r.description ? escapeMarkdown(r.description.slice(0, 80)) : 'No description';
    text += `${idx}\\. *${escapeMarkdown(r.full_name)}*\n⭐ ${r.stars}  🟡 ${r.language || '?'}\n_${desc}_\n[🔗 Open](${r.url})\n\n`;
  });
  const keyboard: any[][] = repos.map((r, i) => [{
    text: `📁 ${i+1}. ${r.full_name}`,
    callback_data: `gh_repo|${encodeURIComponent(r.full_name)}`,
  }]);
  const totalPages = Math.ceil(totalCount / 5);
  const navRow: any[] = [];
  if (page > 1) navRow.push({ text: '⬅️ Prev', callback_data: `gh_search|${encodeURIComponent(query)}|${page-1}` });
  if (page < totalPages) navRow.push({ text: 'Next ➡️', callback_data: `gh_search|${encodeURIComponent(query)}|${page+1}` });
  if (navRow.length) keyboard.push(navRow);
  text += `_Page ${page}/${totalPages} (${totalCount} repos)_`;
  return { text, keyboard };
}

export function buildRepoMessage(details: GhRepoDetails) {
  let text = `🐙 *${escapeMarkdown(details.full_name)}*\n\n`;
  text += `📝 ${details.description ? escapeMarkdown(details.description) : 'No description'}\n`;
  text += `⭐ ${details.stars}  🍴 ${details.forks}  ❗ ${details.open_issues}\n`;
  text += `🟡 ${details.language || '?'}  📄 ${details.license || 'None'}\n`;
  text += `📏 ${details.size_kb} KB  🌿 ${details.default_branch}\n`;
  if (details.topics.length) text += `🏷️ ${details.topics.slice(0,5).join(', ')}\n`;
  text += `[🔗 GitHub](${details.html_url})`;
  const keyboard: any[][] = [
    [
      { text: '📋 Issues', callback_data: `gh_issues|${encodeURIComponent(details.full_name)}|open` },
      { text: '🔄 PRs', callback_data: `gh_pulls|${encodeURIComponent(details.full_name)}|open` },
    ],
    [
      { text: '📂 Browse files', callback_data: `gh_tree|${encodeURIComponent(details.full_name)}|` },
      { text: '📥 Download ZIP', callback_data: `gh_dl|${encodeURIComponent(details.full_name)}` },
    ],
  ];
  return { text, keyboard };
}

export function buildTreeMessage(fullName: string, path: string, items: GhFileItem[]) {
  const displayPath = path || '/';
  let text = `📂 *${escapeMarkdown(fullName)}*\nPath: \`${displayPath}\`\n\n`;
  if (items.length === 0) {
    text += '_Empty directory._';
    return { text, keyboard: buildTreeBackKeyboard(fullName, path) };
  }
  // Sort dirs first
  items.sort((a, b) => (a.type === 'dir' ? -1 : 1) - (b.type === 'dir' ? -1 : 1) || a.name.localeCompare(b.name));
  items.forEach((item, i) => {
    const icon = item.type === 'dir' ? '📁' : '📄';
    text += `${i+1}\\. ${icon} ${escapeMarkdown(item.name)}`;
    if (item.type === 'file') text += ` (${(item.size/1024).toFixed(1)} KB)`;
    text += '\n';
  });
  const keyboard: any[][] = [];
  // one button per item
  items.forEach(item => {
    if (item.type === 'dir') {
      keyboard.push([{ text: `📁 ${item.name}`, callback_data: `gh_tree|${encodeURIComponent(fullName)}|${encodeURIComponent(item.path)}` }]);
    } else {
      keyboard.push([{ text: `📄 ${item.name}`, callback_data: `gh_file|${encodeURIComponent(fullName)}|${encodeURIComponent(item.path)}` }]);
    }
  });
  // back to parent or repo
  const backRow = buildTreeBackRow(fullName, path);
  if (backRow.length) keyboard.push(backRow);
  return { text, keyboard };
}

function buildTreeBackRow(fullName: string, path: string): any[] {
  const row: any[] = [];
  if (path) {
    const parentPath = path.split('/').slice(0, -1).join('/');
    row.push({ text: '⬅️ Back', callback_data: `gh_tree|${encodeURIComponent(fullName)}|${encodeURIComponent(parentPath)}` });
  } else {
    row.push({ text: '⬅️ Back to repo', callback_data: `gh_repo|${encodeURIComponent(fullName)}` });
  }
  return row;
}

function buildTreeBackKeyboard(fullName: string, path: string) {
  const row = buildTreeBackRow(fullName, path);
  return row.length ? [row] : [];
}

export function buildIssueList(items: GhIssue[], type: 'issues'|'pulls', fullName: string, state: string, page: number) {
  const label = type === 'issues' ? 'Issues' : 'Pull Requests';
  if (items.length === 0) return { text: `No ${label.toLowerCase()} found.`, keyboard: [[{ text: '⬅️ Back', callback_data: `gh_repo|${encodeURIComponent(fullName)}` }]] };
  let text = `🐙 *${escapeMarkdown(fullName)} – ${label} (${state})*\n\n`;
  items.forEach((i, idx) => {
    const icon = i.state === 'open' ? '🟢' : '🔴';
    text += `${idx+1}\\. ${icon} #${i.number} ${escapeMarkdown(i.title)}\n👤 ${i.user}  💬 ${i.comments}\n[🔗 Open](${i.html_url})\n\n`;
  });
  const keyboard: any[][] = [];
  // each item button
  items.forEach(i => {
    keyboard.push([{ text: `#${i.number} ${i.title.slice(0,40)}`, callback_data: `gh_item_detail|${type}|${encodeURIComponent(fullName)}|${i.number}` }]);
  });
  const navRow: any[] = [];
  if (page > 1) navRow.push({ text: '⬅️ Prev', callback_data: `gh_${type}|${encodeURIComponent(fullName)}|${state}|${page-1}` });
  navRow.push({ text: 'Next ➡️', callback_data: `gh_${type}|${encodeURIComponent(fullName)}|${state}|${page+1}` });
  keyboard.push(navRow);
  keyboard.push([{ text: '⬅️ Back to repo', callback_data: `gh_repo|${encodeURIComponent(fullName)}` }]);
  return { text, keyboard };
}

export function buildIssueDetail(issue: GhIssue, comments: { user: string; body: string; created: string }[], fullName: string) {
  let text = `🐙 *${escapeMarkdown(fullName)}* – Issue #${issue.number}\n\n`;
  text += `*Title:* ${escapeMarkdown(issue.title)}\n`;
  text += `*State:* ${issue.state}  *By:* ${issue.user}\n`;
  text += `*Labels:* ${issue.labels.length ? issue.labels.join(', ') : 'none'}\n\n`;
  text += `*Comments (${comments.length}):*\n`;
  comments.forEach(c => {
    text += `┃ 👤 ${c.user} (${c.created.split('T')[0]}):\n┃ _${escapeMarkdown(c.body.slice(0,150))}_\n\n`;
  });
  const keyboard: any[][] = [
    [{ text: '⬅️ Back to issues', callback_data: `gh_issues|${encodeURIComponent(fullName)}|open` }],
  ];
  return { text, keyboard };
}

export function buildPrDetail(pr: GhIssue, commits: GhCommit[], files: GhPRFile[], comments: { user: string; body: string; created: string }[], fullName: string) {
  let text = `🐙 *${escapeMarkdown(fullName)}* – PR #${pr.number}\n\n`;
  text += `*Title:* ${escapeMarkdown(pr.title)}\n`;
  text += `*State:* ${pr.state}  *By:* ${pr.user}\n\n`;

  text += `*Commits (${commits.length}):*\n`;
  commits.forEach(c => {
    text += `┃ \`${c.sha}\` ${escapeMarkdown(c.message.slice(0,60))} by ${c.author} on ${c.date}\n`;
  });
  text += `\n*Changed Files (${files.length}):*\n`;
  files.forEach(f => {
    text += `┃ ${escapeMarkdown(f.filename)} (${f.status}, +${f.additions}/-${f.deletions})\n`;
  });
  text += `\n*Comments:*\n`;
  comments.forEach(c => {
    text += `┃ 👤 ${c.user}: _${escapeMarkdown(c.body.slice(0,150))}_\n`;
  });
  const keyboard: any[][] = [
    [{ text: '⬅️ Back to PR list', callback_data: `gh_pulls|${encodeURIComponent(fullName)}|open` }],
  ];
  return { text, keyboard };
}
