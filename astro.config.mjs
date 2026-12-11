// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
	output: 'server',
	adapter: cloudflare({ imageService: 'passthrough' }),
	// La sesión va en una cookie firmada (src/lib/session.ts).
	session: false,
	// El generador de proformas ya usa el 4321.
	server: { port: 4400 },
	devToolbar: { enabled: false },
	redirects: { '/': '/proformas' },
	// Las acciones reciben logos; el límite normal es 1 MB.
	security: { actionBodySizeLimit: 6 * 1024 * 1024 },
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
	},
});
