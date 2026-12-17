/** "error" means the last read failed and nothing has ever loaded. */
export type HomeSectionStatus = "idle" | "loading" | "loaded" | "error";

/** One account on one network: which read a result belongs to. */
export const accountKey = (network: string, publicKey: string) =>
  `${network}:${publicKey}`;
