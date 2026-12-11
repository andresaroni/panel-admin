import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

const DATA_DIR = resolve(process.env.PANEL_DATA_DIR ?? 'data');
export const PDF_DIR = join(DATA_DIR, 'pdf');
export const LOGO_DIR = join(DATA_DIR, 'logos');
export const DOC_DIR = join(DATA_DIR, 'documentos');

function open() {
	mkdirSync(PDF_DIR, { recursive: true });
	mkdirSync(LOGO_DIR, { recursive: true });
	mkdirSync(DOC_DIR, { recursive: true });
	const db = new DatabaseSync(join(DATA_DIR, 'panel.db'));
	db.exec(`
		PRAGMA journal_mode = WAL;
		PRAGMA foreign_keys = ON;

		CREATE TABLE IF NOT EXISTS clients (
			id INTEGER PRIMARY KEY,
			name TEXT NOT NULL,
			contact TEXT NOT NULL DEFAULT '',
			email TEXT NOT NULL DEFAULT '',
			phone TEXT NOT NULL DEFAULT '',
			address TEXT NOT NULL DEFAULT '',
			notes TEXT NOT NULL DEFAULT ''
		);

		CREATE TABLE IF NOT EXISTS systems (
			id INTEGER PRIMARY KEY,
			name TEXT NOT NULL,
			url TEXT NOT NULL DEFAULT '',
			notes TEXT NOT NULL DEFAULT '',
			logo TEXT NOT NULL DEFAULT '',
			client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL
		);

		CREATE TABLE IF NOT EXISTS proformas (
			id INTEGER PRIMARY KEY,
			number TEXT NOT NULL,
			pdf_client TEXT NOT NULL,
			client_key TEXT NOT NULL,
			client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
			system_id INTEGER REFERENCES systems(id) ON DELETE SET NULL,
			project TEXT NOT NULL,
			date TEXT NOT NULL,
			valid_until TEXT NOT NULL,
			currency TEXT NOT NULL,
			total REAL NOT NULL,
			paid REAL NOT NULL,
			status TEXT NOT NULL,
			pdf_status TEXT NOT NULL,
			generated_at TEXT NOT NULL,
			UNIQUE (number, client_key)
		);
		CREATE INDEX IF NOT EXISTS proformas_date ON proformas (date);

		-- Cada PDF descargado de una misma proforma. El archivo se guarda como <sha256>.pdf.
		CREATE TABLE IF NOT EXISTS versions (
			id INTEGER PRIMARY KEY,
			proforma_id INTEGER NOT NULL REFERENCES proformas(id) ON DELETE CASCADE,
			sha256 TEXT NOT NULL UNIQUE,
			name TEXT NOT NULL,
			generated_at TEXT NOT NULL
		);

		-- Contratos, proformas antiguas y otros archivos. El archivo se guarda como <sha256>.<ext>.
		-- La fecha puede ser «2025», «2025-07» o «2025-07-12», según lo que se sepa.
		CREATE TABLE IF NOT EXISTS documents (
			id INTEGER PRIMARY KEY,
			client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
			kind TEXT NOT NULL,
			title TEXT NOT NULL,
			date TEXT NOT NULL,
			sha256 TEXT NOT NULL UNIQUE,
			ext TEXT NOT NULL,
			name TEXT NOT NULL
		);

		-- Archivos ya revisados en las carpetas, para no volver a traer lo que se eliminó.
		CREATE TABLE IF NOT EXISTS seen (path TEXT PRIMARY KEY, stamp TEXT NOT NULL);

		CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
	`);
	// Columnas añadidas después de la primera versión. NULL: aún no se han leído del PDF.
	const columns = db.prepare('PRAGMA table_info(proformas)').all() as { name: string }[];
	if (!columns.some((c) => c.name === 'notes')) db.exec('ALTER TABLE proformas ADD COLUMN notes TEXT');
	return db;
}

// En desarrollo los módulos se recargan; la conexión se conserva.
const store = globalThis as { panelDb?: DatabaseSync };
const db = (store.panelDb ??= open());

export const all = <T>(sql: string, ...params: SQLInputValue[]) => db.prepare(sql).all(...params) as unknown as T[];
export const get = <T>(sql: string, ...params: SQLInputValue[]) => db.prepare(sql).get(...params) as unknown as T | undefined;
/** Ejecuta y devuelve el id insertado. */
export const run = (sql: string, ...params: SQLInputValue[]) => Number(db.prepare(sql).run(...params).lastInsertRowid);

export function transaction<T>(work: () => T): T {
	db.exec('BEGIN');
	try {
		const result = work();
		db.exec('COMMIT');
		return result;
	} catch (cause) {
		db.exec('ROLLBACK');
		throw cause;
	}
}

const DEFAULTS = {
	/** Carpetas donde se buscan los PDF del generador, una por línea. */
	folders: [join(homedir(), 'Desktop'), join(homedir(), 'Downloads')].join('\n'),
	generator: 'http://localhost:4321',
};
export type Settings = typeof DEFAULTS;

export function settings(): Settings {
	const saved = all<{ key: string; value: string }>('SELECT key, value FROM settings');
	return { ...DEFAULTS, ...Object.fromEntries(saved.map((s) => [s.key, s.value])) };
}

export function saveSettings(values: Settings) {
	for (const [key, value] of Object.entries(values)) {
		run('INSERT INTO settings VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);
	}
}
