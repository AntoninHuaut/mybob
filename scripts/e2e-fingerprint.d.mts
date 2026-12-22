export function checkedOutFiles(listing: string): string[];
export function fingerprint(
  files: string[],
  read?: (path: string) => string | NodeJS.ArrayBufferView,
): string;
