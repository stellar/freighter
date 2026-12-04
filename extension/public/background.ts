import {
  initContentScriptMessageListener,
  initExtensionMessageListener,
  initInstalledListener,
  initAlarmListener,
  initSidebarBehavior,
  initSidebarConnectionListener,
  initSidebarHandoffListener,
} from "background";

function main() {
  // Registered first so nothing else handles the hand-off message before it.
  initSidebarHandoffListener();
  initContentScriptMessageListener();
  initExtensionMessageListener();
  initInstalledListener();
  initAlarmListener();
  initSidebarBehavior();
  initSidebarConnectionListener();
}

main();
