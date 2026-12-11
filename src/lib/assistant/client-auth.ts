/**
 * In Auvryx itself the browser's login cookie signs every request. On a
 * client's own dashboard the drop uses a drop token instead, set here once.
 */
let dropToken = "";

export function setDropToken(token: string) {
  dropToken = token;
}

export function apiFetch(input: string, init: RequestInit = {}) {
  if (!dropToken) return fetch(input, init);
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${dropToken}`);
  return fetch(input, { ...init, headers });
}
