import { defineMiddleware } from 'astro:middleware';
import { syncFolders, syncMessage } from './lib/import';

export const onRequest = defineMiddleware(async ({ request, url, cookies, locals }, next) => {
	const isPage = request.method === 'GET' && request.headers.get('accept')?.includes('text/html');
	// Solo al entrar a una página: los PDF y los logos no necesitan nada de esto.
	if (isPage && !url.pathname.startsWith('/archivos/')) {
		locals.flash = cookies.get('aviso')?.value;
		if (locals.flash) cookies.delete('aviso', { path: '/' });

		const changes = syncMessage(await syncFolders());
		if (changes) locals.flash ??= changes;
	}
	return next();
});
