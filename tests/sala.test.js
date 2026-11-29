// Testes automatizados da Sala Pública em tempo real (rode com: npm test)
// Não precisam de .env, MongoDB nem Gemini (o bot é simulado).
process.env.JWT_SECRET = process.env.JWT_SECRET || 'segredo-de-teste';
console.log = () => {}; // silencia os logs de conexão do servidor durante os testes

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { io: conectar } = require('socket.io-client');
const { configurarSala } = require('../sockets/salaSocket');
const moderadorReal = require('../services/moderadorService');

let servidor, io, url;
const chamadasBot = [];

// Moderador falso: mesma lógica de gatilho e censura, IA simulada
const moderadorFalso = {
    ...moderadorReal,
    responderNaSala: async (historico, autor, texto) => {
        chamadasBot.push(texto);
        return { texto: `Olá ${autor}, sou o bot!`, tokensGastos: 42 };
    }
};

const tokenDe = (id, nome) => jwt.sign({ id, nome }, process.env.JWT_SECRET);
const esperar = (socket, evento) => new Promise((resolve) => socket.once(evento, resolve));
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

// Espera um evento cujo valor satisfaça a condição (ignora valores antigos)
function esperarValor(socket, evento, condicao, limiteMs = 3000) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Tempo esgotado esperando ${evento}`)), limiteMs);
        const ouvinte = (valor) => {
            if (!condicao(valor)) return;
            clearTimeout(timer);
            socket.off(evento, ouvinte);
            resolve(valor);
        };
        socket.on(evento, ouvinte);
    });
}

function cliente(token) {
    return conectar(url, { auth: token ? { token } : {}, transports: ['websocket'], forceNew: true, reconnection: false });
}

before(async () => {
    servidor = http.createServer();
    io = new Server(servidor);
    configurarSala(io, { moderador: moderadorFalso });
    require('../services/telemetriaService').definirIO(io);
    await new Promise((r) => servidor.listen(0, r));
    url = `http://localhost:${servidor.address().port}`;
});

after(() => {
    io.close();
    servidor.close();
});

test('Segurança: conexão sem Token é recusada', async () => {
    const socket = cliente(null);
    const erro = await esperar(socket, 'connect_error');
    assert.strictEqual(erro.message, 'NAO_AUTORIZADO');
    socket.close();
});

test('Segurança: Token inválido é recusado', async () => {
    const socket = cliente('token-falso');
    const erro = await esperar(socket, 'connect_error');
    assert.strictEqual(erro.message, 'NAO_AUTORIZADO');
    socket.close();
});

test('Broadcast: mensagem da Aba A aparece na Aba B com o nome do autor', async () => {
    const a = cliente(tokenDe('507f1f77bcf86cd799439011', 'Livia'));
    const b = cliente(tokenDe('507f1f77bcf86cd799439012', 'Joao'));
    await Promise.all([esperar(a, 'connect'), esperar(b, 'connect')]);

    const recebida = esperar(b, 'mensagemRecebida');
    a.emit('novaMensagem', { texto: 'Oi, pessoal!' });
    const msg = await recebida;

    assert.strictEqual(msg.texto, 'Oi, pessoal!');
    assert.strictEqual(msg.autor, 'Livia');
    assert.strictEqual(msg.tipo, 'usuario');
    a.close(); b.close();
});

test('Gatilho: conversa normal NÃO chama a IA; @gemini chama e responde para todos', async () => {
    chamadasBot.length = 0;
    const a = cliente(tokenDe('507f1f77bcf86cd799439013', 'Ana'));
    const b = cliente(tokenDe('507f1f77bcf86cd799439014', 'Beto'));
    await Promise.all([esperar(a, 'connect'), esperar(b, 'connect')]);

    const normal = esperarValor(b, 'mensagemRecebida', (m) => m.texto === 'Bom dia!');
    a.emit('novaMensagem', { texto: 'Bom dia!' });
    await normal;
    await pausa(150);
    assert.strictEqual(chamadasBot.length, 0);

    await pausa(500); // respeita o anti-flood
    const doBot = esperarValor(b, 'mensagemRecebida', (m) => m.tipo === 'bot');
    a.emit('novaMensagem', { texto: '@gemini me ajuda?' });
    const resposta = await doBot;

    assert.strictEqual(chamadasBot.length, 1);
    assert.strictEqual(resposta.autor, '🤖 Moderador Gemini');
    a.close(); b.close();
});

test('Moderação: palavrão é censurado antes do broadcast', async () => {
    const a = cliente(tokenDe('507f1f77bcf86cd799439015', 'Caio'));
    await esperar(a, 'connect');

    const recebida = esperar(a, 'mensagemRecebida');
    a.emit('novaMensagem', { texto: 'que porra é essa' });
    const msg = await recebida;
    assert.strictEqual(msg.texto, 'que ***** é essa');
    a.close();
});

test('Desafio: contador de usuários online sobe e desce', async () => {
    const a = cliente(tokenDe('507f1f77bcf86cd799439016', 'Duda'));
    await esperar(a, 'connect');
    await pausa(200);
    const base = io.of('/').sockets.size;

    const subiu = esperarValor(a, 'usuariosOnline', (n) => n === base + 1);
    const b = cliente(tokenDe('507f1f77bcf86cd799439017', 'Edu'));
    await subiu;

    const desceu = esperarValor(a, 'usuariosOnline', (n) => n === base);
    b.close();
    await desceu;
    a.close();
});

test('Sprint 8: Dashboard (painel) só conecta se for admin e recebe novoGastoDeToken', async () => {
    const recusado = conectar(url, { auth: { token: tokenDe('507f1f77bcf86cd799439020', 'Comum'), painel: true }, transports: ['websocket'], forceNew: true, reconnection: false });
    const erro = await esperar(recusado, 'connect_error');
    assert.strictEqual(erro.message, 'APENAS_ADMIN');
    recusado.close();

    const tokenAdmin = jwt.sign({ id: '507f1f77bcf86cd799439021', nome: 'Diretora', role: 'admin' }, process.env.JWT_SECRET);
    const painel = conectar(url, { auth: { token: tokenAdmin, painel: true }, transports: ['websocket'], forceNew: true, reconnection: false });
    const usuario = cliente(tokenDe('507f1f77bcf86cd799439022', 'Hugo'));
    await Promise.all([esperar(painel, 'connect'), esperar(usuario, 'connect')]);

    const gasto = esperar(painel, 'novoGastoDeToken');
    usuario.emit('novaMensagem', { texto: '@gemini oi' });
    assert.strictEqual(await gasto, 42);
    painel.close(); usuario.close();
});

test('Desafio: aviso de "está digitando" chega para os outros', async () => {
    const a = cliente(tokenDe('507f1f77bcf86cd799439018', 'Fabi'));
    const b = cliente(tokenDe('507f1f77bcf86cd799439019', 'Gui'));
    await Promise.all([esperar(a, 'connect'), esperar(b, 'connect')]);

    const aviso = esperar(b, 'usuarioDigitando');
    a.emit('digitando');
    assert.strictEqual((await aviso).nome, 'Fabi');
    a.close(); b.close();
});
