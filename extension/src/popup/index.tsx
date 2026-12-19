import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "popup/helpers/localizationConfig";
import { initColorScheme } from "popup/helpers/systemTheme";
import { syncThemePreferenceFromStorage } from "popup/helpers/themePreference";

// Import global CSS from Stellar Design System
import "@stellar/design-system/build/styles.min.css";
// Inter, which SDS names as its font but doesn't ship
import "./styles/fonts.scss";
// Varial palette override — must come after the SDS stylesheet
import "./styles/varialPalette.scss";
import "./styles/vendor/tailwind.css";

// Before render: sets the body's theme class, which index.html leaves out.
// Until then the page shows the html background public/static/theme-init.js
// picked (light when it can't tell — light-first, same as mobile).
initColorScheme();
syncThemePreferenceFromStorage();

const root = createRoot(document.getElementById("root")!);
root.render(<App />);
