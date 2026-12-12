/** Persistent desktop sidebar state and collapsed launcher layout preference. */
export const SIDEBAR_STORAGE = 'maison-atelier:sidebar:v1';
export const SIDEBAR_STYLE_STORAGE = 'maison-atelier:sidebar-style:v1';

export type SidebarCollapsedStyle = 'rail' | 'pill';

export function parseSidebarOpen(raw: string | null): boolean {
  return raw === 'open';
}

export function parseSidebarStyle(raw: string | null): SidebarCollapsedStyle {
  return raw === 'pill' ? 'pill' : 'rail';
}

export function serializeSidebarOpen(open: boolean): string {
  return open ? 'open' : 'collapsed';
}
