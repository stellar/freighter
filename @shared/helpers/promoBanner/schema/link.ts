// See types.ts for where this folder is mirrored.
import { id, object, oneOf, text } from "../spec";
import { action } from "./action";

export const BUTTON_STYLES = [
  "primary",
  "secondary",
  "tertiary",
  "text",
] as const;

const linkFields = { id: id(), label: text(), action };

export const button = object({ ...linkFields, style: oneOf(BUTTON_STYLES) });

// The link under a page's items. It has one look, so it takes no style.
export const footerLink = object(linkFields);
