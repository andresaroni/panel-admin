import type { APIRoute } from 'astro';
import { fileKey, sendFile } from '../../../lib/db';
import { DOC_TYPES } from '../../../lib/documents';

export const GET: APIRoute = ({ params, url, locals }) => {
	const doc = locals.panel.documents.find((d) => d.id === Number(params.id));
	if (!doc) return new Response('No existe', { status: 404 });
	// El navegador solo sabe mostrar PDF; los de Word se descargan.
	const mode = doc.ext === 'pdf' && !url.searchParams.has('descargar') ? 'inline' : 'attachment';
	return sendFile(fileKey(doc.sha256, doc.ext), {
		'Content-Type': DOC_TYPES[doc.ext].mime,
		'Content-Disposition': `${mode}; filename*=UTF-8''${encodeURIComponent(doc.name)}`,
		'Cache-Control': 'private, no-cache',
	});
};
