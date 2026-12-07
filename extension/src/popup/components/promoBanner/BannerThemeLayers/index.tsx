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
  const [hasImageFailed, setHasImageFailed] = useState(false);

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
      {theme.imageUrl && !hideImage && !hasImageFailed ? (
        <img
          className="BannerThemeLayers__image"
          src={theme.imageUrl}
          alt=""
          onError={() => setHasImageFailed(true)}
        />
      ) : null}
      {theme.modifiers.includes("glow") ? (
        <div className="BannerThemeLayers__glow" />
      ) : null}
    </div>
  );
};
