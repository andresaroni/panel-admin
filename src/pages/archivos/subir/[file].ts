import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { fileKey } from '../../../lib/db';
import { DOC_TYPES } from '../../../lib/documents';

const MAX = 20 * 1024 * 1024;

/**
 * Guarda un archivo con su huella por nombre; R2 comprueba que haya llegado completo.
 * Si viene comprimido, «?gzip=» trae la huella de lo que se envía.
 */
export const PUT: APIRoute = async ({ params, request, url }) => {
	const [, sha, ext] = /^([0-9a-f]{64})\.([a-z]+)$/.exec(params.file ?? '') ?? [];
	if (!sha || !DOC_TYPES[ext]) return new Response('solo se admiten PDF y Word.', { status: 400 });
	const gzip = url.searchParams.get('gzip');
	if (Number(request.headers.get('content-length')) > MAX) return new Response('pesa más de 20 MB.', { status: 413 });
	const bytes = await request.arrayBuffer();
	if (bytes.byteLength > MAX) return new Response('pesa más de 20 MB.', { status: 413 });
	try {
		await env.ARCHIVOS.put(fileKey(sha, ext), bytes, gzip ? { sha256: gzip, httpMetadata: { contentEncoding: 'gzip' } } : { sha256: sha });
	} catch {
		return new Response('no se pudo guardar.', { status: 400 });
	}
	return new Response(null, { status: 204 });
};
