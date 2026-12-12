const LISBON_TZ = "Europe/Lisbon";

export function formatLisbon(iso: string, options: Intl.DateTimeFormatOptions, locale = "en-GB"): string {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: LISBON_TZ }).format(new Date(iso));
}

export function lisbonDayKey(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: LISBON_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}
