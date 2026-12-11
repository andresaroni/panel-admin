import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { APIRoute } from 'astro';
import { PDF_DIR, get } from '../../../lib/db';

export const GET: APIRoute = ({ params, url }) => {
	const version = get<{ sha256: string; name: string }>('SELECT sha256, name FROM versions WHERE id = ?', Number(params.id));
	if (!version) return new Response('No existe', { status: 404 });
	const mode = url.searchParams.has('descargar') ? 'attachment' : 'inline';
	try {
		return new Response(new Uint8Array(readFileSync(join(PDF_DIR, `${version.sha256}.pdf`))), {
			headers: {
				'Content-Type': 'application/pdf',
				'Content-Disposition': `${mode}; filename*=UTF-8''${encodeURIComponent(version.name)}`,
				'Cache-Control': 'private, no-cache',
			},
		});
	} catch {
		return new Response('El archivo ya no está en la carpeta data/pdf.', { status: 404 });
	}
};
