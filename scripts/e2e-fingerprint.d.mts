export function isBrowserTestInput(path: string): boolean;
export function fingerprint(
  files: string[],
  read?: (path: string) => string | NodeJS.ArrayBufferView,
): string;
