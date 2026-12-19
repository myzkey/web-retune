import { setLocale } from "../../src/i18n";
import { describe, it, expect, beforeEach } from "bun:test";
import {
  matches,
  makeScope,
  compareRules,
  transact,
  emptyState,
  validateState,
  validateRule,
  validDeclaration,
  supportedUrl,
  hostPattern,
  type LayoutRule,
  type CssProperty,
} from "../../src/core/model";
beforeEach(() => setLocale("ja"));
const origin = "https://example.com";
const rule = (
  id = "a",
  kind: "page" | "origin" | "path-prefix" = "page",
  path = "/news",
): LayoutRule => ({
  id,
  scope: makeScope(origin + path, kind),
  locator: {
    selectors: ["#sidebar"],
    tagName: "aside",
    parentTagName: "div",
    parentLayout: "flex",
  },
  declarations: [{ property: "width", value: "320px" }],
  enabled: true,
  revision: 0,
  createdAt: "2026-12-19T00:00:00Z",
  updatedAt: "2026-12-19T00:00:00Z",
});
describe("URL scopes (AC-11/12/13)", () => {
  it("matches segment prefixes and preserves origin", () => {
    const scope = makeScope(origin + "/news/", "path-prefix");
    expect(matches(scope, origin + "/news")).toBe(true);
    expect(matches(scope, origin + "/news/a?x=1#hash")).toBe(true);
    for (const u of [
      origin + "/newsletter",
      "http://example.com/news",
      "https://sub.example.com/news",
      "https://example.com:4433/news",
    ])
      expect(matches(scope, u)).toBe(false);
  });
  it("ignores query/hash and orders specificity ahead of recency", () => {
    const a = rule("site", "origin"),
      b = rule("prefix", "path-prefix"),
      c = rule("page");
    a.revision = 100;
    expect(matches(c.scope, origin + "/news?x=y#h")).toBe(true);
    expect([c, b, a].sort(compareRules).map((r) => r.id)).toEqual([
      "site",
      "prefix",
      "page",
    ]);
    expect(
      compareRules(
        rule("short", "path-prefix", "/news"),
        rule("long", "path-prefix", "/news/a"),
      ),
    ).toBeLessThan(0);
  });
  it("rejects restricted URLs and requests host-specific optional permissions", () => {
    for (const url of [
      "chrome://extensions",
      "chrome-extension://abc",
      "file:///tmp/a",
      "https://chromewebstore.google.com/detail/a",
      "https://chrome.google.com/webstore/detail/a",
    ])
      expect(supportedUrl(url)).toBe(false);
    expect(hostPattern("https://example.com:3000/a")).toBe(
      "https://example.com/*",
    );
  });
});
describe("validated single-writer state (AC-22/24)", () => {
  it("persists only a complete transaction and detects stale writes", () => {
    const s = transact(
      emptyState(),
      0,
      { before: [], after: [rule()] },
      origin,
    );
    expect(s.revision).toBe(1);
    expect(s.rules[0].revision).toBe(1);
    expect(() =>
      transact(s, 0, { before: [], after: [rule("b")] }, origin),
    ).toThrow(/別のタブ/);
    expect(s.rules).toHaveLength(1);
  });
  it("checks before snapshots, duplicate IDs, origin and malformed state", () => {
    const s = transact(emptyState(), 0, { before: [], after: [rule()] });
    expect(() => transact(s, 1, { before: [rule()], after: [] })).toThrow(
      /状態/,
    );
    expect(() => transact(s, 1, { before: [], after: [rule()] })).toThrow(
      /重複/,
    );
    expect(() =>
      transact(
        emptyState(),
        0,
        { before: [], after: [rule()] },
        "https://other.com",
      ),
    ).toThrow(/別サイト/);
    expect(() => validateState({ ...emptyState(), schemaVersion: 2 })).toThrow(
      /保存形式/,
    );
  });
  it("accepts identical snapshots regardless of storage object key ordering", () => {
    const s = transact(emptyState(), 0, { before: [], after: [rule()] });
    const ordered = Object.fromEntries(
      Object.entries(s.rules[0]).reverse(),
    ) as LayoutRule;
    expect(transact(s, 1, { before: [ordered], after: [] }).rules).toHaveLength(
      0,
    );
  });
  it("supports grouped undo and redo without mutating the old state", () => {
    const s = transact(emptyState(), 0, {
      before: [],
      after: [rule("a"), rule("b")],
    });
    const undone = transact(s, 1, { before: s.rules, after: [] });
    expect(undone.rules).toHaveLength(0);
    expect(s.rules).toHaveLength(2);
    expect(
      transact(undone, 2, { before: [], after: s.rules }).rules,
    ).toHaveLength(2);
  });
  it("only allows bounded pixel values for the two shared sidebar width properties", () => {
    for (const property of [
      "--app-drawer-width",
      "--ytd-persistent-guide-width",
    ] as const) {
      for (const value of ["24px", "320px", "320.5px", "20000px"])
        expect(validDeclaration({ property, value })).toBe(true);
      for (const value of [
        "0px",
        "23px",
        "20001px",
        "auto",
        "100%",
        "var(--secret)",
        "url(https://x.test)",
        "320px;display:none",
      ])
        expect(validDeclaration({ property, value })).toBe(false);
    }
    expect(
      validDeclaration({
        property: "--arbitrary" as CssProperty,
        value: "320px",
      }),
    ).toBe(false);
  });
  it("rejects CSS/code injection, invalid selectors and oversized declarations", () => {
    for (const value of [
      "url(https://x.test)",
      "1px;}body{display:none",
      "expression(alert(1))",
      "calc(100% + 99999px)",
      "NaNpx",
      "100000px",
    ])
      expect(validDeclaration({ property: "width", value })).toBe(false);
    expect(
      validDeclaration({ property: "position" as CssProperty, value: "fixed" }),
    ).toBe(false);
    expect(
      validDeclaration({
        property: "width",
        value: "min(320px, calc(100% - 40px))",
      }),
    ).toBe(true);
    expect(() =>
      validateRule({
        ...rule(),
        locator: { ...rule().locator, selectors: ['[value="secret"]'] },
      }),
    ).toThrow(/対象/);
  });
});
