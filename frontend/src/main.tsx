import { StrictMode } from "react";

import { createRoot } from "react-dom/client";

import App from "./App";

import { LanguageProvider } from "./i18n/LanguageContext";
import { ThemeProvider } from "./lib/theme";
import { VoicePreferenceProvider } from "./lib/voicePreference";
import { PlatformStatusProvider } from "./lib/PlatformStatusContext";
import { initPerformanceClass } from "./lib/network";
import { prefetchAppData } from "./lib/prefetch";
import { initTelegram } from "./lib/telegram";
import "./index.css";

initPerformanceClass();
initTelegram();
prefetchAppData();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <PlatformStatusProvider>
        <VoicePreferenceProvider>
          <LanguageProvider>
            <App />
          </LanguageProvider>
        </VoicePreferenceProvider>
      </PlatformStatusProvider>
    </ThemeProvider>
  </StrictMode>
);


