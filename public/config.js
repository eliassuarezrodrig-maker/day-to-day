// Dónde lee la web las noticias.
// La GitHub Action publica news.json en la rama "data" del repositorio, así que la web
// se actualiza sola sin que Netlify tenga que volver a publicar nada.
// Cambia USUARIO/REPOSITORIO si renombras el repositorio.
window.NEWS_CONFIG = {
  dataUrl: "https://raw.githubusercontent.com/USUARIO/REPOSITORIO/data/news.json",
  fallbackUrl: "data/news.json",
  refreshMinutes: 5,
};
