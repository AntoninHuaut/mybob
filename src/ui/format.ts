export const escapeHtml = (value: unknown) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
export const number = (value: number, digits = 2, maxDigits = digits) =>
  value.toLocaleString('fr-FR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: maxDigits,
  });
export const area = (value: number) => `${number(value)} m²`;
/** A plan length given in metres, shown in centimetres to the millimetre: « 420 cm », « 12,5 cm ». */
export const centimetresLabel = (metres: number) =>
  `${(Math.round(metres * 1000) / 10).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} cm`;

/** Level name for a phone header: « RDC », or the first word when no other level shares it. */
export function shortLevelName(name: string, names: readonly string[]): string {
  if (/^rez[- ]de[- ]chauss[ée]e$/i.test(name.trim())) return 'RDC';
  const word = (text: string) => text.trim().split(/\s+/)[0];
  const first = word(name);
  const shared = names.some((other) => other !== name && word(other) === first);
  return name.length > 12 && first.length > 3 && !shared ? first : name;
}
