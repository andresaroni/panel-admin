// Mismas monedas y formatos que el generador de proformas, para que los importes se lean igual.
const CURRENCIES: Record<string, { symbol: string; after?: boolean; locale: string; decimals: number }> = {
	USD: { symbol: '$', locale: 'en-US', decimals: 2 },
	EUR: { symbol: '€', after: true, locale: 'de-DE', decimals: 2 },
	MXN: { symbol: '$', locale: 'en-US', decimals: 2 },
	PEN: { symbol: 'S/ ', locale: 'en-US', decimals: 2 },
	COP: { symbol: '$', locale: 'de-DE', decimals: 0 },
	CLP: { symbol: '$', locale: 'de-DE', decimals: 0 },
	ARS: { symbol: '$', locale: 'de-DE', decimals: 2 },
	BOB: { symbol: 'Bs ', locale: 'en-US', decimals: 2 },
	GTQ: { symbol: 'Q', locale: 'en-US', decimals: 2 },
	DOP: { symbol: 'RD$', locale: 'en-US', decimals: 2 },
};
const info = (c: string) => CURRENCIES[c] ?? { symbol: `${c} `, after: false, locale: 'en-US', decimals: 2 };

export const decimalsOf = (currency: string) => info(currency).decimals;

export function money(n: number, currency: string) {
	const { symbol, after, locale, decimals } = info(currency);
	const text = n.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
	return after ? `${text} ${symbol}` : `${symbol}${text}`;
}

/** Suma por moneda: «$360.00», o «$360.00 USD + $900.00 MXN» si hay varias. */
export function sum<T extends { currency: string }>(rows: T[], amount: (row: T) => number) {
	const totals = new Map<string, number>();
	for (const row of rows) totals.set(row.currency, (totals.get(row.currency) ?? 0) + amount(row));
	const list = [...totals].filter(([, n]) => n > 0);
	if (!list.length) return money(0, [...totals.keys()][0] ?? 'USD');
	return list.map(([c, n]) => money(n, c) + (list.length > 1 ? ` ${c}` : '')).join(' + ');
}

export const MONTHS = [
	'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
	'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const pad = (n: number) => String(n).padStart(2, '0');
export const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

// El servidor de Cloudflare está en hora universal: por la noche daría el día siguiente.
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Fecha en Ecuador, «2026-10-13». */
export const localDate = (d = new Date()) => today.format(d);

const parts = (iso: string) => iso.split('-').map(Number);

export function dayMonth(iso: string) {
	const [, m, d] = parts(iso);
	return m ? `${d} de ${MONTHS[m - 1]}` : '';
}

/** Admite fechas incompletas: «2025», «julio de 2025» o «12 de julio de 2025». */
export function dateLong(iso: string) {
	const [y, m, d] = parts(iso);
	if (!m) return iso;
	return `${d ? `${d} de ` : ''}${MONTHS[m - 1]} de ${y}`;
}
