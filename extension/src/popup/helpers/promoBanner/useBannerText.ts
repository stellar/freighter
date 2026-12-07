import { PromoBanner } from "@shared/helpers/promoBanner/types";

export type BannerText = (english: string) => string;

// Turns a banner's English text into the text to show. Every banner
// component reads its text through this, so translations apply in one place.
export const useBannerText = (_banner: PromoBanner): BannerText => {
  return (english) => english;
};
