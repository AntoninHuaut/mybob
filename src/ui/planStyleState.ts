export const PLAN_COLORS_STORAGE = 'maison-atelier:plan-colors:v1';

export function parsePlanColors(raw: string | null): boolean {
  return raw === '1' || raw === 'true';
}

export function serializePlanColors(colors: boolean): string {
  return colors ? '1' : '0';
}
