import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import { App } from "./App";
import "./styles.css";
import { mountInterfaceLanguage } from "./i18n/language";

const stopInterfaceLanguage = mountInterfaceLanguage();
if (import.meta.hot) import.meta.hot.dispose(stopInterfaceLanguage);

const root = document.getElementById("root");
if (!root) throw new Error("React root element #root was not found");

createRoot(root).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
