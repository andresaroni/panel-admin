import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, type Dirent } from 'node:fs';
import { basename, join } from 'node:path';
import { PDF_DIR, all, get, run, settings, transaction } from './db';
import { plural } from './format';
import { readProforma, type PdfProforma } from './pdf';

export const MAX_PDF = 20 * 1024 * 1024;

export const keyOf = (name: string) =>
	name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const clientNamed = (key: string) =>
	all<{ id: number; name: string }>('SELECT id, name FROM clients').find((c) => keyOf(c.name) === key)?.id;

/** El cliente con ese nombre, sin distinguir acentos ni mayúsculas; si no existe, se crea. */
export function findOrCreateClient(name: string): number | null {
	const key = keyOf(name);
	return key ? (clientNamed(key) ?? run('INSERT INTO clients (name) VALUES (?)', name.trim())) : null;
}

/** El cliente de la proforma: el que ya existe con ese nombre, o uno nuevo con sus datos. */
function clientFor({ client }: PdfProforma): number | null {
	const key = keyOf(client.name);
	if (!key) return null;
	// Si renombraste al cliente en el panel, sus proformas anteriores dicen quién es.
	const known = get<{ id: number }>(
		'SELECT client_id AS id FROM proformas WHERE client_key = ? AND client_id IS NOT NULL ORDER BY generated_at DESC LIMIT 1',
		key,
	);
	if (known) return known.id;
	const same = clientNamed(key);
	if (same) return same;
	return run(
		'INSERT INTO clients (name, contact, email, phone, address) VALUES (?, ?, ?, ?, ?)',
		client.name, client.contact, client.email, client.phone, client.address,
	);
}

export const shaOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export interface Imported {
	result: 'nueva' | 'actualizada' | 'repetida';
	date: string;
}

