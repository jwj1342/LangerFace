import messages from "./zh-en.json" with { type: "json" };

export type Language = "zh" | "en";
const key = "langerface.language";
const listeners = new Set<() => void>();
const preferredLanguage = (value: string | null): Language => value === "zh" ? "zh" : "en";
let language: Language = "en";
try { language = preferredLanguage(localStorage.getItem(key)); } catch { /* Session-only preference. */ }
export const getLanguage = () => language;
export function subscribeLanguage(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
const normalize = (value: string) => value.replace(/\s+/g, " ").trim();
const catalog: Record<string, string> = Object.fromEntries(Object.entries(messages).map(([source, target]) => [normalize(source), target]));
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Single characters are useful as standalone React text nodes, but must not
// rewrite parts of filenames or clinician-entered names in composite labels.
const phrases = Object.keys(catalog).filter(value => value.length > 1).sort((a, b) => b.length - a.length);
const pattern = new RegExp(phrases.map(escape).join("|"), "g");
/** Translate presentation copy only. Domain values, model inputs and exports stay unchanged. */
export function english(source: string): string {
  const text = normalize(source);
  if (!/[\u3400-\u9fff]/u.test(text)) return source;
  const exact = catalog[text];
  if (exact !== undefined) return source.replace(source.trim(), exact);
  return source.replace(pattern, match => catalog[match])
    .replace(/(\d)\s*条(?=[\s。，；·/）]|$)/g, "$1 lines")
    .replace(/(\d)\s*个(?=[\s。，；·/）]|$)/g, "$1")
    .replace(/(\d)\s*点(?=[\s。，；·/）]|$)/g, "$1 points")
    .replace(/(\d)\s*分(?=[\s.。，；·/）]|$)/g, "$1 points");
}
export const t = (source: string): string => language === "en" ? english(source) : source;
const sourceTexts = new WeakMap<Text, { source: string; painted: string }>();
/** Snapshot readers must retain source copy, rather than persisting translated UI. */
export function sourceText(node: { textContent?: string | null } | null | undefined): string {
  if (!node) return "";
  if (typeof Node === "undefined" || !(node instanceof Node)) return node.textContent || "";
  if (node instanceof Text) {
    const record = sourceTexts.get(node);
    return record && node.data === record.painted ? record.source : node.data;
  }
  return Array.from(node.childNodes).map(sourceText).join("");
}
export function setLanguage(next: Language): void {
  try { localStorage.setItem(key, next); } catch { /* Keep working without storage. */ }
  if (next === language) return;
  language = next;
  listeners.forEach(listener => listener());
}

/** Legacy controllers and React both own text in these workbenches. Change only
 * text-node data and display attributes, never elements, input values or state.
 * Keep source copy so switching back is lossless, including messages created
 * after a switch. Incremental observation excludes per-frame canvas/style writes.
 */
export function mountInterfaceLanguage(): () => void {
  const texts = new Map<Text, { source: string; painted: string }>();
  const attributes = new Map<Element, Map<string, { source: string; painted: string }>>();
  const names = ["title", "placeholder", "aria-label", "aria-description", "aria-valuetext", "alt"];
  const excluded = "script,style,[contenteditable=true],[data-i18n-ignore],#developerSourceFileName,#langerface-wrinkle-debug-snapshot";
  const ignored = (element: Element | null) => !element || Boolean(element.closest(excluded));
  const paintText = (node: Text) => {
    if (ignored(node.parentElement) || node.parentElement?.closest("textarea")) return;
    const previous = texts.get(node);
    const source = previous && node.data === previous.painted ? previous.source : node.data;
    if (!previous && !/[\u3400-\u9fff]/u.test(source)) return;
    // An option's implicit value must not change when its display label changes.
    if (node.parentElement instanceof HTMLOptionElement && !node.parentElement.hasAttribute("value"))
      node.parentElement.value = node.parentElement.textContent || "";
    const painted = t(source);
    texts.set(node, { source, painted });
    sourceTexts.set(node, { source, painted });
    if (node.data !== painted) node.data = painted;
  };
  const paintAttributes = (element: Element) => {
    if (ignored(element)) return;
    const records = attributes.get(element) || new Map();
    for (const name of names) {
      const value = element.getAttribute(name);
      if (value === null) { records.delete(name); continue; }
      const previous = records.get(name);
      const source = previous && value === previous.painted ? previous.source : value;
      if (!previous && !/[\u3400-\u9fff]/u.test(source)) continue;
      const painted = t(source); records.set(name, { source, painted });
      if (value !== painted) element.setAttribute(name, painted);
    }
    if (records.size) attributes.set(element, records);
  };
  const visit = (node: Node) => {
    if (node instanceof Text) { paintText(node); return; }
    if (!(node instanceof Element) || ignored(node)) return;
    paintAttributes(node);
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(child) { return child instanceof Element && ignored(child) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; },
    });
    for (let child = walker.nextNode(); child; child = walker.nextNode()) {
      if (child instanceof Text) paintText(child);
      else if (child instanceof Element) paintAttributes(child);
    }
  };
  const prune = () => {
    for (const node of texts.keys()) if (!node.isConnected) texts.delete(node);
    for (const node of attributes.keys()) if (!node.isConnected) attributes.delete(node);
  };
  const observe = () => observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: names });
  const handle = (records: MutationRecord[]) => {
    observer.disconnect();
    for (const record of records) {
      if (record.type === "childList") record.addedNodes.forEach(visit);
      else visit(record.target);
    }
    prune(); observe();
  };
  const observer = new MutationObserver(handle);
  const initialTitle = document.title;
  const refresh = () => {
    // Drain controller writes first, before repainting retained source strings.
    const pending = observer.takeRecords();
    if (pending.length) handle(pending);
    observer.disconnect();
    document.documentElement.lang = language === "en" ? "en" : "zh-CN";
    document.title = t(initialTitle);
    visit(document.body); prune(); observe();
    window.dispatchEvent(new CustomEvent("langerface:language-change", { detail: language }));
  };
  const unsubscribe = subscribeLanguage(refresh);
  const storage = (event: StorageEvent) => { if (event.key === key || event.key === null) setLanguage(preferredLanguage(event.newValue)); };
  window.addEventListener("storage", storage);
  refresh();
  return () => { observer.disconnect(); unsubscribe(); window.removeEventListener("storage", storage); texts.clear(); attributes.clear(); };
}
