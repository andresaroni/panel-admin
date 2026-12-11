import type { APIRoute } from 'astro';
import { logoKey, sendFile } from '../../../lib/db';
import { LOGO_TYPES } from '../../../lib/logo';

export const GET: APIRoute = ({ params }) => {
	const file = params.file ?? '';
	const type = Object.keys(LOGO_TYPES).find((t) => file.endsWith(`.${LOGO_TYPES[t]}`));
	if (!type || !/^[\w-]+\.\w+$/.test(file)) return new Response('No existe', { status: 404 });
	return sendFile(logoKey(file), {
		'Content-Type': type,
		'Cache-Control': 'private, max-age=31536000, immutable',
		// Un SVG puede traer scripts: así no se ejecutan ni abriéndolo directo.
		'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
	});
};
