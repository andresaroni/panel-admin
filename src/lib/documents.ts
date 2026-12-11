import type { Panel } from './db';
import { isoOf } from './format';

export const KINDS = ['proforma', 'contrato', 'otro'] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_LABEL: Record<Kind, string> = { proforma: 'Proforma', contrato: 'Contrato', otro: 'Documento' };

/** Formatos admitidos: extensión → tipo de archivo y cómo se llama en el panel. */
export const DOC_TYPES: Record<string, { mime: string; label: string }> = {
	pdf: { mime: 'application/pdf', label: 'PDF' },
	docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', label: 'Word' },
	doc: { mime: 'application/msword', label: 'Word' },
};
export const extOf = (name: string) => /\.([a-z]+)$/i.exec(name)?.[1].toLowerCase() ?? '';

/** Une año, mes y día en una fecha; el mes y el día pueden faltar. */
export function joinDate(year: string, month: string, day: string) {
	const [y, m, d] = [Number(year), Number(month), Number(day)];
	if (!/^\d{4}$/.test(year.trim()) || y < 1980 || y > 2100) throw new Error('escribe el año con cuatro cifras.');
	if (!m) {
		if (d) throw new Error('elige también el mes.');
		return String(y);
	}
	if (!d) return isoOf(y, m, 1).slice(0, 7);
	const real = new Date(y, m - 1, d);
	if (real.getMonth() !== m - 1 || real.getDate() !== d) throw new Error('ese día no existe en ese mes.');
	return isoOf(y, m, d);
}

export const knownDocument = (panel: Panel, sha256: string) => panel.documents.find((d) => d.sha256 === sha256);
