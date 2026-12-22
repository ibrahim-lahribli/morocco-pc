/**
 * The upstream paths the proxy may forward to. Exactly the ten paths published
 * by contract/openapi-1.14.0.json.
 *
 * A path segment is letters, digits, `-`, `_` or `~`; `.` is refused so `..`
 * cannot walk the upstream tree, and an encoded separator cannot smuggle a
 * second segment past the match.
 */
const SEGMENT = "[A-Za-z0-9_~-]+";

export const ALLOWED_PATHS: readonly string[] = [
  "/v1/catalog/products",
  "/v1/catalog/products/{slug}",
  "/v1/catalog/products/{slug}/price-history",
  "/v1/health",
  "/v1/meta/options",
  "/v1/presets",
  "/v1/recommendations",
  "/v1/recommendations/{id}",
  "/v1/recommendations/{id}/builds/{rank}/swap-preview",
  "/v1/recommendations/{id}/builds/{rank}/swap",
];

const PATTERNS = ALLOWED_PATHS.map((path) => {
  const source = path
    .split("/")
    .map((part) => {
      if (part === "") return "";
      if (part === "{rank}") return "[0-9]+";
      if (part.startsWith("{")) return SEGMENT;
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  return new RegExp(`^${source}$`);
});

export function isAllowedPath(segments: readonly string[]): boolean {
  if (segments.length === 0) return false;
  if (segments.some((segment) => segment.length === 0 || segment.includes("."))) {
    return false;
  }
  const path = `/${segments.join("/")}`;
  return PATTERNS.some((pattern) => pattern.test(path));
}
