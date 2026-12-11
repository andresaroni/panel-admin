import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { APIRoute } from 'astro';
import { LOGO_DIR } from '../../../lib/db';
import { LOGO_TYPES } from '../../../lib/logo';

export const GET: APIRoute = ({ params }) => {
	const file = params.file ?? '';
	const type = Object.keys(LOGO_TYPES).find((t) => file.endsWith(`.${LOGO_TYPES[t]}`));
	if (!type || !/^[\w-]+\.\w+$/.test(file)) return new Response('No existe', { status: 404 });
	try {
		return new Response(new Uint8Array(readFileSync(join(LOGO_DIR, file))), {
			headers: {
				'Content-Type': type,
				'Cache-Control': 'private, max-age=31536000, immutable',
				'X-Content-Type-Options': 'nosniff',
				// Un SVG puede traer scripts: así no se ejecutan ni abriéndolo directo.
				'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
			},
		});
	} catch {
		return new Response('No existe', { status: 404 });
	}
};
