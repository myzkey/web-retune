import en from "../../public/_locales/en/messages.json";
import ja from "../../public/_locales/ja/messages.json";

export type Locale = "en" | "ja";
export type LanguagePreference = Locale | "auto";
export type MessageKey = keyof typeof en;
const catalogs = { en, ja };
export const languageStorageKey = "uiLanguage";
export const defaultLanguage: Locale = "en";

export function resolveLocale(language: string): Locale {
  return /^ja(?:[-_]|$)/i.test(language) ? "ja" : "en";
}
function browserLanguage(): string {
  if (typeof chrome !== "undefined" && chrome.i18n?.getUILanguage)
    return chrome.i18n.getUILanguage();
  return typeof navigator !== "undefined" ? navigator.language : "en";
}
function storedPreference(value: unknown): LanguagePreference {
  return value === "ja" || value === "en" || value === "auto"
    ? value
    : defaultLanguage;
}
let preference: LanguagePreference = defaultLanguage;
let locale: Locale = defaultLanguage;
export function currentLocale(): Locale {
  return locale;
}
export function currentPreference(): LanguagePreference {
  return preference;
}
export function setLocale(value: LanguagePreference): void {
  if (!["auto", "en", "ja"].includes(value))
    throw new Error(t("invalidLanguage"));
  preference = value;
  locale = value === "auto" ? resolveLocale(browserLanguage()) : value;
}
export function formatMessage(
  message: string,
  substitutions: readonly (string | number)[] = [],
): string {
  return message.replace(
    /\$\$|\$([1-9])/g,
    (match, index: string | undefined) =>
      match === "$$" ? "$" : String(substitutions[Number(index) - 1] ?? ""),
  );
}
export function translate(
  language: string,
  key: MessageKey,
  ...substitutions: (string | number)[]
): string {
  const dictionary: Partial<Record<MessageKey, { message: string }>> =
    catalogs[resolveLocale(language)];
  const message = dictionary[key]?.message || en[key].message;
  return formatMessage(message, substitutions);
}
export function t(
  key: MessageKey,
  ...substitutions: (string | number)[]
): string {
  return translate(locale, key, ...substitutions);
}
export async function initI18n(): Promise<void> {
  if (typeof chrome === "undefined" || !chrome.storage?.local) return;
  const stored = (await chrome.storage.local.get(languageStorageKey))[
    languageStorageKey
  ];
  setLocale(storedPreference(stored));
}
export async function saveLanguage(value: LanguagePreference): Promise<void> {
  if (!["auto", "ja", "en"].includes(value))
    throw new Error(t("invalidLanguage"));
  await chrome.storage.local.set({ [languageStorageKey]: value });
  setLocale(value);
}
export function watchLanguage(onChange: () => void): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string,
  ) => {
    if (area !== "local" || !changes[languageStorageKey]) return;
    const value = changes[languageStorageKey].newValue;
    setLocale(storedPreference(value));
    onChange();
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
export function localizeDocument(root: Document | ShadowRoot): void {
  if (root instanceof Document) {
    root.documentElement.lang = locale;
    root.documentElement.dir = "ltr";
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-i18n]"))
    el.textContent = t(el.dataset.i18n as MessageKey);
  for (const [attribute, datasetKey] of [
    ["aria-label", "i18nAriaLabel"],
    ["title", "i18nTitle"],
  ] as const) {
    for (const el of root.querySelectorAll<HTMLElement>(
      `[data-${datasetKey.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}]`,
    ))
      el.setAttribute(attribute, t(el.dataset[datasetKey] as MessageKey));
  }
}
export function renderLanguagePicker(select: HTMLSelectElement): void {
  select.setAttribute("aria-label", t("language"));
  select.setAttribute("title", t("language"));
  select.replaceChildren(
    new Option(t("languageEn"), "en"),
    new Option(t("languageJa"), "ja"),
    new Option(t("languageAuto"), "auto"),
  );
  select.value = preference;
}
export function bindLanguagePicker(
  select: HTMLSelectElement,
  onError: (error: unknown) => void,
): void {
  renderLanguagePicker(select);
  select.addEventListener("change", () => {
    const value = select.value as LanguagePreference;
    select.disabled = true;
    void saveLanguage(value)
      .catch(onError)
      .finally(() => {
        select.disabled = false;
        renderLanguagePicker(select);
      });
  });
}

export function isMessageKey(value: unknown): value is MessageKey {
  return typeof value === "string" && Object.hasOwn(en, value);
}
// Errors cross runtime contexts as stable keys; the receiving UI translates them.
export class LocalizedError extends Error {
  constructor(
    readonly messageKey: MessageKey,
    readonly substitutions: (string | number)[] = [],
  ) {
    super(t(messageKey, ...substitutions));
    this.name = "LocalizedError";
  }
}
