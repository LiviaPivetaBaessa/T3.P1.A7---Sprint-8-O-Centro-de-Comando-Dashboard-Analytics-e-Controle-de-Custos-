// Testes automatizados do RAG (rode com: npm test)
// Não precisam de .env, MongoDB nem Gemini.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'segredo-de-teste';

const { test } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const PDFDocument = require('pdfkit');
const {
    extrairTextoDoArquivo,
    montarPromptRAG,
    MENSAGEM_NAO_ENCONTRADO
} = require('../controllers/documentController');
const documentRoutes = require('../routes/documentRoutes');

// Gera um PDF de teste direto na memória (sem salvar arquivo)
function gerarPdfEmMemoria(texto) {
    return new Promise((resolve) => {
        const doc = new PDFDocument();
        const pedacos = [];
        doc.on('data', (p) => pedacos.push(p));
        doc.on('end', () => resolve(Buffer.concat(pedacos)));
        doc.text(texto);
        doc.end();
    });
}

test('REQ-004: extrai o texto de um PDF que está no buffer', async () => {
    const buffer = await gerarPdfEmMemoria('Regulamento IFPR: a frequencia minima e de 75 por cento.');
    const { tipo, texto } = await extrairTextoDoArquivo(buffer, 'regras.pdf');
    assert.strictEqual(tipo, 'pdf');
    assert.match(texto, /frequencia minima e de 75 por cento/);
});

test('extrai o texto de um TXT', async () => {
    const buffer = Buffer.from('Horário de entrada: 7h30', 'utf-8');
    const { tipo, texto } = await extrairTextoDoArquivo(buffer, 'manual.txt');
    assert.strictEqual(tipo, 'txt');
    assert.strictEqual(texto, 'Horário de entrada: 7h30');
});

test('recusa formatos que não são PDF nem TXT', async () => {
    await assert.rejects(() => extrairTextoDoArquivo(Buffer.from('x'), 'foto.png'), /TIPO_INVALIDO/);
});

test('REQ-003: o prompt RAG injeta o documento, a pergunta e a regra anti-alucinação', () => {
    const prompt = montarPromptRAG('TEXTO DO PDF', 'Qual é a capital da França?');
    assert.ok(prompt.includes('TEXTO DO PDF'));
    assert.ok(prompt.includes('Qual é a capital da França?'));
    assert.ok(prompt.includes(MENSAGEM_NAO_ENCONTRADO));
    assert.ok(prompt.includes('APENAS'));
});

test('REQ-001: POST /api/chat/documento sem Token retorna 401', async () => {
    const app = express();
    app.use('/api/chat/documento', documentRoutes);
    const servidor = app.listen(0);
    const porta = servidor.address().port;

    try {
        const resposta = await fetch(`http://localhost:${porta}/api/chat/documento`, { method: 'POST' });
        assert.strictEqual(resposta.status, 401);
    } finally {
        servidor.close();
    }
});
