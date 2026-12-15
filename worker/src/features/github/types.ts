// worker/src/features/github/types.ts

export interface GhRepo {
  full_name: string;
  description: string | null;
  stars: number;
  language: string | null;
  url: string;
}

export interface GhRepoDetails {
  full_name: string;
  description: string | null;
  stars: number;
  forks: number;
  open_issues: number;
  language: string | null;
  topics: string[];
  default_branch: string;
  license: string | null;
  html_url: string;
  size_kb: number;
  archive_url: string;
}

export interface GhFileItem {
  name: string;
  path: string;
  type: 'file' | 'dir';
  size: number;
  download_url: string | null;
  html_url: string;
}

export interface GhIssue {
  number: number;
  title: string;
  state: string;
  html_url: string;
  user: string;
  labels: string[];
  comments: number;
}

export interface GhCommit {
  sha: string;
  message: string;
  author: string;
  date: string;
}

export interface GhPRFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
}

export interface GhComment {
  user: string;
  body: string;
  created: string;
}
