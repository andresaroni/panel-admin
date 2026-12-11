declare namespace App {
	interface Locals {
		/** Todos los datos guardados, leídos de R2 al empezar cada visita. */
		panel: import('./lib/db').Panel;
		/** Aviso que se muestra una sola vez, después de guardar algo. */
		flash?: string;
	}
}

declare module 'cloudflare:workers' {
	export const env: {
		ARCHIVOS: import('@cloudflare/workers-types').R2Bucket;
		INTENTOS: import('@cloudflare/workers-types').RateLimit;
		/** Secreto de Cloudflare; falta hasta que se configura. */
		PANEL_CLAVE?: string;
	};
}

// Lectura de carpetas en Chrome y Edge; TypeScript aún no la incluye.
interface FileSystemHandle {
	queryPermission(options: { mode: 'read' }): Promise<PermissionState>;
	requestPermission(options: { mode: 'read' }): Promise<PermissionState>;
}
interface Window {
	showDirectoryPicker?(options: { id: string; mode: 'read' }): Promise<FileSystemDirectoryHandle>;
}
