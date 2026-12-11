import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { APIRoute } from 'astro';
import { DOC_DIR, get } from '../../../lib/db';
import { DOC_TYPES } from '../../../lib/documents';

export const GET: APIRoute = ({ params, url }) => {
	const doc = get<{ sha256: string; ext: string; name: string }>('SELECT sha256, ext, name FROM documents WHERE id = ?', Number(params.id));
	if (!doc) return new Response('No existe', { status: 404 });
	// El navegador solo sabe mostrar PDF; los de Word se descargan.
	const mode = doc.ext === 'pdf' && !url.searchParams.has('descargar') ? 'inline' : 'attachment';
	try {
		return new Response(new Uint8Array(readFileSync(join(DOC_DIR, `${doc.sha256}.${doc.ext}`))), {
			headers: {
				'Content-Type': DOC_TYPES[doc.ext].mime,
				'Content-Disposition': `${mode}; filename*=UTF-8''${encodeURIComponent(doc.name)}`,
				'Cache-Control': 'private, no-cache',
				'X-Content-Type-Options': 'nosniff',
			},
		});
	} catch {
		return new Response('El archivo ya no está en la carpeta data/documentos.', { status: 404 });
	}
};
