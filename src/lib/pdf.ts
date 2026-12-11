import { PDFDocument } from 'pdf-lib';
import { decimalsOf, localDate } from './format';
import { STATUSES, type Status } from './status';

/** Marca con la que el generador guarda los datos de la proforma dentro del PDF. */
const PREFIX = 'v0-proforma-v1:';

export interface PdfProforma {
	number: string;
	status: Status;
	date: string;
	validUntil: string;
	currency: string;
	total: number;
	paid: number;
	project: string;
	client: { name: string; contact: string; email: string; phone: string; address: string };
	generatedAt: string;
	/** Observaciones, una por línea. */
	notes: string;
	/** La proforma de muestra que trae el generador. */
	example: boolean;
}

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const pct = (v: unknown) => Math.max(0, Math.min(100, num(v)));
const dateOr = (v: unknown, fallback: string) =>
	/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(str(v)) ? str(v) : fallback;

/** Mismo cálculo que `src/lib/calc.ts` del generador, para que el total coincida con el del PDF. */
function totals(raw: Raw, currency: string) {
	const factor = 10 ** decimalsOf(currency);
	const round = (n: number) => Math.round((n + Number.EPSILON) * factor) / factor;
	const services = (Array.isArray(raw.services) ? raw.services : []) as (Raw | null)[];
	const subtotal = round(
		services
			.filter((s) => str(s?.description) || num(s?.amount) > 0)
			.reduce((acc, s) => acc + round(num(s?.amount)), 0),
	);
	const taxable = round(subtotal - round(subtotal * (pct(raw.discountPercentage) / 100)));
	const total = round(taxable + round(taxable * (pct(raw.taxRate) / 100)));
	return { total, paid: round(Math.min(total, Math.max(0, num(raw.amountPaid)))) };
}

export async function readProforma(bytes: Uint8Array): Promise<PdfProforma> {
	let doc: PDFDocument;
	try {
		doc = await PDFDocument.load(bytes, { updateMetadata: false });
	} catch {
		throw new Error('no se pudo leer como PDF.');
	}

	const keywords = doc.getKeywords() ?? '';
	if (!keywords.startsWith(PREFIX)) throw new Error('no lo creó tu generador de proformas.');

	let raw: Raw;
	try {
		raw = JSON.parse(Buffer.from(keywords.slice(PREFIX.length), 'base64').toString('utf8'));
	} catch {
		throw new Error('tiene los datos dañados.');
	}
	const number = str(raw?.proformaNumber);
	if (!number) throw new Error('no tiene número de proforma.');

	let created = new Date();
	try {
		created = doc.getCreationDate() ?? created;
	} catch {
		// Sin fecha legible se usa la de hoy.
	}

	const currency = str(raw.currency) || 'USD';
	const company = str(raw.clientCompany);
	return {
		number,
		status: STATUSES.find((s) => s === raw.status) ?? 'pendiente',
		date: dateOr(raw.date, localDate(created)),
		validUntil: dateOr(raw.validUntil, ''),
		currency,
		...totals(raw, currency),
		project: str(raw.projectName),
		client: {
			name: company || str(raw.clientContact),
			contact: company ? str(raw.clientContact) : '',
			email: str(raw.clientEmail),
			phone: str(raw.clientPhone),
			address: str(raw.clientAddress),
		},
		generatedAt: created.toISOString(),
		notes: str(raw.additionalNotes),
		example: str(raw.yourEmail).endsWith('.example'),
	};
}
