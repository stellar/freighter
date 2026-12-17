/** "error" means the last read failed and nothing has ever loaded. */
export enum HomeSectionStatus {
  IDLE = "idle",
  LOADING = "loading",
  LOADED = "loaded",
  ERROR = "error",
}

/** One account on one network: which read a result belongs to. */
export const accountKey = (network: string, publicKey: string) =>
  `${network}:${publicKey}`;
