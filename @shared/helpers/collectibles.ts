const NON_NEGATIVE_INTEGER = /^\d+$/;

/**
 * Orders collectible token IDs so a collection's collectibles keep one order
 * across reads (the backend returns them in the order its token reads finish).
 *
 * Two non-negative integer IDs compare by value, at any size ("2" before
 * "10"); the same value written with leading zeros ("7", "007") then falls
 * back to the strings. A numeric ID comes before a non-numeric one, and two
 * non-numeric IDs compare by code unit.
 */
export const compareTokenIds = (a: string, b: string): number => {
  const isANumeric = NON_NEGATIVE_INTEGER.test(a);
  const isBNumeric = NON_NEGATIVE_INTEGER.test(b);

  if (isANumeric && isBNumeric) {
    // Compares by value without Number's precision limit: drop leading zeros,
    // then a longer string is larger and same-length strings compare by digits.
    const aDigits = a.replace(/^0+(?=\d)/, "");
    const bDigits = b.replace(/^0+(?=\d)/, "");
    if (aDigits.length !== bDigits.length) {
      return aDigits.length - bDigits.length;
    }
    if (aDigits !== bDigits) {
      return aDigits < bDigits ? -1 : 1;
    }
    if (a === b) {
      return 0;
    }
    return a < b ? -1 : 1;
  }

  if (isANumeric) {
    return -1;
  }
  if (isBNumeric) {
    return 1;
  }
  // Code-unit order, not localeCompare: it never ties two different IDs and
  // doesn't depend on the locale, so both apps order them the same way.
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
};
