const { GoogleGenerativeAI } = require('@google/generative-ai');
const { tokensDaResposta } = require('./telemetriaService');

const NOME_BOT = '🤖 Moderador Gemini';
const NOME_MODELO = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

const INSTRUCOES_MODERADOR = `
Você é o "Moderador Gemini", um membro da Sala Pública de um chat em tempo real de estudantes do IFPR.
- Você só fala quando alguém te chama com @gemini ou @bot.
- Responda em português do Brasil, de forma curta (no máximo 4 frases), simpática e útil.
- Chame a pessoa pelo nome quando fizer sentido.
- Use o histórico recente da sala só como contexto; responda à última mensagem que te chamou.
- Mantenha o respeito na sala: não use palavrões e não incentive brigas.
`.trim();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');
const modelo = genAI.getGenerativeModel({
    model: NOME_MODELO,
    systemInstruction: INSTRUCOES_MODERADOR
});

// Gatilho da IA: @gemini ou @bot (maiúsculas ou minúsculas)
const REGEX_GATILHO = /@(gemini|bot)\b/i;

// Lista de palavrões que o moderador censura (sem acento, minúsculas)
const PALAVROES = [
    'porra', 'caralho', 'merda', 'puta', 'puto', 'fdp', 'arrombado',
    'cacete', 'bosta', 'vsf', 'pqp', 'desgraca', 'otario'
];

function normalizar(texto) {
    return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function chamouOBot(texto) {
    return REGEX_GATILHO.test(texto);
}

/**
 * Troca os palavrões por asteriscos.
 * Devolve { texto, censurado } (censurado = true se trocou alguma palavra).
 */
function censurar(texto) {
    let censurado = false;
    const resultado = texto.replace(/[\p{L}\p{N}]+/gu, (palavra) => {
        if (PALAVROES.includes(normalizar(palavra))) {
            censurado = true;
            return '*'.repeat(palavra.length);
        }
        return palavra;
    });
    return { texto: resultado, censurado };
}

/**
 * Pede a resposta do Moderador Gemini, usando as últimas mensagens da sala como contexto.
 * Devolve { texto, tokensGastos }.
 */
async function responderNaSala(historicoRecente, autor, texto) {
    const contexto = historicoRecente
        .map((m) => `${m.autor}: ${m.texto}`)
        .join('\n');

    const prompt = `HISTÓRICO RECENTE DA SALA:\n${contexto || '(vazio)'}\n\n` +
        `${autor} te chamou com a mensagem: "${texto}"\nResponda para a sala:`;

    const result = await modelo.generateContent(prompt);
    return { texto: result.response.text().trim(), tokensGastos: tokensDaResposta(result) };
}

module.exports = { NOME_BOT, chamouOBot, censurar, responderNaSala };
