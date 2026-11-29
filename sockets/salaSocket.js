const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const MensagemSala = require('../models/MensagemSala');
const moderadorPadrao = require('../services/moderadorService');
const { registrarGasto, SALA_ADMINS } = require('../services/telemetriaService');

const TAMANHO_MAXIMO = 1000;         // caracteres por mensagem
const LIMITE_HISTORICO = 50;         // mensagens enviadas a quem entra na sala
const CONTEXTO_BOT = 15;             // mensagens que o bot lê como contexto
const INTERVALO_MINIMO_MS = 500;     // anti-flood por usuário
const ESPERA_BOT_MS = 5000;          // cada usuário só chama o bot a cada 5s

const bancoConectado = () => mongoose.connection.readyState === 1;

/**
 * Configura a Sala Pública em tempo real.
 * @param io       servidor do Socket.io
 * @param opcoes   { moderador } (permite trocar a IA nos testes)
 */
function configurarSala(io, opcoes = {}) {
    const moderador = opcoes.moderador || moderadorPadrao;
    const recentes = []; // memória curta da sala (contexto do bot)

    function guardarRecente(mensagem) {
        recentes.push({ autor: mensagem.autor, texto: mensagem.texto });
        if (recentes.length > CONTEXTO_BOT) recentes.shift();
    }

    async function salvar(mensagem) {
        if (!bancoConectado()) return mensagem;
        try {
            const doc = await MensagemSala.create(mensagem);
            return { ...mensagem, id: doc._id.toString() };
        } catch (erro) {
            console.error('❌ Erro ao salvar mensagem da sala:', erro.message);
            return mensagem;
        }
    }

    // Conta só quem está na sala (o Dashboard também usa socket, mas não é "usuário online")
    function emitirOnline() {
        const total = [...io.of('/').sockets.values()].filter((s) => !s.data.painel).length;
        io.emit('usuariosOnline', total);
    }

    // ===== Segurança: só entra quem tem Token JWT válido =====
    io.use((socket, next) => {
        const token = socket.handshake.auth && socket.handshake.auth.token;
        if (!token) return next(new Error('NAO_AUTORIZADO'));

        try {
            const dados = jwt.verify(token, process.env.JWT_SECRET);
            socket.data.usuario = { id: dados.id, nome: dados.nome, role: dados.role || 'user' };
            socket.data.painel = Boolean(socket.handshake.auth.painel);

            // O Dashboard só conecta se for admin (RBAC também no WebSocket)
            if (socket.data.painel && socket.data.usuario.role !== 'admin') {
                return next(new Error('APENAS_ADMIN'));
            }
            return next();
        } catch (erro) {
            return next(new Error('NAO_AUTORIZADO'));
        }
    });

    io.on('connection', async (socket) => {
        const { id: usuarioId, nome, role } = socket.data.usuario;

        // Administradores recebem os eventos de gasto de tokens (Dashboard em tempo real)
        if (role === 'admin') socket.join(SALA_ADMINS);

        // Conexão do Dashboard: não entra na conversa da sala
        if (socket.data.painel) {
            console.log(`📊 ${nome} abriu o Centro de Comando (${socket.id})`);
            return;
        }

        let ultimaMensagem = 0;
        let ultimaChamadaBot = 0;

        console.log(`🔌 ${nome} conectou na sala (${socket.id})`);
        socket.emit('identidade', { usuarioId, nome });
        emitirOnline();

        // Histórico da sala para quem acabou de entrar
        if (bancoConectado()) {
            try {
                const historico = await MensagemSala.find()
                    .sort({ dataHora: -1 })
                    .limit(LIMITE_HISTORICO)
                    .lean();
                historico.reverse();
                socket.emit('historicoSala', historico.map((m) => ({
                    id: m._id.toString(),
                    usuarioId: m.usuario ? m.usuario.toString() : null,
                    autor: m.autor,
                    texto: m.texto,
                    tipo: m.tipo,
                    dataHora: m.dataHora
                })));
            } catch (erro) {
                console.error('❌ Erro ao carregar histórico da sala:', erro.message);
            }
        }

        // ===== Evento principal: novaMensagem =====
        socket.on('novaMensagem', async (payload) => {
            const textoOriginal = String((payload && payload.texto) || '').trim().slice(0, TAMANHO_MAXIMO);
            if (!textoOriginal) return;

            const agora = Date.now();
            if (agora - ultimaMensagem < INTERVALO_MINIMO_MS) {
                return socket.emit('avisoSala', 'Calma! Espere um pouco antes de enviar outra mensagem.');
            }
            ultimaMensagem = agora;

            // Moderação: censura palavrões antes de espalhar
            const { texto, censurado } = moderador.censurar(textoOriginal);

            let mensagem = {
                usuario: usuarioId,
                usuarioId,
                autor: nome,
                texto,
                tipo: 'usuario',
                dataHora: new Date()
            };
            mensagem = await salvar(mensagem);
            guardarRecente(mensagem);

            // Broadcast: TODOS os conectados recebem (inclusive quem enviou)
            io.emit('mensagemRecebida', mensagem);
            socket.broadcast.emit('usuarioParouDeDigitar', { usuarioId, nome });

            if (censurado) {
                const aviso = await salvar({
                    usuario: null,
                    usuarioId: null,
                    autor: moderador.NOME_BOT,
                    texto: `⚠️ ${nome}, vamos manter o respeito na sala. Sua mensagem foi censurada.`,
                    tipo: 'bot',
                    dataHora: new Date()
                });
                guardarRecente(aviso);
                io.emit('mensagemRecebida', aviso);
            }

            // Gatilho da IA: só responde quando é chamada
            if (!moderador.chamouOBot(textoOriginal)) return;

            if (agora - ultimaChamadaBot < ESPERA_BOT_MS) {
                return socket.emit('avisoSala', 'O Moderador ainda está pensando. Espere alguns segundos para chamar de novo.');
            }
            ultimaChamadaBot = agora;

            io.emit('botDigitando', true);
            try {
                const { texto: resposta, tokensGastos } = await moderador.responderNaSala(recentes.slice(0, -1), nome, texto);
                const mensagemBot = await salvar({
                    usuario: null,
                    usuarioId: null,
                    autor: moderador.NOME_BOT,
                    texto: resposta || 'Não consegui pensar em uma resposta agora. 😅',
                    tipo: 'bot',
                    tokensGastos,
                    dataHora: new Date()
                });
                guardarRecente(mensagemBot);
                const { tokensGastos: _oculto, ...mensagemPublica } = mensagemBot; // custo não vai para a sala
                io.emit('mensagemRecebida', mensagemPublica);
                registrarGasto(tokensGastos, 'sala'); // Desafio Hacker: Dashboard sobe em tempo real
            } catch (erro) {
                console.error('❌ Erro do Moderador Gemini:', erro.message);
                socket.emit('avisoSala', 'O Moderador Gemini não conseguiu responder agora. Tente de novo.');
            } finally {
                io.emit('botDigitando', false);
            }
        });

        // ===== Desafio Hacker: "Fulano está digitando..." =====
        socket.on('digitando', () => {
            socket.broadcast.emit('usuarioDigitando', { usuarioId, nome });
        });

        socket.on('parouDeDigitar', () => {
            socket.broadcast.emit('usuarioParouDeDigitar', { usuarioId, nome });
        });

        socket.on('disconnect', () => {
            console.log(`🔌 ${nome} saiu da sala (${socket.id})`);
            socket.broadcast.emit('usuarioParouDeDigitar', { usuarioId, nome });
            emitirOnline();
        });
    });
}

module.exports = { configurarSala };
