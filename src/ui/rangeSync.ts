/** Keeps Basecoat's `--slider-value` track fill in sync after programmatic value/max changes. */
export function syncRangeProgress(input: HTMLInputElement): void {
  const min = parseFloat(input.min || '0');
  const max = parseFloat(input.max || '100');
  const value = parseFloat(input.value || '0');
  const percent = max === min ? 0 : Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  input.style.setProperty('--slider-value', `${percent}%`);
}
