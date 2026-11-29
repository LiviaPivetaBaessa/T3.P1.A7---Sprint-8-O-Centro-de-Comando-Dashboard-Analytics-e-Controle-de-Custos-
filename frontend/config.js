// =====================================================================
//  CONFIGURAÇÃO DO FRONT-END: a ÚNICA linha que muda a cada Sprint.
//  Cole aqui a URL do seu serviço no Render (sem barra no final).
//  O index.html e o dashboard.html leem daqui.
// =====================================================================
window.API_RENDER = 'https://t3-p1-a7-sprint-8-o-centro-de-comando.onrender.com';

// Escolhe a API automaticamente:
// - rodando no seu computador -> http://localhost:3000
// - aberto pelo próprio Render (o Express também serve o site) -> a mesma origem
// - aberto pela Vercel -> a URL acima
window.API_URL = (function () {
    const host = location.hostname;
    if (['localhost', '127.0.0.1', ''].includes(host)) return 'http://localhost:3000';
    if (host.endsWith('.onrender.com')) return location.origin;
    return window.API_RENDER.replace(/\/+$/, '');
})();
