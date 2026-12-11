import { env } from 'cloudflare:workers';
import type { Kind } from './documents';
import { localDate } from './format';
import type { Status } from './status';

/*
 * En R2 hay:
 *   panel.json               todos los datos
 *   archivos/<sha256>.<ext>  los PDF y Word, comprimidos con gzip; la huella es la del original
 *   logos/<nombre>           los logos de los sistemas
 *   respaldos/<fecha>.json   los datos tal como estaban al empezar cada día con cambios
 */
const DATA = 'panel.json';
export const fileKey = (sha256: string, ext: string) => `archivos/${sha256}.${ext}`;
export const logoKey = (name: string) => `logos/${name}`;

export interface Client {
	id: number;
	name: string;
	contact: string;
	email: string;
	phone: string;
	address: string;
	notes: string;
}

export interface SystemRow {
	id: number;
	name: string;
	url: string;
	notes: string;
	logo: string;
	client_id: number | null;
}

/** Cada PDF descargado de una misma proforma. */
export interface Version {
	id: number;
	sha256: string;
	name: string;
	generated_at: string;
}

export interface ProformaRow {
	id: number;
	number: string;
	pdf_client: string;
	client_key: string;
	client_id: number | null;
	system_id: number | null;
	project: string;
	/** El nombre que le pusiste para el historial; sin él se ven su número y proyecto. */
	title?: string;
	date: string;
	valid_until: string;
	currency: string;
	total: number;
	paid: number;
	status: Status;
	/** El estado que traía el último PDF. */
	pdf_status: Status;
	generated_at: string;
	/** Observaciones, una por línea. */
	notes: string;
	versions: Version[];
}

/** Contratos, proformas antiguas y otros archivos. */
export interface DocRow {
	id: number;
	client_id: number | null;
	kind: Kind;
	title: string;
	/** «2025», «2025-07» o «2025-07-12», según lo que se sepa. */
	date: string;
	sha256: string;
	ext: string;
	name: string;
}

export interface Panel {
	nextId: number;
	/** Día del último respaldo. */
	backup: string;
	clients: Client[];
	systems: SystemRow[];
	proformas: ProformaRow[];
	documents: DocRow[];
	/** sha256 de los PDF eliminados, para no volver a traerlos de la carpeta. */
	removed: string[];
	settings: { generator: string };
}

const empty = (): Panel => ({
	nextId: 1,
	backup: '',
	clients: [],
	systems: [],
	proformas: [],
	documents: [],
	removed: [],
	settings: { generator: 'http://localhost:4321' },
});

export async function loadPanel(): Promise<Panel> {
	const file = await env.ARCHIVOS.get(DATA);
	return file ? file.json<Panel>() : empty();
}

/**
 * Cambia los datos y los guarda. Si otra ventana guardó mientras tanto, se vuelve a intentar sobre lo nuevo,
 * así que `work` puede ejecutarse más de una vez. Si `work` falla no se guarda nada.
 */
export async function change<T>(locals: App.Locals, work: (panel: Panel) => T): Promise<T> {
	for (let attempt = 0; attempt < 5; attempt++) {
		const file = await env.ARCHIVOS.get(DATA);
		const text = await file?.text();
		const panel: Panel = text ? JSON.parse(text) : empty();
		const result = work(panel);

		const today = localDate();
		if (text && panel.backup !== today) await env.ARCHIVOS.put(`respaldos/${today}.json`, text);
		panel.backup = today;

		const saved = await env.ARCHIVOS.put(DATA, JSON.stringify(panel), {
			onlyIf: file ? { etagMatches: file.etag } : { etagDoesNotMatch: '*' },
		});
		if (saved) {
			locals.panel = panel;
			return result;
		}
	}
	throw new Error('No se pudo guardar porque hay otra ventana guardando. Inténtalo de nuevo.');
}

/** Borra un PDF o Word, salvo que todavía lo use otra proforma o documento. */
export async function deleteFile(panel: Panel, sha256: string, ext: string) {
	const used =
		panel.documents.some((d) => d.sha256 === sha256) ||
		panel.proformas.some((p) => p.versions.some((v) => v.sha256 === sha256));
	if (!used) await env.ARCHIVOS.delete(fileKey(sha256, ext));
}

/** Responde con un archivo guardado. */
export async function sendFile(key: string, headers: Record<string, string>) {
	const file = await env.ARCHIVOS.get(key);
	if (!file) return new Response('El archivo no existe.', { status: 404 });
	const all = new Headers({ 'X-Content-Type-Options': 'nosniff', ...headers });
	const body = file.body as unknown as ReadableStream<Uint8Array<ArrayBuffer>>;
	if (file.httpMetadata?.contentEncoding !== 'gzip') return new Response(body, { headers: all });
	// Al desarrollar, Vite corta las respuestas comprimidas: se abren aquí.
	if (import.meta.env.DEV) return new Response(body.pipeThrough(new DecompressionStream('gzip')), { headers: all });
	// En Cloudflare se envían tal cual y los abre el navegador, así el servidor no gasta tiempo en eso.
	all.set('Content-Encoding', 'gzip');
	const init = { headers: all, encodeBody: 'manual' };
	return new Response(body, init);
}
