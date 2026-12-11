import { defineMiddleware } from 'astro:middleware';
import { loadPanel } from './lib/db';
import { COOKIE, isOpen, isSession } from './lib/session';

export const onRequest = defineMiddleware(async ({ request, url, cookies, locals, redirect }, next) => {
	const isPage = request.method === 'GET' && !!request.headers.get('accept')?.includes('text/html');

	if (!isOpen() && !isSession(cookies.get(COOKIE)?.value)) {
		// Sin sesión solo se ve la entrada. Sin parámetros: un «?_action=…» ejecutaría una acción del panel.
		if (url.pathname === '/entrar' && !url.search) return next();
		return isPage ? redirect('/entrar') : new Response('Vuelve a entrar al panel.', { status: 401 });
	}

	locals.panel = await loadPanel();
	// Solo al entrar a una página: los PDF y los logos no muestran avisos.
	if (isPage && !url.pathname.startsWith('/archivos/')) {
		locals.flash = cookies.get('aviso')?.value;
		if (locals.flash) cookies.delete('aviso', { path: '/' });
	}
	return next();
});
