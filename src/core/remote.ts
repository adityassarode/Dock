export interface WebLinks {
  host: "github" | "gitlab" | "bitbucket" | "azure" | "other";
  repo: string;
  pulls?: string;
  issues?: string;
  ci?: string;
}

/** Turns a git remote into web links. Passwords and tokens in the URL are never kept. */
export function webLinks(remote: string): WebLinks | undefined {
  let host = "";
  let repoPath = "";
  const text = remote.trim();

  const scp = text.match(/^(?:[\w.-]+@)?([\w.-]+):(?!\/\/)(.+)$/); // git@github.com:owner/repo.git
  const url = text.match(/^(?:https?|ssh|git):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/i);
  if (url) {
    host = url[1];
    repoPath = url[2];
  } else if (scp) {
    host = scp[1];
    repoPath = scp[2];
  } else {
    return undefined;
  }
  repoPath = repoPath.replace(/\.git$/, "").replace(/\/+$/, "");
  host = host.toLowerCase();
  if (!repoPath) return undefined;

  if (host === "github.com") {
    const repo = `https://github.com/${repoPath}`;
    return { host: "github", repo, pulls: `${repo}/pulls`, issues: `${repo}/issues`, ci: `${repo}/actions` };
  }
  if (host === "gitlab.com" || host.startsWith("gitlab.")) {
    const repo = `https://${host}/${repoPath}`;
    return { host: "gitlab", repo, pulls: `${repo}/-/merge_requests`, issues: `${repo}/-/issues`, ci: `${repo}/-/pipelines` };
  }
  if (host === "bitbucket.org") {
    const repo = `https://bitbucket.org/${repoPath}`;
    return { host: "bitbucket", repo, pulls: `${repo}/pull-requests`, issues: `${repo}/issues`, ci: `${repo}/pipelines` };
  }
  if (host === "dev.azure.com" || host === "ssh.dev.azure.com" || host.endsWith(".visualstudio.com")) {
    const v3 = repoPath.match(/^v3\/([^/]+)\/([^/]+)\/(.+)$/);
    const repo = v3
      ? `https://dev.azure.com/${v3[1]}/${v3[2]}/_git/${v3[3]}`
      : `https://${host === "ssh.dev.azure.com" ? "dev.azure.com" : host}/${repoPath}`;
    return { host: "azure", repo, pulls: `${repo}/pullrequests` };
  }
  return { host: "other", repo: `https://${host}/${repoPath}` };
}

/** The folder name git would use when cloning this URL. */
export function repoNameFromUrl(url: string): string | undefined {
  const text = url.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/\.git$/, "");
  const last = text.split(/[/:\\]/).pop() ?? "";
  const name = last.replace(/[^\w.-]/g, "");
  return name && name !== "." && name !== ".." ? name : undefined;
}
