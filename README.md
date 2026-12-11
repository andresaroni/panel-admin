# Panel administrativo

Clientes, sistemas y proformas en un solo lugar. Las proformas son los PDF que descarga
`nuevo-diseno-proforma`: cada uno lleva sus datos dentro y el panel los lee de ahí.

## Uso

```sh
pnpm install
pnpm astro dev --background   # http://localhost:4400
pnpm astro dev stop
```

En esta computadora el panel usa una copia local de R2 (`.wrangler/`) y no pide contraseña.

Los PDF del generador llegan solos desde la carpeta que conectes en **Ajustes** (Chrome o Edge).
Los contratos, los Word y las proformas antiguas se suben desde **Proformas** indicando su fecha (basta el año).

## Cloudflare

Cada `git push` a `main` publica el panel (compilar: `pnpm run build`, implementar: `npx wrangler deploy`).
Hace falta una sola vez:

1. Un bucket de R2 llamado `panel-admin`.
2. En el Worker, un secreto `PANEL_CLAVE` con la contraseña del panel (12 caracteres o más). Sin él nadie puede entrar.

## Tus datos

Todo está en el bucket: `panel.json` (clientes, sistemas y proformas), `archivos/` (PDF y Word, comprimidos con gzip sin pérdida) y `logos/` (en WebP).
Antes del primer cambio de cada día se guarda una copia en `respaldos/`; para volver atrás, súbela como `panel.json`.

## Dónde está cada cosa

| Ruta | Contenido |
| --- | --- |
| `src/pages/` | Proformas, sistemas, clientes y ajustes |
| `src/actions/index.ts` | Todo lo que guarda o elimina |
| `src/lib/db.ts` | Lee y guarda los datos en R2 |
| `src/lib/session.ts` | Contraseña y sesión |
| `src/lib/pdf.ts` | Interpreta los datos que el generador guarda en el PDF |
| `src/lib/documents.ts` | Contratos y archivos subidos a mano |
| `src/lib/import.ts` | Registra los PDF y evita repetidos |
| `src/scripts/` | En el navegador: leer PDF, subirlos y revisar tu carpeta |
| `src/lib/data.ts` | Consultas |
| `src/styles/global.css` | Colores y estilos base (Tailwind) |
