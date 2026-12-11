/** El doble de lo más grande que se ve un logo en el panel. */
const MAX_SIDE = 1024;

/**
 * El logo en WebP y sin píxeles de sobra. Los SVG ya son livianos y se ven bien a cualquier tamaño, y los GIF
 * pueden moverse: se dejan igual, como todo lo que no se pueda convertir o no pese menos.
 */
export async function toWebp(file: File) {
	if (!['image/png', 'image/jpeg', 'image/avif'].includes(file.type)) return file;
	try {
		const image = await createImageBitmap(file);
		const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(image.width * scale));
		canvas.height = Math.max(1, Math.round(image.height * scale));
		const context = canvas.getContext('2d')!;
		context.imageSmoothingQuality = 'high';
		context.drawImage(image, 0, 0, canvas.width, canvas.height);

		// Con calidad 1 no se pierde nada. Un JPG ya perdió detalle, y así pesaría más que el original.
		for (const quality of file.type === 'image/jpeg' ? [0.92] : [1, 0.92]) {
			const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', quality));
			// Los navegadores que no saben crear WebP devuelven un PNG.
			if (blob?.type === 'image/webp' && blob.size < file.size) return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: blob.type });
		}
	} catch {
		// Dañado o demasiado grande: que decida el servidor.
	}
	return file;
}
