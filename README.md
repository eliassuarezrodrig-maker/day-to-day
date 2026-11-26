# AlDía · English Edition

Web personal con noticias de periódicos ingleses (BBC, The Guardian, Sky News, The Independent, Financial Times, The Economist, This is Money, City A.M.), actualizada cada 30 minutos.

## Cómo funciona

1. **GitHub Action** (`.github/workflows/update-news.yml`): cada 30 minutos lee los feeds RSS de `sources.json`, ordena las noticias por importancia y guarda `news.json` en la rama `data`.
2. **Netlify** publica la carpeta `public/` desde la rama `main`. La web lee `news.json` directamente de la rama `data`, así que se actualiza sola sin gastar despliegues de Netlify.
3. Las fotos pasan por el CDN de imágenes de Netlify, que las reduce al tamaño justo y las sirve en WebP/AVIF.

**Importancia**: una noticia puntúa más si el periódico la pone arriba en su feed, si la cuentan varios periódicos a la vez, si es reciente y si sale en portada. La más importante aparece arriba en *Principal*.

**Guardados**: se guardan en el navegador (no se sincronizan entre dispositivos).

## Puesta en marcha

1. Sube este código a un repositorio **público** de GitHub (rama `main`).
2. En GitHub → *Actions*, abre "Actualizar noticias" y pulsa **Run workflow** para crear la rama `data` por primera vez.
3. En Netlify → *Add new site → Import from Git*, elige el repositorio. No hace falta tocar nada: `netlify.toml` ya lo configura.

## Cambiar periódicos o temas

Edita `sources.json` y sube el cambio; la Action se ejecuta sola.

## Desarrollo

```bash
npm install
npm test          # pruebas del recolector
npm run fetch     # descarga noticias reales a public/data/news.json
npm start         # sirve la web en local
```
