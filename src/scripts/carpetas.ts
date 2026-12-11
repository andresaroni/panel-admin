import { importFiles, readFile, uploadFile } from './archivos';

/*
 * El servidor no puede ver las carpetas de tu computadora, pero el navegador sí, con tu permiso.
 * Aquí se recuerda qué carpetas conectaste y qué archivos ya se revisaron. Solo en Chrome y Edge.
 */
export const canReadFolders = 'showDirectoryPicker' in window;

export interface Folder {
	id: number;
	handle: FileSystemDirectoryHandle;
}

const wait = <T>(request: IDBRequest<T>) =>
	new Promise<T>((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});

let opening: Promise<IDBDatabase> | undefined;
function open() {
	if (!opening) {
		const request = indexedDB.open('panel', 1);
		request.onupgradeneeded = () => {
			request.result.createObjectStore('carpetas', { keyPath: 'id', autoIncrement: true });
			// Archivos ya revisados: ruta → fecha y tamaño.
			request.result.createObjectStore('vistos');
		};
		opening = wait(request);
	}
	return opening;
}
const store = async (name: 'carpetas' | 'vistos', mode: IDBTransactionMode = 'readonly') =>
	(await open()).transaction(name, mode).objectStore(name);

export const listFolders = async () => wait<Folder[]>((await store('carpetas')).getAll());
export const addFolder = async (handle: FileSystemDirectoryHandle) => wait((await store('carpetas', 'readwrite')).add({ handle }));
export const removeFolder = async (id: number) => wait((await store('carpetas', 'readwrite')).delete(id));

/** Los PDF de proformas de una carpeta y sus subcarpetas. */
async function* proformasIn(folder: FileSystemDirectoryHandle, path: string, depth = 0): AsyncGenerator<{ path: string; handle: FileSystemFileHandle }> {
	for await (const entry of folder.values()) {
		const inner = `${path}/${entry.name}`;
		if (entry.kind === 'directory') {
			if (depth < 6 && !/^(\.|node_modules$)/.test(entry.name)) yield* proformasIn(entry as FileSystemDirectoryHandle, inner, depth + 1);
		} else if (/^proforma.*\.pdf$/i.test(entry.name)) yield { path: inner, handle: entry as FileSystemFileHandle };
	}
}

export interface Synced {
	/** Qué cambió en el panel; vacío si nada. */
	changes: string;
	/** Carpetas que el navegador no dejó leer. */
	blocked: string[];
	folders: number;
}

async function search(ask: boolean): Promise<Synced> {
	const folders = canReadFolders ? await listFolders() : [];
	const blocked: string[] = [];
	const fresh: { path: string; stamp: string; file: File }[] = [];

	for (const { id, handle } of folders) {
		const permission = { mode: 'read' } as const;
		let state = await handle.queryPermission(permission);
		if (state === 'prompt' && ask) state = await handle.requestPermission(permission);
		if (state !== 'granted') {
			blocked.push(handle.name);
			continue;
		}
		try {
			for await (const found of proformasIn(handle, `${id}/${handle.name}`)) {
				const file = await found.handle.getFile();
				const stamp = `${file.lastModified}-${file.size}`;
				if ((await wait((await store('vistos')).get(found.path))) !== stamp) fresh.push({ path: found.path, stamp, file });
			}
		} catch {
			blocked.push(handle.name); // La movieron o la borraron.
		}
	}

	const messages: string[] = [];
	for (let i = 0; i < fresh.length; i += 40) {
		const group = fresh.slice(i, i + 40);
		const files = [];
		for (const { file } of group) {
			const read = await readFile(file);
			if (!read.meta) continue; // No es del generador.
			await uploadFile(file, read.sha);
			files.push(read);
		}
		if (files.length) messages.push(await importFiles(files));
		for (const { path, stamp } of group) await wait((await store('vistos', 'readwrite')).put(stamp, path));
	}
	return { changes: messages.filter(Boolean).join(' '), blocked, folders: folders.length };
}

let running: Promise<Synced> | null = null;
/** Busca PDF nuevos o editados. Con `ask` puede pedir permiso, así que debe venir de un clic. */
export const syncFolders = (ask = false) => (running ??= search(ask).finally(() => (running = null)));
