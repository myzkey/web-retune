import { describe, it, expect, afterEach } from "bun:test";
import { rpc } from "../../src/core/rpc";
import en from "../../public/_locales/en/messages.json";
import ja from "../../public/_locales/ja/messages.json";
import {
  resolveLocale,
  translate,
  formatMessage,
  setLocale,
  currentLocale,
  currentPreference,
  initI18n,
  watchLanguage,
  t,
} from "../../src/i18n";

afterEach(() => setLocale("en"));
describe("localization catalogs and fallback", () => {
  it("provides matching nonempty translations and placeholder sets", () => {
    expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort());
    const placeholders = (s: string) =>
      [...new Set(s.match(/\$[1-9]/g) ?? [])].sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(en[key].message.trim().length).toBeGreaterThan(0);
      expect(ja[key].message.trim().length).toBeGreaterThan(0);
      expect(placeholders(ja[key].message)).toEqual(
        placeholders(en[key].message),
      );
      if (key !== "languageJa")
        expect(en[key].message).not.toMatch(/[ぁ-んァ-ヶ一-龯]/);
    }
  });
  it("normalizes regional Japanese and falls back to English for unsupported languages", () => {
    for (const locale of ["ja", "ja-JP", "JA_jp"])
      expect(resolveLocale(locale)).toBe("ja");
    for (const locale of ["en-GB", "fr-FR", "de", "ar", "javanese", ""])
      expect(resolveLocale(locale)).toBe("en");
    expect(translate("fr-FR", "editLayout")).toBe("Edit layout");
    expect(translate("ja-JP", "editLayout")).toBe("レイアウトを編集");
  });
  it("formats whole sentences without recursively substituting untrusted values", () => {
    expect(translate("en", "summaryCount", 0)).toBe("Saved: 0");
    expect(translate("ja", "summaryCount", 3)).toBe("保存済み 3件");
    expect(translate("en", "resizeMismatch", 400, 300)).toContain(
      "target: 400 px; actual: 300 px",
    );
    expect(formatMessage("$$ $1 $2", ["$2", "<img src=x>"])).toBe(
      "$ $2 <img src=x>",
    );
  });
  it("keeps machine message keys stable while changing display language", () => {
    setLocale("en");
    expect(currentLocale()).toBe("en");
    expect(t("applied")).toBe("Applied");
    setLocale("ja");
    expect(t("applied")).toBe("適用中");
    expect(() => setLocale("fr" as "en")).toThrow();
  });
  it("translates worker error keys in the receiving UI language", async () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "chrome");
    Object.defineProperty(globalThis, "chrome", {
      configurable: true,
      value: {
        runtime: {
          sendMessage: async () => ({
            ok: false,
            error: "サイト指定が正しくありません。",
            errorKey: "invalidSite",
            substitutions: [],
          }),
        },
      },
    });
    try {
      setLocale("en");
      await expect(rpc()).rejects.toThrow("The site address is invalid.");
    } finally {
      if (previous) Object.defineProperty(globalThis, "chrome", previous);
      else Reflect.deleteProperty(globalThis, "chrome");
    }
  });
  it("defaults missing or invalid preferences to English on Japanese Chrome and preserves explicit choices", async () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "chrome");
    let stored: unknown;
    Object.defineProperty(globalThis, "chrome", {
      configurable: true,
      value: {
        i18n: { getUILanguage: () => "ja-JP" },
        storage: { local: { get: async () => ({ uiLanguage: stored }) } },
      },
    });
    try {
      for (const value of [undefined, null, "invalid"]) {
        stored = value;
        setLocale("ja");
        await initI18n();
        expect(currentPreference()).toBe("en");
        expect(currentLocale()).toBe("en");
      }
      for (const value of ["ja", "en", "auto"] as const) {
        stored = value;
        await initI18n();
        expect(currentPreference()).toBe(value);
        expect(currentLocale()).toBe(value === "en" ? "en" : "ja");
      }
    } finally {
      if (previous) Object.defineProperty(globalThis, "chrome", previous);
      else Reflect.deleteProperty(globalThis, "chrome");
    }
  });
  it("returns open screens to English when the preference is removed", () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "chrome");
    let listener:
      | ((
          changes: Record<string, chrome.storage.StorageChange>,
          area: string,
        ) => void)
      | undefined;
    let calls = 0;
    Object.defineProperty(globalThis, "chrome", {
      configurable: true,
      value: {
        i18n: { getUILanguage: () => "ja-JP" },
        storage: {
          onChanged: {
            addListener: (fn: typeof listener) => {
              listener = fn;
            },
            removeListener: (fn: typeof listener) => {
              expect(fn).toBe(listener);
              listener = undefined;
            },
          },
        },
      },
    });
    try {
      const stop = watchLanguage(() => {
        calls++;
      });
      setLocale("ja");
      listener!({ uiLanguage: { oldValue: "ja" } }, "local");
      expect(currentPreference()).toBe("en");
      expect(currentLocale()).toBe("en");
      listener!({ uiLanguage: { newValue: "auto" } }, "local");
      expect(currentPreference()).toBe("auto");
      expect(currentLocale()).toBe("ja");
      expect(calls).toBe(2);
      stop();
    } finally {
      if (previous) Object.defineProperty(globalThis, "chrome", previous);
      else Reflect.deleteProperty(globalThis, "chrome");
    }
  });
  it("covers every HTML localization marker and keeps Japanese copy out of application logic", async () => {
    for (const file of ["public/popup.html", "public/options.html"]) {
      const html = await Bun.file(file).text();
      for (const match of html.matchAll(
        /data-i18n(?:-aria-label|-title)?="([^"]+)"/g,
      ))
        expect(match[1] in en).toBe(true);
    }
    for await (const file of new Bun.Glob("src/**/*.ts").scan("."))
      expect(await Bun.file(file).text()).not.toMatch(/[ぁ-んァ-ヶ一-龯]/);
  });
});
