// Reads the comma separated host list in PROMO_BANNER_IMAGE_HOSTS.
export const parseImageHosts = (value: string | undefined): string[] =>
  (value ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host !== "");

// Hosts a banner's images may load from. Every build takes the list from
// PROMO_BANNER_IMAGE_HOSTS: extension/.env locally, a repository variable in
// CI. With the variable unset no host is allowed, so a banner that carries
// an image is rejected and a banner without one still shows.
export const PROMO_BANNER_IMAGE_HOSTS: readonly string[] = parseImageHosts(
  process.env.PROMO_BANNER_IMAGE_HOSTS,
);

// Amplitude documents no hard cap on a variant's payload and recommends
// staying under 10 KB. The preview panel shows a payload's size against it.
export const PROMO_BANNER_MAX_PAYLOAD_BYTES = 10 * 1024;
