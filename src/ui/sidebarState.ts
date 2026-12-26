/** Whether the left panel stays open beside the scene, on a screen wide enough for both. */
export const SIDEBAR_STORAGE = 'maison-atelier:sidebar:v1';

export function parseSidebarOpen(raw: string | null): boolean {
  return raw === 'open';
}

export function serializeSidebarOpen(open: boolean): string {
  return open ? 'open' : 'collapsed';
}
