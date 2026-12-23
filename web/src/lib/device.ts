const MOBILE_OR_TABLET_UA_RE =
  /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet|Silk|Kindle|PlayBook|CriOS|FxiOS|EdgiOS|EdgA/i;

export interface HeaderReader {
  get(name: string): string | null;
}

/**
 * Returns true for phone and tablet browsers (Android, iOS, iPadOS, mobile/tablet UAs,
 * or Chromium's Sec-CH-UA-Mobile: ?1 client hint). Desktop PCs return false.
 */
export function isMobileOrTabletHeaders(headersLike: HeaderReader): boolean {
  const chMobile = headersLike.get("sec-ch-ua-mobile")?.trim();
  if (chMobile === "?1") return true;

  const chPlatform = headersLike.get("sec-ch-ua-platform")?.trim().toLowerCase() ?? "";
  if (chPlatform.includes("android") || chPlatform.includes("ios")) return true;

  const ua = headersLike.get("user-agent") ?? "";
  return MOBILE_OR_TABLET_UA_RE.test(ua);
}
