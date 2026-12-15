// worker/src/features/github/api.ts
// ======================================
//  GitHub API – optional GITHUB_TOKEN for higher rate limit
// ======================================
import type { GhCommit, GhFileItem, GhIssue, GhPRFile, GhRepo, GhRepoDetails } from './types';

const GITHUB_API = "https://api.github.com";
const USER_AGENT = "BaleYouTubeBot/1.0";

// ---------- helpers ----------
export function headers(token?: string): HeadersInit {
  const h: Record<string, string> = { 'User-Agent': USER_AGENT };
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

// ---------- search repos ----------
export async function searchRepos(query: string, page = 1, token?: string) {
  const params = new URLSearchParams({ q: query, per_page: '5', page: page.toString() });
  const url = `${GITHUB_API}/search/repositories?${params}`;
  const resp = await fetch(url, { headers: headers(token) });
  if (!resp.ok) return { repos: [] as GhRepo[], totalCount: 0 };
  const data: any = await resp.json();
  const repos: GhRepo[] = (data.items || []).map((r: any) => ({
    full_name: r.full_name,
    description: r.description,
    stars: r.stargazers_count,
    language: r.language,
    url: r.html_url,
  }));
  return { repos, totalCount: data.total_count || 0 };
}

// ---------- repo details ----------
export async function getRepoDetails(owner: string, repo: string, token?: string): Promise<GhRepoDetails | null> {
  const url = `${GITHUB_API}/repos/${owner}/${repo}`;
  const resp = await fetch(url, { headers: headers(token) });
  if (!resp.ok) return null;
  const d: any = await resp.json();
  return {
    full_name: d.full_name,
    description: d.description,
    stars: d.stargazers_count,
    forks: d.forks_count,
    open_issues: d.open_issues_count,
    language: d.language,
    topics: d.topics || [],
    default_branch: d.default_branch,
    license: d.license?.spdx_id || null,
    html_url: d.html_url,
    size_kb: d.size,
    archive_url: `https://api.github.com/repos/${owner}/${repo}/zipball`,
  };
}

// ---------- repo contents (file tree) ----------
export async function getRepoContents(owner: string, repo: string, path = '', token?: string): Promise<GhFileItem[]> {
  const url = `${GITHUB_API}/repos/${owner}/${repo}/contents/${path}`;
  const resp = await fetch(url, { headers: headers(token) });
  if (!resp.ok) return [];
  const data: any = await resp.json();
  if (Array.isArray(data)) {
    return data.map((item: any) => ({
      name: item.name,
      path: item.path,
      type: item.type,
      size: item.size,
      download_url: item.download_url,
      html_url: item.html_url,
    }));
  }
  // Single file
  return [{
    name: data.name,
    path: data.path,
    type: data.type,
    size: data.size,
    download_url: data.download_url,
    html_url: data.html_url,
  }];
}

export async function getFileRawUrl(owner: string, repo: string, path: string, token?: string): Promise<string | null> {
  const url = `${GITHUB_API}/repos/${owner}/${repo}/contents/${path}`;
  const resp = await fetch(url, { headers: headers(token) });
  if (!resp.ok) return null;
  const data: any = await resp.json();
  return data.download_url || null;
}

// ---------- issues ----------
export async function getIssues(owner: string, repo: string, state = 'open', page = 1, token?: string): Promise<GhIssue[]> {
  const params = new URLSearchParams({ state, per_page: '5', page: page.toString() });
  const url = `${GITHUB_API}/repos/${owner}/${repo}/issues?${params}`;
  const resp = await fetch(url, { headers: headers(token) });
  if (!resp.ok) return [];
  const items: any[] = await resp.json();
  return items
    .filter(i => !i.pull_request)
    .map(i => ({
      number: i.number,
      title: i.title,
      state: i.state,
      html_url: i.html_url,
      user: i.user?.login || 'unknown',
      labels: (i.labels || []).map((l: any) => l.name),
      comments: i.comments,
    }));
}

export async function getIssueComments(owner: string, repo: string, issueNumber: number, page = 1, token?: string) {
  const url = `${GITHUB_API}/repos/${owner}/${repo}/issues/${issueNumber}/comments?per_page=5&page=${page}`;
  const resp = await fetch(url, { headers: headers(token) });
  if (!resp.ok) return [];
  const items: any[] = await resp.json();
  return items.map(i => ({
    user: i.user?.login || 'unknown',
    body: i.body?.slice(0, 300) || '',
    created: i.created_at,
  }));
}

// ---------- pull requests ----------
export async function getPulls(owner: string, repo: string, state = 'open', page = 1, token?: string): Promise<GhIssue[]> {
  const params = new URLSearchParams({ state, per_page: '5', page: page.toString() });
  const url = `${GITHUB_API}/repos/${owner}/${repo}/pulls?${params}`;
  const resp = await fetch(url, { headers: headers(token) });
  if (!resp.ok) return [];
  const items: any[] = await resp.json();
  return items.map(i => ({
    number: i.number,
    title: i.title,
    state: i.state,
    html_url: i.html_url,
    user: i.user?.login || 'unknown',
    labels: (i.labels || []).map((l: any) => l.name),
    comments: i.comments || 0,
  }));
}

export async function getPrCommits(owner: string, repo: string, prNumber: number, token?: string): Promise<GhCommit[]> {
  const url = `${GITHUB_API}/repos/${owner}/${repo}/pulls/${prNumber}/commits`;
  const resp = await fetch(url, { headers: headers(token) });
  if (!resp.ok) return [];
  const data: any[] = await resp.json();
  return data.slice(0, 5).map((c: any) => ({
    sha: c.sha.substring(0, 7),
    message: c.commit.message.split('\n')[0],
    author: c.commit.author?.name || c.author?.login || 'unknown',
    date: c.commit.author?.date?.split('T')[0] || '',
  }));
}

export async function getIssueDetail(owner: string, repo: string, issueNumber: number, token?: string) {
  const resp = await fetch(`${GITHUB_API}/repos/${owner}/${repo}/issues/${issueNumber}`, { headers: headers(token) });
  if (!resp.ok) return null;
  const data: any = await resp.json();
  return {
    number: data.number,
    title: data.title,
    state: data.state,
    html_url: data.html_url,
    user: data.user?.login || '',
    labels: (data.labels || []).map((l: any) => l.name),
    comments: data.comments,
  };
}

export async function getPrDetail(owner: string, repo: string, prNumber: number, token?: string) {
  const resp = await fetch(`${GITHUB_API}/repos/${owner}/${repo}/pulls/${prNumber}`, { headers: headers(token) });
  if (!resp.ok) return null;
  const data: any = await resp.json();
  return {
    number: data.number,
    title: data.title,
    state: data.state,
    html_url: data.html_url,
    user: data.user?.login || '',
    labels: (data.labels || []).map((l: any) => l.name),
    comments: data.comments || 0,
  };
}

export async function getPrFiles(owner: string, repo: string, prNumber: number, token?: string): Promise<GhPRFile[]> {
  const url = `${GITHUB_API}/repos/${owner}/${repo}/pulls/${prNumber}/files?per_page=10`;
  const resp = await fetch(url, { headers: headers(token) });
  if (!resp.ok) return [];
  const data: any = await resp.json();
  return data.map((f: any) => ({
    filename: f.filename,
    status: f.status,
    additions: f.additions,
    deletions: f.deletions,
    changes: f.changes,
  }));
}

export async function getPrComments(owner: string, repo: string, prNumber: number, token?: string): Promise<{ user: string; body: string; created: string }[]> {
  // PR comments are same endpoint as issue comments
  return getIssueComments(owner, repo, prNumber, 1, token);
}
