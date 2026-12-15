/** Keys and tokens never reach the log. */
export function scrub(text: string) {
  return text
    .replace(/\b(?:postgres(?:ql)?|https?):\/\/[^\s/@:]+:[^\s@]+@/gi, "[login]@")
    .replace(/\b(?:Bearer|Basic)\s+[\w.~+/=-]{8,}/gi, "[key]")
    .replace(/\b(?:sk|rk|pk|re|ghp|gho|ghs|github_pat|whsec|xox[a-z]|EAA|AIza|AC|SK)[-_]?[\w-]{16,}/g, "[key]")
    .replace(/([?&](?:token|key|secret|code|password|state)=)[^&\s]+/gi, "$1[hidden]");
}
