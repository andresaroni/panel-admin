import type { Client, DocRow, Panel, ProformaRow, SystemRow } from './db';
import { DOC_TYPES, KIND_LABEL, type Kind } from './documents';
import { keyOf } from './import';

export type { Client };
/** Con el nombre de su cliente. */
export type System = SystemRow & { client: string | null };
export type Proforma = ProformaRow & { client: string };
export type Doc = DocRow & { client: string | null };

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'es');
const newestFirst = (a: ProformaRow, b: ProformaRow) => b.date.localeCompare(a.date) || b.id - a.id;

export const getClient = (panel: Panel, id: number | null) => panel.clients.find((c) => c.id === id);
export const listClients = (panel: Panel) => [...panel.clients].sort(byName);

const withClient = <T extends { client_id: number | null }>(panel: Panel, row: T) => ({
	...row,
	client: getClient(panel, row.client_id)?.name ?? null,
});

export const listSystems = (panel: Panel): System[] => panel.systems.map((s) => withClient(panel, s)).sort(byName);
export const getSystem = (panel: Panel, id: number) => listSystems(panel).find((s) => s.id === id);

/** De la más reciente a la más antigua. */
export const listProformas = (panel: Panel): Proforma[] =>
	[...panel.proformas].sort(newestFirst).map((row) => {
		const p = withClient(panel, row);
		return {
			...p,
			client: p.client ?? (p.pdf_client || 'Sin cliente'),
			// Una proforma pagada está pagada entera, diga lo que diga el PDF.
			paid: p.status === 'pagada' ? p.total : p.paid,
		};
	});
export const getProforma = (panel: Panel, id: number) => listProformas(panel).find((p) => p.id === id);
/** Las de un mes, «2026-10», desde el día 1. */
export const proformasOfMonth = (panel: Panel, month: string) =>
	listProformas(panel).filter((p) => p.date.startsWith(month)).reverse();
export const proformasOfClient = (panel: Panel, id: number) => listProformas(panel).filter((p) => p.client_id === id);
export const proformasOfSystem = (panel: Panel, id: number) => listProformas(panel).filter((p) => p.system_id === id);

const listDocuments = (panel: Panel): Doc[] => panel.documents.map((d) => withClient(panel, d)).reverse();
export const getDocument = (panel: Panel, id: number) => listDocuments(panel).find((d) => d.id === id);

/** Un renglón del historial: una proforma del generador o un documento subido. */
export interface Entry {
	href: string;
	kind: Kind;
	date: string;
	client: string;
	client_id: number | null;
	title: string;
	/** Lo que también sirve para buscarlo, aunque no se vea. */
	keywords?: string;
	/** «PDF» o «Word», solo en los documentos subidos. */
	format?: string;
	proforma?: Proforma;
}

/** Cómo se llama una proforma mientras no le pongas un nombre: «PRO-2026-022, Frankodealers». */
export const originalTitle = (p: { number: string; project: string }) => [p.number, p.project].filter(Boolean).join(', ');

/** Todo lo guardado, de lo más reciente a lo más antiguo. */
export function history(panel: Panel): Entry[] {
	const fromGenerator = listProformas(panel).map((p): Entry => {
		const original = originalTitle(p);
		return {
			href: `/proformas/${p.id}`,
			kind: 'proforma',
			date: p.date,
			client: p.client,
			client_id: p.client_id,
			title: p.title || original,
			keywords: original,
			proforma: p,
		};
	});
	const uploaded = listDocuments(panel).map(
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
	const content = keyOf([entry.client, entry.title, entry.keywords, KIND_LABEL[entry.kind], entry.format, entry.date].join(' '));
	return keyOf(text).split(' ').every((word) => content.includes(word));
}

/** Una observación por línea, sin la numeración o viñeta que traiga escrita. */
export const observationsOf = (notes: string) =>
	notes
		.split('\n')
		.map((line) => line.replace(/^\s*(?:[-•*]|\d{1,2}[.)])\s+/, '').trim())
		.filter(Boolean);

/** Cuántas hay en cada mes: { '2026-10': 3 }, del más antiguo al más reciente. */
export function monthCounts(panel: Panel) {
	const counts: Record<string, number> = {};
	for (const p of listProformas(panel).reverse()) {
		const month = p.date.slice(0, 7);
		counts[month] = (counts[month] ?? 0) + 1;
	}
	return counts;
}

/** Los PDF de una proforma; el primero es el vigente. */
export const versionsOf = (p: ProformaRow) =>
	[...p.versions].sort((a, b) => b.generated_at.localeCompare(a.generated_at) || b.id - a.id);

/** Proyectos que aparecen en tus proformas y aún no están en Sistemas. */
export function suggestedSystems(panel: Panel) {
	const known = new Set(panel.systems.map((s) => s.name.toLowerCase()));
	const found = new Map<string, string>();
	for (const p of panel.proformas) {
		const key = p.project.toLowerCase();
		if (key && !p.system_id && !known.has(key) && !found.has(key)) found.set(key, p.project);
	}
	return [...found.values()].sort((a, b) => a.localeCompare(b, 'es'));
}

/** Lo aprobado que falta cobrar. */
export const owed = (p: Proforma) => (p.status === 'aprobada' ? p.total - p.paid : 0);
/** Las rechazadas no suman. */
export const billed = (p: Proforma) => (p.status === 'rechazada' ? 0 : p.total);
