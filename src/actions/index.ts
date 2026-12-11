import { env } from 'cloudflare:workers';
import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { getClient, originalTitle } from '../lib/data';
import { change, deleteFile, fileKey, logoKey } from '../lib/db';
import { DOC_TYPES, KINDS, extOf, joinDate, knownDocument } from '../lib/documents';
import { dateLong, plural } from '../lib/format';
import { importFolder, importProforma, proformaOf } from '../lib/import';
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

// Un archivo que el navegador ya subió (o va a subir) a /archivos/subir.
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const uploaded = z.object({ sha, name: z.string(), meta: z.string() });
const isStored = async (sha256: string, name: string) => !!(await env.ARCHIVOS.head(fileKey(sha256, extOf(name))));

async function saveLogo(file: File) {
	const ext = LOGO_TYPES[file.type];
	if (!ext) throw bad('El logo debe ser PNG, JPG, WebP, SVG, GIF o AVIF.');
	if (file.size > 5 * 1024 * 1024) throw bad('El logo pesa más de 5 MB.');
	const name = `${crypto.randomUUID()}.${ext}`;
	await env.ARCHIVOS.put(logoKey(name), await file.arrayBuffer());
	return name;
}

async function deleteLogo(name: string) {
	if (name) await env.ARCHIVOS.delete(logoKey(name));
}

