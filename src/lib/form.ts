/**
 * Valores para volver a mostrar un formulario: lo que se acaba de enviar si hubo un error,
 * o lo guardado. Las acciones leen una copia de la petición, así que aquí aún se puede leer.
 */
export async function formValues(request: Request, failed: boolean, saved: object = {}) {
	const form = failed ? await request.formData() : null;
	return (name: string) => {
		const value = form ? form.get(name) : (saved as Record<string, unknown>)[name];
		return value == null ? '' : String(value);
	};
}
