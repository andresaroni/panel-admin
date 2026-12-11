import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { DOC_DIR, LOGO_DIR, PDF_DIR, all, get, run, saveSettings, transaction } from '../lib/db';
import { DOC_TYPES, KINDS, extOf, joinDate, knownDocument, saveDocument } from '../lib/documents';
import { dateLong, plural } from '../lib/format';
import { MAX_PDF, findOrCreateClient, importPdf, shaOf, syncFolders, syncMessage } from '../lib/import';
import { LOGO_TYPES } from '../lib/logo';
import { readProforma } from '../lib/pdf';
import { STATUSES } from '../lib/status';

const bad = (message: string) => new ActionError({ code: 'BAD_REQUEST', message });

// Los campos vacíos de un formulario llegan como null.
const text = z
	.string()
	.nullable()
	.transform((v) => (v ?? '').trim());
const required = (message: string) => text.pipe(z.string().min(1, message));
const id = z.number().int().positive();
const url = text
	.transform((v) => (v && !/^[a-z][a-z\d+.-]*:\/\//i.test(v) ? `https://${v}` : v))
	.refine((v) => !v || (/^https?:\/\//i.test(v) && URL.canParse(v)), 'Escribe una dirección web válida.');

async function saveLogo(file: File) {
	const ext = LOGO_TYPES[file.type];
	if (!ext) throw bad('El logo debe ser PNG, JPG, WebP, SVG, GIF o AVIF.');
	if (file.size > 5 * 1024 * 1024) throw bad('El logo pesa más de 5 MB.');
	const name = `${randomUUID()}.${ext}`;
	writeFileSync(join(LOGO_DIR, name), new Uint8Array(await file.arrayBuffer()));
	return name;
}

function deleteLogo(name: string) {
	if (name) rmSync(join(LOGO_DIR, name), { force: true });
}

const logoOf = (systemId: number) =>
	get<{ logo: string }>('SELECT logo FROM systems WHERE id = ?', systemId)?.logo ?? '';

const bytesOf = async (file: File) => new Uint8Array(await file.arrayBuffer());

export const server = {
	documents: {
		/** Antes de subir: qué archivos se reconocen solos y cuáles necesitan fecha. */
		inspect: defineAction({
			accept: 'form',
			input: z.object({ files: z.array(z.instanceof(File)) }),
			handler: ({ files }) =>
				Promise.all(
					files.map(async (file): Promise<{ known: string | null; error?: string }> => {
						const ext = extOf(file.name);
						if (!DOC_TYPES[ext]) return { known: null, error: 'Solo se admiten PDF y Word.' };
						if (file.size > MAX_PDF) return { known: null, error: 'Pesa más de 20 MB.' };
						const bytes = await bytesOf(file);
						const before = knownDocument(shaOf(bytes));
						if (before) return { known: `Ya está guardado como «${before.title}».` };
						if (ext !== 'pdf') return { known: null };
						try {
							const p = await readProforma(bytes);
							return { known: `${p.number}${p.client.name && ` de ${p.client.name}`}, ${dateLong(p.date)}. La fecha y los datos se leen del PDF.` };
						} catch {
							return { known: null };
						}
					}),
				),
		}),
		/** Cada lista trae un valor por archivo, en el mismo orden. */
		upload: defineAction({
			accept: 'form',
			input: z.object({
				client: text,
				files: z.array(z.instanceof(File)),
				kind: z.array(z.enum(KINDS)),
				title: z.array(z.string()),
				year: z.array(z.string()),
				month: z.array(z.string()),
				day: z.array(z.string()),
			}),
			handler: async (input) => {
				const done = { nueva: 0, actualizada: 0, repetida: 0 };
				const errors: string[] = [];
				let date = '';
				for (const [i, file] of input.files.entries()) {
					if (!file.size) continue;
					try {
						const ext = extOf(file.name);
						if (!DOC_TYPES[ext]) throw new Error('solo se admiten PDF y Word.');
						if (file.size > MAX_PDF) throw new Error('pesa más de 20 MB.');
						const bytes = await bytesOf(file);
						// Las proformas del generador traen sus datos; lo demás se guarda como documento.
						const imported = ext === 'pdf' ? await importPdf(bytes, file.name).catch(() => null) : null;
						if (imported) {
							done[imported.result]++;
							date = imported.date;
							continue;
						}
						const before = knownDocument(shaOf(bytes));
						if (before) {
							done.repetida++;
							date = before.date;
							continue;
						}
						const docDate = joinDate(input.year[i] ?? '', input.month[i] ?? '', input.day[i] ?? '');
						saveDocument(bytes, {
							name: file.name,
							title: input.title[i]?.trim() ?? '',
							kind: input.kind[i] ?? 'otro',
							date: docDate,
							clientId: findOrCreateClient(input.client),
						});
						done.nueva++;
						date = docDate;
					} catch (cause) {
						errors.push(`${file.name}: ${cause instanceof Error ? cause.message : 'no se pudo guardar.'}`);
					}
				}
				if (!date) throw bad(errors.join(' ') || 'Elige al menos un archivo.');
				const message = [
					done.nueva && `${plural(done.nueva, 'documento guardado', 'documentos guardados')}.`,
					done.actualizada && `${plural(done.actualizada, 'proforma actualizada', 'proformas actualizadas')}.`,
					done.repetida && `${plural(done.repetida, 'ya estaba', 'ya estaban')} en el panel.`,
					...errors,
				];
				return { date, message: message.filter(Boolean).join(' ') };
			},
		}),
		save: defineAction({
			accept: 'form',
			input: z.object({
				id,
				title: required('Escribe el nombre del documento.'),
				kind: z.enum(KINDS),
				client_id: id.nullable(),
				year: text,
				month: text,
				day: text,
			}),
			handler: (d) => {
				let date: string;
				try {
					date = joinDate(d.year, d.month, d.day);
				} catch (cause) {
					throw bad(`Revisa la fecha: ${(cause as Error).message}`);
				}
				run('UPDATE documents SET title = ?, kind = ?, client_id = ?, date = ? WHERE id = ?', d.title, d.kind, d.client_id, date, d.id);
			},
		}),
		remove: defineAction({
			accept: 'form',
			input: z.object({ id }),
			handler: ({ id }) => {
				const file = get<{ sha256: string; ext: string }>('SELECT sha256, ext FROM documents WHERE id = ?', id);
				run('DELETE FROM documents WHERE id = ?', id);
				if (file) rmSync(join(DOC_DIR, `${file.sha256}.${file.ext}`), { force: true });
			},
		}),
	},

	proformas: {
		/** Busca PDF nuevos o editados en tus carpetas. */
		sync: defineAction({
			accept: 'form',
			handler: async () => ({ changes: syncMessage(await syncFolders()) }),
		}),
		setStatus: defineAction({
			accept: 'form',
			input: z.object({ id, status: z.enum(STATUSES) }),
			handler: ({ id, status }) => {
				run('UPDATE proformas SET status = ? WHERE id = ?', status, id);
			},
		}),
		link: defineAction({
			accept: 'form',
			input: z.object({ id, client_id: id.nullable(), system_id: id.nullable() }),
			handler: (p) => {
				run('UPDATE proformas SET client_id = ?, system_id = ? WHERE id = ?', p.client_id, p.system_id, p.id);
			},
		}),
		remove: defineAction({
			accept: 'form',
			input: z.object({ id }),
			handler: ({ id }) => {
				const files = all<{ sha256: string }>('SELECT sha256 FROM versions WHERE proforma_id = ?', id);
				run('DELETE FROM proformas WHERE id = ?', id);
				for (const { sha256 } of files) rmSync(join(PDF_DIR, `${sha256}.pdf`), { force: true });
			},
		}),
	},

	clients: {
		save: defineAction({
			accept: 'form',
			input: z.object({
				id: id.nullable(),
				name: required('Escribe el nombre del cliente.'),
				contact: text,
				email: text,
				phone: text,
				address: text,
				notes: text,
			}),
			handler: (c) => {
				const values = [c.name, c.contact, c.email, c.phone, c.address, c.notes];
				if (!c.id) {
					return {
						id: run('INSERT INTO clients (name, contact, email, phone, address, notes) VALUES (?, ?, ?, ?, ?, ?)', ...values),
					};
				}
				run(
					'UPDATE clients SET name = ?, contact = ?, email = ?, phone = ?, address = ?, notes = ? WHERE id = ?',
					...values, c.id,
				);
				return { id: c.id };
			},
		}),
		remove: defineAction({
			accept: 'form',
			input: z.object({ id }),
			handler: ({ id }) => {
				run('DELETE FROM clients WHERE id = ?', id);
			},
		}),
	},

	systems: {
		save: defineAction({
			accept: 'form',
			input: z.object({
				id: id.nullable(),
				name: required('Escribe el nombre del sistema.'),
				url,
				notes: text,
				client_id: id.nullable(),
				logo: z.instanceof(File).optional(),
				remove_logo: z.boolean(),
			}),
			handler: async (s) => {
				const before = s.id ? logoOf(s.id) : '';
				const uploaded = s.logo?.size ? await saveLogo(s.logo) : '';
				const logo = uploaded || (s.remove_logo ? '' : before);
				const values = [s.name, s.url, s.notes, s.client_id, logo];
				let systemId = s.id;
				if (systemId) {
					run('UPDATE systems SET name = ?, url = ?, notes = ?, client_id = ?, logo = ? WHERE id = ?', ...values, systemId);
				} else {
					systemId = run('INSERT INTO systems (name, url, notes, client_id, logo) VALUES (?, ?, ?, ?, ?)', ...values);
				}
				if (logo !== before) deleteLogo(before);
				return { id: systemId };
			},
		}),
		/** Crea el sistema a partir del nombre de proyecto de tus proformas. */
		fromProject: defineAction({
			accept: 'form',
			input: z.object({ project: required('Falta el proyecto.') }),
			handler: ({ project }) =>
				transaction(() => {
					const owner = get<{ id: number | null }>(
						'SELECT MAX(client_id) AS id FROM proformas WHERE lower(project) = lower(?)',
						project,
					);
					const systemId = run('INSERT INTO systems (name, client_id) VALUES (?, ?)', project, owner?.id ?? null);
					run('UPDATE proformas SET system_id = ? WHERE system_id IS NULL AND lower(project) = lower(?)', systemId, project);
					return { id: systemId };
				}),
		}),
		remove: defineAction({
			accept: 'form',
			input: z.object({ id }),
			handler: ({ id }) => {
				const logo = logoOf(id);
				run('DELETE FROM systems WHERE id = ?', id);
				deleteLogo(logo);
			},
		}),
	},

	settings: {
		save: defineAction({
			accept: 'form',
			input: z.object({ folders: text, generator: url }),
			handler: (values) => saveSettings(values),
		}),
	},
};
