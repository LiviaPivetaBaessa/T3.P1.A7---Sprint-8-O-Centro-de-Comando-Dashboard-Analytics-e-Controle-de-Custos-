// 1. Carrega as variáveis do .env ANTES de qualquer outro require
require('dotenv').config();

const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const cors = require('cors');
const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');

// 2. Confere se o .env está completo (evita erros misteriosos depois)
const variaveisObrigatorias = [
    'GEMINI_API_KEY', 'MONGO_URI', 'JWT_SECRET',
    'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'
];
const faltando = variaveisObrigatorias.filter((nome) => !process.env[nome]);
if (faltando.length > 0) {
    console.error(`❌ Faltam variáveis no .env: ${faltando.join(', ')}`);
    console.error('👉 Copie o .env.example para .env e preencha os valores.');
    process.exit(1);
}
if (!process.env.WEATHER_API_KEY) {
    console.warn('⚠️ WEATHER_API_KEY não definida: a ferramenta de clima vai retornar erro.');
}

const healthRoutes = require('./routes/healthRoutes');
const authRoutes = require('./routes/authRoutes');
const documentRoutes = require('./routes/documentRoutes');
const chatRoutes = require('./routes/chatRoutes');
const pdfRoutes = require('./routes/pdfRoutes');
const rankingRoutes = require('./routes/rankingRoutes');
const analyticsRoutes = require('./routes/analyticsRoutes');
const { definirIO } = require('./services/telemetriaService');
const { configurarSala } = require('./sockets/salaSocket');

// 3. Conexão com o Banco de Dados
mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('📦 Conectado ao MongoDB Atlas!'))
    .catch((err) => console.error('❌ Erro no banco:', err.message));

// 4. Configurações do servidor
const app = express();
app.use(express.json());
app.use(cors());

// 5. Site (front-end) servido pelo próprio Express -> http://localhost:3000
// Procura a pasta frontend ao lado do server.js ou uma pasta acima
const pastaFrontend = [
    path.join(__dirname, 'frontend'),
    path.join(__dirname, '..', 'frontend')
].find((caminho) => fs.existsSync(caminho));
if (pastaFrontend) app.use(express.static(pastaFrontend));

// 6. Rotas da API
app.use('/api/health', healthRoutes); // pública: Health Check (Front + UptimeRobot)
app.use('/api/auth', authRoutes);     // públicas: cadastro e login
app.use('/api/chat/documento', documentRoutes); // protegida: RAG (PDF/TXT)
app.use('/api/chat', chatRoutes);     // protegidas pelo autenticarToken
app.use('/api/pdf', pdfRoutes);
app.use('/api/ranking', rankingRoutes);
app.use('/api/analytics', analyticsRoutes); // protegida: autenticarToken + apenasAdmin (RBAC)

// 7. WebSocket: o Socket.io "abraça" o servidor HTTP do Express
const servidor = http.createServer(app);
const io = new Server(servidor, {
    cors: { origin: '*', methods: ['GET', 'POST'] } // mesma liberação do cors() do Express
});
configurarSala(io); // Sala Pública + Moderador Gemini (com autenticação JWT)
definirIO(io);      // Telemetria: Dashboard recebe os gastos de tokens em tempo real

// 8. Inicialização
const PORTA = process.env.PORT || 3000;
servidor.listen(PORTA, () => {
    console.log(`🚀 Servidor rodando na porta ${PORTA}`);
    console.log(`🌐 Site:         http://localhost:${PORTA}`);
    console.log(`🩺 Health Check: http://localhost:${PORTA}/api/health`);
    console.log('⚡ WebSocket (Socket.io) pronto para conexões');
    console.log(`📊 Dashboard:    http://localhost:${PORTA}/dashboard.html`);
});