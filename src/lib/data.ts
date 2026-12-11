import { all, get } from './db';
import { DOC_TYPES, KIND_LABEL, type Kind } from './documents';
import { keyOf } from './import';
import type { Status } from './status';

export interface Client {
	id: number;
	name: string;
	contact: string;
	email: string;
	phone: string;
	address: string;
	notes: string;
}

export interface System {
	id: number;
	name: string;
	url: string;
	notes: string;
	logo: string;
	client_id: number | null;
	client: string | null;
}

export interface Proforma {
	id: number;
	number: string;
	client: string;
	client_id: number | null;
	system_id: number | null;
	project: string;
	date: string;
	valid_until: string;
	currency: string;
	total: number;
	paid: number;
	status: Status;
	/** Observaciones internas, una por línea. */
	notes: string | null;
}

export interface Doc {
	id: number;
	client_id: number | null;
	client: string | null;
	kind: Kind;
	title: string;
	date: string;
	ext: string;
	name: string;
}

export interface Version {
	id: number;
	name: string;
	generated_at: string;
}

const PROFORMA = `
	SELECT p.id, p.number, p.client_id, p.system_id, p.project, p.date, p.valid_until, p.currency, p.total, p.status, p.notes,
		CASE p.status WHEN 'pagada' THEN p.total ELSE p.paid END AS paid,
		COALESCE(c.name, NULLIF(p.pdf_client, ''), 'Sin cliente') AS client
	FROM proformas p LEFT JOIN clients c ON c.id = p.client_id`;

const SYSTEM = 'SELECT s.*, c.name AS client FROM systems s LEFT JOIN clients c ON c.id = s.client_id';

export const listClients = () => all<Client>('SELECT * FROM clients ORDER BY name COLLATE NOCASE');
export const getClient = (id: number) => get<Client>('SELECT * FROM clients WHERE id = ?', id);

export const listSystems = () => all<System>(`${SYSTEM} ORDER BY s.name COLLATE NOCASE`);
export const getSystem = (id: number) => get<System>(`${SYSTEM} WHERE s.id = ?`, id);

export const listProformas = () => all<Proforma>(`${PROFORMA} ORDER BY p.date DESC, p.id DESC`);
export const getProforma = (id: number) => get<Proforma>(`${PROFORMA} WHERE p.id = ?`, id);
/** Las de un mes, «2026-10». */
export const proformasOfMonth = (month: string) =>
	all<Proforma>(`${PROFORMA} WHERE substr(p.date, 1, 7) = ? ORDER BY p.date, p.id`, month);
export const proformasOfClient = (id: number) =>
	all<Proforma>(`${PROFORMA} WHERE p.client_id = ? ORDER BY p.date DESC, p.id DESC`, id);
export const proformasOfSystem = (id: number) =>
	all<Proforma>(`${PROFORMA} WHERE p.system_id = ? ORDER BY p.date DESC, p.id DESC`, id);

const DOC = 'SELECT d.*, c.name AS client FROM documents d LEFT JOIN clients c ON c.id = d.client_id';
export const getDocument = (id: number) => get<Doc>(`${DOC} WHERE d.id = ?`, id);

/** Un renglón del historial: una proforma del generador o un documento subido. */
export interface Entry {
	href: string;
	kind: Kind;
	date: string;
	client: string;
	client_id: number | null;
	title: string;
	/** «PDF» o «Word», solo en los documentos subidos. */
	format?: string;
	proforma?: Proforma;
}

/** Todo lo guardado, de lo más reciente a lo más antiguo. */
export function history(): Entry[] {
	const fromGenerator = listProformas().map(
		(p): Entry => ({
			href: `/proformas/${p.id}`,
			kind: 'proforma',
			date: p.date,
			client: p.client,
			client_id: p.client_id,
			title: [p.number, p.project].filter(Boolean).join(', '),
			proforma: p,
		}),
	);
	const uploaded = all<Doc>(`${DOC} ORDER BY d.id DESC`).map(
		(d): Entry => ({
			href: `/proformas/documento/${d.id}`,
			kind: d.kind,
			date: d.date,
			client: d.client ?? 'Sin cliente',
			client_id: d.client_id,
			title: d.title,
			format: DOC_TYPES[d.ext]?.label,
		}),
	);
	return [...fromGenerator, ...uploaded].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** Busca cada palabra en el cliente, el título, el tipo y la fecha, sin distinguir acentos. */
export function matches(entry: Entry, text: string) {
	const content = keyOf([entry.client, entry.title, KIND_LABEL[entry.kind], entry.format, entry.date].join(' '));
	return keyOf(text).split(' ').every((word) => content.includes(word));
}

/** Una observación por línea, sin la numeración o viñeta que traiga escrita. */
export const observationsOf = (notes: string | null) =>
	(notes ?? '')
		.split('\n')
		.map((line) => line.replace(/^\s*(?:[-•*]|\d{1,2}[.)])\s+/, '').trim())
		.filter(Boolean);

/** Cuántas hay en cada mes: { '2026-10': 3 }, del más antiguo al más reciente. */
export const monthCounts = () =>
	Object.fromEntries(
		all<{ month: string; n: number }>(
			'SELECT substr(date, 1, 7) AS month, COUNT(*) AS n FROM proformas GROUP BY 1 ORDER BY 1',
		).map((r) => [r.month, r.n]),
	);

/** Los PDF de una proforma; el primero es el vigente. */
export const versionsOf = (proformaId: number) =>
	all<Version>(
		'SELECT id, name, generated_at FROM versions WHERE proforma_id = ? ORDER BY generated_at DESC, id DESC',
		proformaId,
	);

/** Proyectos que aparecen en tus proformas y aún no están en Sistemas. */
export const suggestedSystems = () =>
	all<{ project: string }>(`
		SELECT p.project FROM proformas p
		WHERE p.project <> '' AND p.system_id IS NULL
			AND NOT EXISTS (SELECT 1 FROM systems s WHERE lower(s.name) = lower(p.project))
		GROUP BY lower(p.project) ORDER BY p.project`);

/** Lo aprobado que falta cobrar. */
export const owed = (p: Proforma) => (p.status === 'aprobada' ? p.total - p.paid : 0);
/** Las rechazadas no suman. */
export const billed = (p: Proforma) => (p.status === 'rechazada' ? 0 : p.total);
