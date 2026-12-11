export const STATUSES = ['pendiente', 'aprobada', 'pagada', 'rechazada'] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<Status, string> = {
	pendiente: 'Pendiente',
	aprobada: 'Aprobada',
	pagada: 'Pagada',
	rechazada: 'Rechazada',
};

// Lo cobrado va en verde y lo aprobado en naranja; lo demás se distingue por el borde.
export const STATUS_CLASS: Record<Status, string> = {
	pendiente: 'border border-ink bg-ground text-ink',
	aprobada: 'border border-approved bg-approved text-approved-ink',
	pagada: 'border border-paid bg-paid text-paid-ink',
	rechazada: 'border border-dashed border-edge bg-ground text-muted',
};
