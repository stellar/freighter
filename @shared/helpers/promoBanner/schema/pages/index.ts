// See types.ts for where this folder is mirrored.
import { variant } from "../../spec";
import { showcasePage } from "./showcase";
import { spotlightPage } from "./spotlight";

// Every page type, by its `type`. To add one, write its file in this folder
// and list it here with the schema version it arrived in.
export const page = variant(
  "type",
  {
    showcase: showcasePage,
    spotlight: spotlightPage,
  },
  { since: { spotlight: 3 } },
);
