import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter, Routes, Route } from "react-router-dom";
import { HomePage } from "./pages/HomePage";
import { ProjectDetail } from "./pages/ProjectDetail";
import { AudioPoolPage } from "./pages/AudioPoolPage";
import { ProjectsProvider } from "./context/ProjectsContext";
import { TablePreferencesProvider } from "./context/TablePreferencesContext";
import {
  installSelectWheelStepping, installRangeWheelStepping, installToggleWheelStepping, installWheelGuard,
} from "./utils/wheelStep";
import { installUiZoom } from "./utils/uiZoom";
import { flagMissingFlexGap, installPointerEventsShim } from "./legacyWebKit";
import '@fortawesome/fontawesome-free/css/all.min.css';

// Old macOS webviews (Safari 11-13 engines): no-ops on current ones, see legacyWebKit.ts
installPointerEventsShim();
flagMissingFlexGap();

// The browser's own history-based scroll restoration fights HomePage's manual
// save/restore (sessionStorage-keyed, see HomePage.tsx) on route changes -
// most noticeably in the Tauri webview (WebKit), which is more eager than
// Chromium about auto-resetting scroll on SPA navigation. Manual mode makes
// our own restore the sole authority.
if ('scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual';
}

// Esc closes the topmost modal by clicking its close button, so each modal's own
// close logic runs. Modals without a close button (e.g. mid-conversion) are unaffected.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  // A context menu opened inside a modal is the topmost layer - it closes first, on
  // its own handler, exactly as useEscapeClose treats it.
  if (document.querySelector('.context-menu')) return;
  const overlays = document.querySelectorAll('.modal-overlay');
  const top = overlays[overlays.length - 1];
  const close = top?.querySelector<HTMLElement>('.modal-close');
  if (!close) return;
  close.click();
  // Closing removes the overlay synchronously, so a page-level handler later in this
  // same keypress would look, see no modal, and act - on a project page that means
  // navigating away. The keypress has been spent on the modal: stop it here.
  e.stopImmediatePropagation();
});

// The wheel runs through a drop-down's values while the pointer is over it, so a list
// can be gone through without opening it. Installed once for the whole app: a select
// already carries its options and which one is chosen, so there is nothing a component
// could usefully add here. The guard keeps a page being scrolled from stepping the fields
// that pass under the pointer.
installWheelGuard();
installSelectWheelStepping();
installRangeWheelStepping();
installToggleWheelStepping();

// Ctrl + / Ctrl - / Ctrl 0 zoom the whole UI, kept for the next launch (see utils/uiZoom).
installUiZoom();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ProjectsProvider>
      <TablePreferencesProvider>
        <HashRouter>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/project" element={<ProjectDetail />} />
            <Route path="/audio-pool" element={<AudioPoolPage />} />
          </Routes>
        </HashRouter>
      </TablePreferencesProvider>
    </ProjectsProvider>
  </React.StrictMode>,
);
