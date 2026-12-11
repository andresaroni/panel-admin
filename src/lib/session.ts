import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from 'cloudflare:workers';

export const COOKIE = 'sesion';
export const SESSION_SECONDS = 30 * 24 * 60 * 60;
/** El panel queda en internet: una contraseña corta se adivina. */
export const MIN_PASSWORD = 12;

const password = () => env.PANEL_CLAVE?.trim() ?? '';
export const hasPassword = () => password().length >= MIN_PASSWORD;
/** Al desarrollar en esta computadora no hace falta contraseña. */
export const isOpen = () => import.meta.env.DEV && !password();

// La firma depende de la contraseña: al cambiarla se cierran todas las sesiones.
const sign = (text: string) => createHmac('sha256', password()).update(text).digest('hex');
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const isPassword = (text: string) => hasPassword() && same(sign(`clave:${text.trim()}`), sign(`clave:${password()}`));

/** El valor de la cookie: cuándo vence y su firma. */
export function newSession() {
	const expires = String(Date.now() + SESSION_SECONDS * 1000);
	return `${expires}.${sign(`sesion:${expires}`)}`;
}

export function isSession(value = '') {
	const [expires, signature = ''] = value.split('.');
	return hasPassword() && Number(expires) > Date.now() && same(signature, sign(`sesion:${expires}`));
}
