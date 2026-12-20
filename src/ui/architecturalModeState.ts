export const ARCHITECTURAL_MODE_STORAGE = 'maison-atelier:architectural-mode:v1';

export function parseArchitecturalMode(raw: string | null): boolean {
  return raw === '1' || raw === 'true';
}

export function serializeArchitecturalMode(enabled: boolean): string {
  return enabled ? '1' : '0';
}