export const server = {
	documents: {
		/** Antes de subir: qué archivos se reconocen solos. Los demás (null) necesitan fecha. A las proformas se les puede poner nombre. */
		inspect: defineAction({
			input: z.array(uploaded),
			handler: (files, { locals }) =>
				files.map((file) => {
					const before = knownDocument(locals.panel, file.sha);
					if (before) return { note: `Ya está guardado como «${before.title}».` };
					const p = readProforma(file.meta);
					return (
						p && {
							note: `${p.number}${p.client.name && ` de ${p.client.name}`}, ${dateLong(p.date)}. La fecha y los datos se leen del PDF.`,
							proforma: { title: proformaOf(locals.panel, p)?.title ?? '', original: originalTitle(p) },
						}
					);
				}),
		}),
		/** Anota los archivos que el navegador acaba de subir. Cada lista trae un valor por archivo, en el mismo orden. */
		upload: defineAction({
			accept: 'form',
			input: z.object({
				client_id: id.nullable(),
				sha: z.array(sha),
				name: z.array(z.string()),
				meta: z.array(z.string()),
				kind: z.array(z.enum(KINDS)),
				title: z.array(z.string()),
				year: z.array(z.string()),
				month: z.array(z.string()),
				day: z.array(z.string()),
			}),
			handler: async (input, { locals }) => {
				const stored = await Promise.all(input.sha.map((sha, i) => isStored(sha, input.name[i] ?? '')));
				return change(locals, (panel) => {
					const done = { nueva: 0, actualizada: 0, repetida: 0 };
					const errors: string[] = [];
					let date = '';
					for (const [i, sha] of input.sha.entries()) {
						const name = input.name[i] ?? '';
						try {
							if (!DOC_TYPES[extOf(name)]) throw new Error('solo se admiten PDF y Word.');
							if (!stored[i]) throw new Error('no se terminó de subir.');
							// Las proformas del generador traen sus datos; lo demás se guarda como documento.
							const imported = importProforma(panel, { sha, name, meta: input.meta[i] ?? '' });
							if (imported) {
								imported.row.title = input.title[i]?.trim() || imported.row.title;
								done[imported.result]++;
								date = imported.date;
								continue;
							}
							const before = knownDocument(panel, sha);
							if (before) {
								done.repetida++;
								date = before.date;
								continue;
							}
							const docDate = joinDate(input.year[i] ?? '', input.month[i] ?? '', input.day[i] ?? '');
							panel.documents.push({
								id: panel.nextId++,
								client_id: getClient(panel, input.client_id)?.id ?? null,
								kind: input.kind[i] ?? 'otro',
								title: input.title[i]?.trim() || name.replace(/\.[^.]+$/, ''),
								date: docDate,
								sha256: sha,
								ext: extOf(name),
								name,
							});
							done.nueva++;
							date = docDate;
						} catch (cause) {
							errors.push(`${name}: ${(cause as Error).message}`);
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
				});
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
			handler: ({ id, year, month, day, ...fields }, { locals }) => {
				let date: string;
				try {
					date = joinDate(year, month, day);
				} catch (cause) {
					throw bad(`Revisa la fecha: ${(cause as Error).message}`);
				}
				return change(locals, (panel) => {
					const doc = panel.documents.find((d) => d.id === id);
					if (doc) Object.assign(doc, fields, { date });
				});
			},
		}),
		remove: defineAction({
			accept: 'form',
			input: z.object({ id }),
			handler: async ({ id }, { locals }) => {
				const doc = await change(locals, (panel) => {
					const doc = panel.documents.find((d) => d.id === id);
					panel.documents = panel.documents.filter((d) => d !== doc);
					return doc;
				});
				if (doc) await deleteFile(locals.panel, doc.sha256, doc.ext);
			},
		}),
	},

	proformas: {
		/** Trae los PDF nuevos o editados que el navegador encontró en tu carpeta y ya subió. */
		sync: defineAction({
			input: z.array(uploaded).max(50),
			handler: async (files, { locals }) => {
				const stored = await Promise.all(files.map((f) => isStored(f.sha, f.name)));
				if (stored.includes(false)) throw bad('Un archivo no se terminó de subir.');
				return { changes: await change(locals, (panel) => importFolder(panel, files)) };
			},
		}),
		/** El nombre que se ve en el historial; vacío vuelve al número y proyecto. */
		rename: defineAction({
			accept: 'form',
			input: z.object({ id, title: text }),
			handler: ({ id, title }, { locals }) =>
				change(locals, (panel) => {
					const row = panel.proformas.find((p) => p.id === id);
					if (row) row.title = title;
				}),
		}),
		setStatus: defineAction({
			accept: 'form',
			input: z.object({ id, status: z.enum(STATUSES) }),
			handler: ({ id, status }, { locals }) =>
				change(locals, (panel) => {
					const row = panel.proformas.find((p) => p.id === id);
					if (row) row.status = status;
				}),
		}),
		link: defineAction({
			accept: 'form',
			input: z.object({ id, client_id: id.nullable(), system_id: id.nullable() }),
			handler: ({ id, ...links }, { locals }) =>
				change(locals, (panel) => {
					const row = panel.proformas.find((p) => p.id === id);
					if (row) Object.assign(row, links);
				}),
		}),
		remove: defineAction({
			accept: 'form',
			input: z.object({ id }),
			handler: async ({ id }, { locals }) => {
				const files = await change(locals, (panel) => {
					const row = panel.proformas.find((p) => p.id === id);
					panel.proformas = panel.proformas.filter((p) => p !== row);
					const shas = row?.versions.map((v) => v.sha256) ?? [];
					panel.removed.push(...shas);
					return shas;
				});
				for (const sha of files) await deleteFile(locals.panel, sha, 'pdf');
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
			handler: ({ id, ...fields }, { locals }) =>
				change(locals, (panel) => {
					if (!id) {
						const created = panel.nextId++;
						panel.clients.push({ id: created, ...fields });
						return { id: created };
					}
					const client = panel.clients.find((c) => c.id === id);
					if (client) Object.assign(client, fields);
					return { id };
				}),
		}),
		remove: defineAction({
			accept: 'form',
			input: z.object({ id }),
			handler: ({ id }, { locals }) =>
				change(locals, (panel) => {
					panel.clients = panel.clients.filter((c) => c.id !== id);
					for (const row of [...panel.systems, ...panel.proformas, ...panel.documents]) {
						if (row.client_id === id) row.client_id = null;
					}
				}),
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
			handler: async ({ id, logo, remove_logo, ...fields }, { locals }) => {
				const added = logo?.size ? await saveLogo(logo) : '';
				const saved = await change(locals, (panel) => {
					let system = panel.systems.find((s) => s.id === id);
					if (!system) {
						system = { id: panel.nextId++, logo: '', ...fields };
						panel.systems.push(system);
					}
					const before = system.logo;
					Object.assign(system, fields, { logo: added || (remove_logo ? '' : before) });
					return { id: system.id, unused: system.logo === before ? '' : before };
				});
				await deleteLogo(saved.unused);
				return { id: saved.id };
			},
		}),
		/** Crea el sistema a partir del nombre de proyecto de tus proformas. */
		fromProject: defineAction({
			accept: 'form',
			input: z.object({ project: required('Falta el proyecto.') }),
			handler: ({ project }, { locals }) =>
				change(locals, (panel) => {
					const own = panel.proformas.filter((p) => p.project.toLowerCase() === project.toLowerCase());
					const id = panel.nextId++;
					panel.systems.push({ id, name: project, url: '', notes: '', logo: '', client_id: own.find((p) => p.client_id)?.client_id ?? null });
					for (const p of own) p.system_id ??= id;
					return { id };
				}),
		}),
		remove: defineAction({
			accept: 'form',
			input: z.object({ id }),
			handler: async ({ id }, { locals }) => {
				const logo = await change(locals, (panel) => {
					const system = panel.systems.find((s) => s.id === id);
					panel.systems = panel.systems.filter((s) => s !== system);
					for (const p of panel.proformas) if (p.system_id === id) p.system_id = null;
					return system?.logo ?? '';
				});
				await deleteLogo(logo);
			},
		}),
	},

	settings: {
		save: defineAction({
			accept: 'form',
			input: z.object({ generator: url }),
			handler: (values, { locals }) =>
				change(locals, (panel) => {
					panel.settings = values;
				}),
		}),
	},
};
