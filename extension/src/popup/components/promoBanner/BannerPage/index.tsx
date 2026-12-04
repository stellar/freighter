import React from "react";

import { BannerPageProps, ShowcasePage } from "../ShowcasePage";
import { SpotlightPage } from "../SpotlightPage";

// Draws the layout a banner's `page.type` names. A layout the validator
// accepts always has a component here.
export const BannerPage = (props: BannerPageProps) => {
  const { page } = props.banner;
  if (!page) {
    return null;
  }
  switch (page.type) {
    case "showcase":
      return <ShowcasePage {...props} page={page} />;
    case "spotlight":
      return <SpotlightPage {...props} page={page} />;
    default:
      return null;
  }
};
