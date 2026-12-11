# Panel administrativo

Clientes, sistemas y proformas en un solo lugar. Las proformas son los PDF que descarga
`nuevo-diseno-proforma`: cada uno lleva sus datos dentro y el panel los lee de ahí.

## Uso

```sh
pnpm install
pnpm astro dev --background   # http://localhost:4400
pnpm astro dev stop
```

Al abrir una página se buscan PDF nuevos (`Proforma*.pdf`) en las carpetas de **Ajustes**,
al principio Escritorio y Descargas, y en sus subcarpetas. Si editas un PDF, se actualiza. Los contratos, los Word y las proformas antiguas se suben
desde **Proformas** indicando su fecha (basta el año).

El panel no pide contraseña: está pensado para usarse solo en esta computadora.

## Tus datos

Todo queda en `data/`, que no se sube a git: `panel.db` (SQLite), `pdf/`, `documentos/` y `logos/`.
Para respaldar el panel, detenlo y copia esa carpeta. Se puede cambiar de lugar con `PANEL_DATA_DIR`.

## Dónde está cada cosa

| Ruta | Contenido |
| --- | --- |
| `src/pages/` | Proformas, sistemas, clientes y ajustes |
| `src/actions/index.ts` | Todo lo que guarda o elimina |
| `src/lib/pdf.ts` | Lee los datos que el generador guarda en el PDF |
| `src/lib/documents.ts` | Contratos y archivos subidos a mano |
| `src/lib/import.ts` | Trae los PDF y evita repetidos |
| `src/lib/data.ts` | Consultas |
| `src/styles/global.css` | Colores y estilos base (Tailwind) |
