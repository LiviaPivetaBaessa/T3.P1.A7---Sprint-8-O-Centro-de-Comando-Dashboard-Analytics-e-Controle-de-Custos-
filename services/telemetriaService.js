/**
 * Telemetria de IA (Sprint 8): avisa o Centro de Comando, em tempo real,
 * sempre que o Gemini gasta tokens.
 * O server.js entrega o Socket.io aqui com definirIO(io).
 */
let io = null;

// Sala do Socket.io onde só entram administradores (ver sockets/salaSocket.js)
const SALA_ADMINS = 'admins';

function definirIO(instancia) {
    io = instancia;
}

/**
 * Lê os tokens gastos em UMA chamada ao Gemini.
 * O SDK devolve em result.response.usageMetadata.totalTokenCount.
 */
function tokensDaResposta(result) {
    const metadados = result && result.response && result.response.usageMetadata;
    return metadados ? metadados.totalTokenCount || 0 : 0;
}

/**
 * Desafio Hacker: o gráfico do Dashboard "sobe" sozinho.
 * Só os administradores conectados recebem o evento (custos são informação interna).
 */
function registrarGasto(quantidade, origem) {
    if (!io || !quantidade) return;
    io.to(SALA_ADMINS).emit('novoGastoDeToken', quantidade);
    io.to(SALA_ADMINS).emit('detalheGastoDeToken', { quantidade, origem, dataHora: new Date() });
}

module.exports = { definirIO, tokensDaResposta, registrarGasto, SALA_ADMINS };
