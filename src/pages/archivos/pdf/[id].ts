import type { APIRoute } from 'astro';
import { fileKey, sendFile } from '../../../lib/db';

export const GET: APIRoute = ({ params, url, locals }) => {
	const version = locals.panel.proformas.flatMap((p) => p.versions).find((v) => v.id === Number(params.id));
	if (!version) return new Response('No existe', { status: 404 });
	const mode = url.searchParams.has('descargar') ? 'attachment' : 'inline';
	return sendFile(fileKey(version.sha256, 'pdf'), {
		'Content-Type': 'application/pdf',
		'Content-Disposition': `${mode}; filename*=UTF-8''${encodeURIComponent(version.name)}`,
		'Cache-Control': 'private, no-cache',
	});
};
