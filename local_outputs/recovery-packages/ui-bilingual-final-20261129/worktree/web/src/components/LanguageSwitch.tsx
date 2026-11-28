import { useSyncExternalStore } from "react";
import { getLanguage, setLanguage, subscribeLanguage } from "../i18n/language";

export function LanguageSwitch() {
  const language = useSyncExternalStore(subscribeLanguage, getLanguage, () => "en" as const);
  return <div className="language-switch" role="group" aria-label="Language / 语言" data-i18n-ignore>
    <button type="button" lang="zh-CN" aria-label="中文" aria-pressed={language === "zh"} onClick={() => setLanguage("zh")}>中</button>
    <span aria-hidden="true">/</span>
    <button type="button" lang="en" aria-label="English" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>Eng</button>
  </div>;
}
