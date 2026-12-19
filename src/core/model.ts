import { LocalizedError } from "../i18n";
export type Scope =
  | { kind: "page" | "path-prefix"; origin: string; pathname: string }
  | { kind: "origin"; origin: string };
export type CssProperty =
  | "width"
  | "--app-drawer-width"
  | "--ytd-persistent-guide-width"
  | "min-width"
  | "max-width"
  | "height"
  | "min-height"
  | "max-height"
  | "flex-basis"
  | "flex-grow"
  | "flex-shrink"
  | "padding-top"
  | "padding-right"
  | "padding-bottom"
  | "padding-left"
  | "margin-top"
  | "margin-right"
  | "margin-bottom"
  | "margin-left"
  | "display"
  | "order";
export interface Declaration {
  property: CssProperty;
  value: string;
}
export interface ElementLocator {
  selectors: string[];
  tagName: string;
  parentTagName: string;
  parentLayout: string;
  siblingSelectors?: string[];
}
export interface LayoutRule {
  id: string;
  scope: Scope;
  locator: ElementLocator;
  declarations: Declaration[];
  enabled: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
  groupId?: string;
}
export interface RootState {
  schemaVersion: 1;
  revision: number;
  rules: LayoutRule[];
  sites: Record<string, { enabled: boolean }>;
}
export interface Transaction {
  before: LayoutRule[];
  after: LayoutRule[];
}
export const emptyState = (): RootState => ({
  schemaVersion: 1,
  revision: 0,
  rules: [],
  sites: {},
});
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map(
          (key) =>
            JSON.stringify(key) +
            ":" +
            canonical((value as Record<string, unknown>)[key]),
        )
        .join(",") +
      "}"
    );
  return JSON.stringify(value) ?? "null";
}
export const copy = <T>(v: T): T => structuredClone(v);
export function supportedUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return (
      ["http:", "https:"].includes(u.protocol) &&
      !["chromewebstore.google.com"].includes(u.hostname) &&
      !(
        u.hostname === "chrome.google.com" && u.pathname.startsWith("/webstore")
      )
    );
  } catch {
    return false;
  }
}
export function hostPattern(raw: string): string {
  const u = new URL(raw);
  return `${u.protocol}//${u.hostname}/*`;
}
export function makeScope(url: string, kind: Scope["kind"]): Scope {
  const u = new URL(url);
  return kind === "origin"
    ? { kind, origin: u.origin }
    : { kind, origin: u.origin, pathname: u.pathname };
}
export function matches(scope: Scope, raw: string): boolean {
  const u = new URL(raw);
  if (scope.origin !== u.origin) return false;
  if (scope.kind === "origin") return true;
  if (scope.kind === "page") return scope.pathname === u.pathname;
  const prefix = scope.pathname.replace(/\/+$/, "");
  return u.pathname === prefix || u.pathname.startsWith(`${prefix}/`);
}
export function compareRules(a: LayoutRule, b: LayoutRule): number {
  const rank = (r: LayoutRule) =>
    r.scope.kind === "page" ? 2 : r.scope.kind === "path-prefix" ? 1 : 0;
  return (
    rank(a) - rank(b) ||
    (a.scope.kind === "path-prefix" && b.scope.kind === "path-prefix"
      ? a.scope.pathname.length - b.scope.pathname.length
      : 0) ||
    a.revision - b.revision ||
    a.id.localeCompare(b.id)
  );
}
export function activeRules(state: RootState, url: string): LayoutRule[] {
  if (state.sites[new URL(url).origin]?.enabled === false) return [];
  return state.rules
    .filter((r) => r.enabled && matches(r.scope, url))
    .sort(compareRules);
}
const properties = new Set(
  "--app-drawer-width --ytd-persistent-guide-width width min-width max-width height min-height max-height flex-basis flex-grow flex-shrink padding-top padding-right padding-bottom padding-left margin-top margin-right margin-bottom margin-left display order".split(
    " ",
  ),
);
export function validDeclaration(d: Declaration): boolean {
  if (
    !d ||
    !properties.has(d.property) ||
    typeof d.value !== "string" ||
    d.value.length > 100
  )
    return false;
  if (
    d.property === "--app-drawer-width" ||
    d.property === "--ytd-persistent-guide-width"
  )
    return (
      /^(?:0|[1-9]\d{0,4})(?:\.\d{1,3})?px$/.test(d.value) &&
      parseFloat(d.value) >= 24 &&
      parseFloat(d.value) <= 20000
    );
  if (d.property === "display") return d.value === "none";
  if (d.property === "order") return /^-?\d{1,4}$/.test(d.value);
  if (d.property === "flex-grow" || d.property === "flex-shrink")
    return /^(?:\d{1,3})(?:\.\d{1,3})?$/.test(d.value);
  if (/^margin-/.test(d.property) && d.value === "auto") return true;
  if (
    ["width", "height", "flex-basis", "max-width", "max-height"].includes(
      d.property,
    ) &&
    d.value === "auto"
  )
    return true;
  const number = "(?:0|[1-9]\\d{0,4})(?:\\.\\d{1,3})?";
  if (
    new RegExp(
      `^${d.property.startsWith("margin-") ? "-?" : ""}${number}px$`,
    ).test(d.value)
  )
    return true;
  return (
    d.property === "width" &&
    new RegExp(`^min\\(${number}px, calc\\(100% - ${number}px\\)\\)$`).test(
      d.value,
    )
  );
}
export function validateRule(value: unknown): asserts value is LayoutRule {
  const r = value as LayoutRule;
  if (
    !r ||
    typeof r.id !== "string" ||
    !/^[\w-]{1,80}$/.test(r.id) ||
    !r.scope ||
    !supportedUrl(r.scope.origin) ||
    new URL(r.scope.origin).origin !== r.scope.origin ||
    !["page", "path-prefix", "origin"].includes(r.scope.kind) ||
    (r.scope.kind !== "origin" &&
      (typeof r.scope.pathname !== "string" ||
        !r.scope.pathname.startsWith("/") ||
        r.scope.pathname.length > 2048 ||
        /[?#]/.test(r.scope.pathname)))
  )
    throw new LocalizedError("invalidScope");
  const l = r.locator;
  if (
    !l ||
    !Array.isArray(l.selectors) ||
    l.selectors.length !== 1 ||
    !l.selectors.every(
      (s) =>
        typeof s === "string" &&
        s.length > 0 &&
        s.length <= 500 &&
        /^[A-Za-z0-9_#. >:-]+$/.test(s),
    ) ||
    !/^[a-z][a-z0-9-]*$/.test(l.tagName) ||
    !/^[a-z][a-z0-9-]*$/.test(l.parentTagName) ||
    !["block", "flex", "grid", "other"].includes(l.parentLayout)
  )
    throw new LocalizedError("invalidLocator");
  if (
    l.siblingSelectors &&
    (!Array.isArray(l.siblingSelectors) ||
      l.siblingSelectors.length > 20 ||
      !l.siblingSelectors.every(
        (s) =>
          typeof s === "string" &&
          s.length <= 500 &&
          /^[A-Za-z0-9_#. >:-]+$/.test(s),
      ))
  )
    throw new LocalizedError("invalidSiblingGroup");
  if (
    !Array.isArray(r.declarations) ||
    !r.declarations.length ||
    r.declarations.length > 24 ||
    !r.declarations.every(validDeclaration) ||
    new Set(r.declarations.map((d) => d.property)).size !==
      r.declarations.length ||
    typeof r.enabled !== "boolean" ||
    !Number.isSafeInteger(r.revision) ||
    r.revision < 0 ||
    typeof r.createdAt !== "string" ||
    typeof r.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(r.createdAt)) ||
    !Number.isFinite(Date.parse(r.updatedAt)) ||
    (r.groupId !== undefined && !/^[\w-]{1,80}$/.test(r.groupId))
  )
    throw new LocalizedError("invalidChange");
}
export function validateState(value: unknown): asserts value is RootState {
  const s = value as RootState;
  if (
    !s ||
    s.schemaVersion !== 1 ||
    !Number.isSafeInteger(s.revision) ||
    s.revision < 0 ||
    !Array.isArray(s.rules) ||
    s.rules.length > 2000 ||
    !s.sites ||
    typeof s.sites !== "object" ||
    Array.isArray(s.sites)
  )
    throw new LocalizedError("unsupportedSchema");
  s.rules.forEach(validateRule);
  if (
    new Set(s.rules.map((r) => r.id)).size !== s.rules.length ||
    Object.entries(s.sites).some(
      ([origin, v]) =>
        !supportedUrl(origin) || !v || typeof v.enabled !== "boolean",
    )
  )
    throw new LocalizedError("inconsistentState");
}
export function transact(
  state: RootState,
  baseRevision: number,
  change: Transaction,
  origin?: string,
): RootState {
  if (state.revision !== baseRevision)
    throw new LocalizedError("transactionConflict");
  if (
    !change ||
    !Array.isArray(change.before) ||
    !Array.isArray(change.after) ||
    change.before.length + change.after.length > 500
  )
    throw new LocalizedError("transactionTooLarge");
  [...change.before, ...change.after].forEach(validateRule);
  for (const list of [change.before, change.after])
    if (new Set(list.map((r) => r.id)).size !== list.length)
      throw new LocalizedError("duplicateId");
  const removed = new Set(change.before.map((r) => r.id));
  if (
    origin &&
    [...change.before, ...change.after].some((r) => r.scope.origin !== origin)
  )
    throw new LocalizedError("crossOriginChange");
  for (const before of change.before)
    if (
      canonical(state.rules.find((r) => r.id === before.id)) !==
      canonical(before)
    )
      throw new LocalizedError("staleChange");
  if (
    change.after.some(
      (r) => !removed.has(r.id) && state.rules.some((x) => x.id === r.id),
    )
  )
    throw new LocalizedError("duplicateId");
  const next = copy(state);
  next.revision++;
  next.rules = next.rules
    .filter((r) => !removed.has(r.id))
    .concat(
      change.after.map((r) => ({
        ...r,
        revision: next.revision,
        updatedAt: new Date().toISOString(),
      })),
    );
  validateState(next);
  return next;
}
