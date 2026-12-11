import { actions } from 'astro:actions';

/** Marca con la que el generador guarda los datos de la proforma dentro del PDF. */
const PREFIX = 'v0-proforma-v1:';

/** Los datos que el generador guardó en el PDF; vacío si no los trae. Se leen aquí para no gastar el tiempo del servidor. */
async function metaOf(bytes: Uint8Array) {
	try {
		const { PDFDocument } = await import('pdf-lib');
		const doc = await PDFDocument.load(bytes, { updateMetadata: false });
		const keywords = doc.getKeywords() ?? '';
		if (!keywords.startsWith(PREFIX)) return '';
		const encoded = atob(keywords.slice(PREFIX.length));
		const raw = JSON.parse(new TextDecoder().decode(Uint8Array.from(encoded, (c) => c.charCodeAt(0))));
		// La imagen puede pesar mucho y el panel no la usa.
		delete raw.logo;
		return JSON.stringify({ raw, created: doc.getCreationDate() ?? new Date() });
	} catch {
		return ''; // Protegido o dañado: se guarda como cualquier documento.
	}
}

async function hashOf(bytes: BufferSource) {
	const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
	return [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** La huella del archivo y los datos que trae. */
export async function readFile(file: File) {
	const bytes = new Uint8Array(await file.arrayBuffer());
	return {
		sha: await hashOf(bytes),
		name: file.name,
		meta: /\.pdf$/i.test(file.name) ? await metaOf(bytes) : '',
	};
}

/** Copia el archivo a R2, comprimido si así pesa menos. Es sin pérdida: al abrirlo vuelve a ser idéntico. */
export async function uploadFile(file: File, sha: string) {
	const ext = file.name.split('.').pop()!.toLowerCase();
	const zipped = await new Response(file.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
	const smaller = zipped.byteLength < file.size;
	const response = await fetch(`/archivos/subir/${sha}.${ext}${smaller ? `?gzip=${await hashOf(zipped)}` : ''}`, {
		method: 'PUT',
		body: smaller ? zipped : file,
		headers: { 'Content-Type': 'application/octet-stream' },
	});
	if (!response.ok) throw new Error(`${file.name}: ${await response.text()}`);
}

/** Anota en los datos del panel los archivos de la carpeta ya subidos. Devuelve qué cambió. */
export async function importFiles(files: Awaited<ReturnType<typeof readFile>>[]) {
	const { changes } = await actions.proformas.sync.orThrow(files);
	return changes;
}

/** Deja un aviso para la próxima página que se abra. */
export function leaveNotice(text: string) {
	document.cookie = `aviso=${encodeURIComponent(text)}; path=/; max-age=30; samesite=lax`;
}
