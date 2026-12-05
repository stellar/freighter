import { redirectMessagesToBackground } from "contentScript/helpers/redirectMessagesToBackground";
import { listenForSidebarHandoff } from "contentScript/helpers/listenForSidebarHandoff";

redirectMessagesToBackground();
listenForSidebarHandoff();
