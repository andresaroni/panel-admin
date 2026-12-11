// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import node from '@astrojs/node';
import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
	output: 'server',
	adapter: node({ mode: 'standalone' }),
	// El generador de proformas ya usa el 4321.
	server: { port: 4400 },
	devToolbar: { enabled: false },
	redirects: { '/': '/proformas' },
	// Las acciones reciben PDF y logos; el límite normal es 1 MB.
	security: { actionBodySizeLimit: 60 * 1024 * 1024 },
	fonts: [
		{
			// La misma letra que usa el generador de proformas.
			provider: fontProviders.fontsource(),
			name: 'Schibsted Grotesk',
			cssVariable: '--font-schibsted',
			weights: ['400 800'],
			styles: ['normal'],
			subsets: ['latin'],
			fallbacks: ['system-ui', 'sans-serif'],
		},
	],
	vite: {
		plugins: [tailwindcss()],
		// Guardar un PDF o un cliente no debe recargar el servidor de desarrollo.
		server: { watch: { ignored: ['**/data/**'] } },
	},
});