/** Guarda el PDF y sus datos. Devuelve null si es la proforma de muestra y no se quiere traer. */
export async function importPdf(bytes: Uint8Array, name: string, { examples = true } = {}): Promise<Imported | null> {
	const sha = shaOf(bytes);
	const same = get<{ date: string }>(
		'SELECT p.date FROM versions v JOIN proformas p ON p.id = v.proforma_id WHERE v.sha256 = ?',
		sha,
	);
	if (same) return { result: 'repetida', date: same.date };

	const pdf = await readProforma(bytes);
	if (pdf.example && !examples) return null;

	writeFileSync(join(PDF_DIR, `${sha}.pdf`), bytes);
	return transaction(() => {
		const key = keyOf(pdf.client.name);
		const before = get<{ id: number; generated_at: string; date: string }>(
			'SELECT id, generated_at, date FROM proformas WHERE number = ? AND client_key = ?',
			pdf.number, key,
		);
		let id: number;
		let date = pdf.date;
		let result: Imported['result'] = before ? 'actualizada' : 'nueva';
		if (!before) {
			const system = get<{ id: number }>('SELECT id FROM systems WHERE lower(name) = lower(?)', pdf.project);
			id = run(
				`INSERT INTO proformas (number, pdf_client, client_key, client_id, system_id, project, date, valid_until,
					currency, total, paid, status, pdf_status, generated_at, notes)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				pdf.number, pdf.client.name, key, clientFor(pdf), system?.id ?? null, pdf.project, pdf.date, pdf.validUntil,
				pdf.currency, pdf.total, pdf.paid, pdf.status, pdf.status, pdf.generatedAt, pdf.notes,
			);
		} else {
			id = before.id;
			if (pdf.generatedAt >= before.generated_at) {
				// El estado puesto en el panel se respeta, salvo que lo hayas cambiado también en el generador.
				run(
					`UPDATE proformas SET project = ?, date = ?, valid_until = ?, currency = ?, total = ?, paid = ?,
						status = CASE WHEN pdf_status = ? THEN status ELSE ? END, pdf_status = ?, generated_at = ?, notes = ?
					WHERE id = ?`,
					pdf.project, pdf.date, pdf.validUntil, pdf.currency, pdf.total, pdf.paid,
					pdf.status, pdf.status, pdf.status, pdf.generatedAt, pdf.notes, id,
				);
			} else {
				// Una versión más antigua: se guarda, pero no cambia los datos.
				date = before.date;
				result = 'repetida';
			}
		}
		run('INSERT INTO versions (proforma_id, sha256, name, generated_at) VALUES (?, ?, ?, ?)', id, sha, name, pdf.generatedAt);
		return { result, date };
	});
}

const foldersOf = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);
export const missingFolders = () => foldersOf(settings().folders).filter((path) => !existsSync(path));

/** Lee las observaciones de las proformas que se guardaron antes de que el panel las mostrara. */
async function fillNotes() {
	const rows = all<{ id: number; sha256: string }>(`
		SELECT p.id, (SELECT sha256 FROM versions WHERE proforma_id = p.id ORDER BY generated_at DESC, id DESC LIMIT 1) AS sha256
		FROM proformas p WHERE p.notes IS NULL`);
	for (const { id, sha256 } of rows) {
		let notes = '';
		try {
			notes = (await readProforma(readFileSync(join(PDF_DIR, `${sha256}.pdf`)))).notes;
		} catch {
			// Sin el PDF no hay de dónde leerlas.
		}
		run('UPDATE proformas SET notes = ? WHERE id = ?', notes, id);
	}
}

/** Los PDF de proformas de una carpeta y sus subcarpetas. Lo que no se puede abrir se salta; Ajustes avisa si falta una. */
function* proformasIn(folder: string, depth = 0): Generator<string> {
	let entries: Dirent[];
	try {
		entries = readdirSync(folder, { withFileTypes: true });
	} catch {
		return;
	}
	for (const entry of entries) {
		const path = join(folder, entry.name);
		if (entry.isDirectory()) {
			if (depth < 6 && !/^(\.|node_modules$)/.test(entry.name)) yield* proformasIn(path, depth + 1);
		} else if (/^proforma.*\.pdf$/i.test(entry.name)) yield path;
	}
}

export interface Synced {
	nuevas: number;
	actualizadas: number;
}

async function scan(): Promise<Synced> {
	await fillNotes();
	const found: Synced = { nuevas: 0, actualizadas: 0 };
	for (const path of foldersOf(settings().folders).flatMap((folder) => [...proformasIn(folder)])) {
		let bytes: Uint8Array;
		let stamp: string;
		try {
			const info = statSync(path);
			stamp = `${info.mtimeMs}-${info.size}`;
			if (info.size > MAX_PDF || get('SELECT 1 FROM seen WHERE path = ? AND stamp = ?', path, stamp)) continue;
			bytes = readFileSync(path);
		} catch {
			continue; // Abierto por otro programa: se intenta en la siguiente visita.
		}
		try {
			const done = await importPdf(bytes, basename(path), { examples: false });
			if (done?.result === 'nueva') found.nuevas++;
			if (done?.result === 'actualizada') found.actualizadas++;
		} catch {
			// Un PDF con ese nombre que no es del generador.
		}
		run('INSERT INTO seen VALUES (?, ?) ON CONFLICT (path) DO UPDATE SET stamp = excluded.stamp', path, stamp);
	}
	return found;
}

let running: Promise<Synced> | null = null;
/** Trae los PDF nuevos o editados de tus carpetas. Las visitas simultáneas comparten la búsqueda. */
export const syncFolders = () => (running ??= scan().finally(() => (running = null)));

/** Lo que cambió, para mostrarlo; vacío si no cambió nada. */
export const syncMessage = ({ nuevas, actualizadas }: Synced) =>
	[
		actualizadas && `${plural(actualizadas, 'proforma actualizada', 'proformas actualizadas')}.`,
		nuevas && `${plural(nuevas, 'proforma nueva', 'proformas nuevas')}.`,
	]
		.filter(Boolean)
		.join(' ');
