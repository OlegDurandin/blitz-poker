// The host app currently supports Russian only. Keep all new copy in dictionaries
// and reuse existing card/hand terminology until the app gains a locale provider.
import ru from './locales/ru.json';
import lessons from './locales/ru-lessons.json';
const dictionary: Record<string, string> = { ...ru, ...lessons };
export const messageKeys = new Set(Object.keys(dictionary));
export function t(key: string, values: Record<string, string | number> = {}): string {
  return (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (match, name: string) => String(values[name] ?? match));
}
export const percent = (bps: number) => (bps / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
/** Parse decimals explicitly: no exponent, floating point rounding or implicit blank zero. */
export function percentInput(raw: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(raw.trim());
  if (!match) return null;
  const value = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return value <= 10000 ? value : null;
}
