import React, { useState } from "react";

import { BannerThemeProps, withModifiers } from "../theme";

import "./styles.scss";

interface BannerThemeLayersProps {
  theme: BannerThemeProps;
  // The glow has one fixed size on the card and another on the page.
  size: "card" | "page";
  // The page's image theme draws its own image, which scrolls with the
  // content.
  hideImage?: boolean;
}

// A theme's background, bottom to top: the fill, the gradient, the image
// and the glow. It fills its nearest positioned ancestor and sits behind
// that ancestor's content.
export const BannerThemeLayers = ({
  theme,
  size,
  hideImage = false,
}: BannerThemeLayersProps) => {
  // The URL that failed to load. A banner with a different image URL can
  // take over this same component, and its image should still be tried.
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);

  if (theme.textTone === null) {
    return null;
  }

  return (
    <div
      className={withModifiers("BannerThemeLayers", [
        ...theme.modifiers,
        `size-${size}`,
      ])}
      style={theme.style}
      aria-hidden="true"
    >
      {theme.imageUrl && !hideImage && failedImageUrl !== theme.imageUrl ? (
        <img
          className="BannerThemeLayers__image"
          src={theme.imageUrl}
          alt=""
          onError={() => setFailedImageUrl(theme.imageUrl)}
        />
      ) : null}
      {theme.modifiers.includes("glow") ? (
        <div className="BannerThemeLayers__glow" />
      ) : null}
    </div>
  );
};
