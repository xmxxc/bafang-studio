const key = 'studio.github-link-return';
const lifetime = 10 * 60 * 1000;

export function rememberGitHubLink(accountId: string) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ accountId, started: Date.now() }));
  } catch {
    // 浏览器禁用存储时仍可继续授权。
  }
}

export function returningFromGitHubLink(accountId: string) {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    const age = Date.now() - value?.started;
    return value?.accountId === accountId && age >= 0 && age < lifetime;
  } catch {
    return false;
  }
}

export function clearGitHubLinkReturn() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // 禁用存储时没有需要清理的返回标记。
  }
}
