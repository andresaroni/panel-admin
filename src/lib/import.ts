import type { Panel } from './db';
import { plural } from './format';
import { readProforma, type PdfProforma } from './pdf';

/** Un archivo ya subido a R2. */
export interface Uploaded {
	sha: string;
	name: string;
	/** Los datos de la proforma que el navegador leyó del PDF; vacío si no los trae. */
	meta: string;
}

export const keyOf = (name: string) =>
	name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const clientNamed = (panel: Panel, key: string) => panel.clients.find((c) => keyOf(c.name) === key)?.id;

function addClient(panel: Panel, client: { name: string; contact?: string; email?: string; phone?: string; address?: string }) {
	const id = panel.nextId++;
	panel.clients.push({ id, contact: '', email: '', phone: '', address: '', notes: '', ...client });
	return id;
}

/** El cliente con ese nombre, sin distinguir acentos ni mayúsculas; si no existe, se crea. */
export function findOrCreateClient(panel: Panel, name: string): number | null {
	const key = keyOf(name);
	return key ? (clientNamed(panel, key) ?? addClient(panel, { name: name.trim() })) : null;
}

/** El cliente de la proforma: el que ya existe con ese nombre, o uno nuevo con sus datos. */
function clientFor(panel: Panel, { client }: PdfProforma): number | null {
	const key = keyOf(client.name);
	if (!key) return null;
	// Si renombraste al cliente en el panel, sus proformas anteriores dicen quién es.
	const known = panel.proformas.filter((p) => p.client_key === key && p.client_id).sort((a, b) => b.generated_at.localeCompare(a.generated_at))[0];
	return known?.client_id ?? clientNamed(panel, key) ?? addClient(panel, client);
}

export interface Imported {
	result: 'nueva' | 'actualizada' | 'repetida';
	date: string;
}

/** Guarda los datos de una proforma del generador. Devuelve null si el archivo no lo es. */
export function importProforma(panel: Panel, file: Uploaded): Imported | null {
	const pdf = readProforma(file.meta);
	if (!pdf) return null;
	const same = panel.proformas.find((p) => p.versions.some((v) => v.sha256 === file.sha));
	if (same) return { result: 'repetida', date: same.date };

	// Lo que cambia con cada PDF.
	const current = {
		project: pdf.project,
		date: pdf.date,
		valid_until: pdf.validUntil,
		currency: pdf.currency,
		total: pdf.total,
		paid: pdf.paid,
		pdf_status: pdf.status,
		generated_at: pdf.generatedAt,
		notes: pdf.notes,
	};
	const key = keyOf(pdf.client.name);
	let row = panel.proformas.find((p) => p.number === pdf.number && p.client_key === key);
	let done: Imported;
	if (!row) {
		row = {
			...current,
			id: panel.nextId++,
			number: pdf.number,
			pdf_client: pdf.client.name,
			client_key: key,
			client_id: clientFor(panel, pdf),
			system_id: panel.systems.find((s) => s.name.toLowerCase() === pdf.project.toLowerCase())?.id ?? null,
			status: pdf.status,
			versions: [],
		};
		panel.proformas.push(row);
		done = { result: 'nueva', date: pdf.date };
	} else if (pdf.generatedAt >= row.generated_at) {
		// El estado puesto en el panel se respeta, salvo que lo hayas cambiado también en el generador.
		const status = row.pdf_status === pdf.status ? row.status : pdf.status;
		Object.assign(row, current, { status });
		done = { result: 'actualizada', date: pdf.date };
	} else {
		// Una versión más antigua: se guarda, pero no cambia los datos.
		done = { result: 'repetida', date: row.date };
	}
	row.versions.push({ id: panel.nextId++, sha256: file.sha, name: file.name, generated_at: pdf.generatedAt });
	panel.removed = panel.removed.filter((sha) => sha !== file.sha);
	return done;
}

/** Trae los PDF de tu carpeta, sin la proforma de muestra ni las que eliminaste. Devuelve qué cambió. */
export function importFolder(panel: Panel, files: Uploaded[]) {
	const count = { nueva: 0, actualizada: 0, repetida: 0 };
	for (const file of files) {
		if (panel.removed.includes(file.sha) || readProforma(file.meta)?.example) continue;
		const done = importProforma(panel, file);
		if (done) count[done.result]++;
	}
	return [
		count.actualizada && `${plural(count.actualizada, 'proforma actualizada', 'proformas actualizadas')}.`,
		count.nueva && `${plural(count.nueva, 'proforma nueva', 'proformas nuevas')}.`,
	]
		.filter(Boolean)
		.join(' ');
}
