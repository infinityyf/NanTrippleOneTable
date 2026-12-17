/** Logical paths under boot/, play/, detail/ or original/. */
export function hasAsset(path: string): boolean
/** Returns a public immutable media URL. Throws on an unknown logical path. */
export function asset(path: string): string
