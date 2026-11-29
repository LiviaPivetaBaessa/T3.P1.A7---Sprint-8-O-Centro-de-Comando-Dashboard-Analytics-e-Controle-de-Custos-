// Testes automatizados da Sprint 8 (RBAC, telemetria e analytics) — rode com: npm test
// Não precisam de .env, MongoDB nem Gemini.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'segredo-de-teste';
console.log = () => {};

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const express = require('express');
const jwt = require('jsonwebtoken');
const { apenasAdmin } = require('../middlewares/apenasAdmin');
const { tokensDaResposta } = require('../services/telemetriaService');
const analyticsRoutes = require('../routes/analyticsRoutes');
const Usuario = require('../models/Usuario');
const Mensagem = require('../models/Mensagem');

const ler = (arquivo) => fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf-8');

function respostaFalsa() {
    return {
        statusCode: 200,
        status(codigo) { this.statusCode = codigo; return this; },
        json(corpo) { this.corpo = corpo; return this; }
    };
}

test('REQ-001: Usuario tem role String com padrão "user"', () => {
    const campo = Usuario.schema.path('role');
    assert.ok(campo);
    assert.strictEqual(campo.instance, 'String');
    assert.strictEqual(campo.defaultValue, 'user');
});

test('REQ-003: Mensagem tem tokensGastos Number com padrão 0', () => {
    const campo = Mensagem.schema.path('tokensGastos');
    assert.ok(campo);
    assert.strictEqual(campo.instance, 'Number');
    assert.strictEqual(campo.defaultValue, 0);
});

test('REQ-002: apenasAdmin deixa passar admin (next)', () => {
    let passou = false;
    apenasAdmin({ usuario: { role: 'admin' } }, respostaFalsa(), () => { passou = true; });
    assert.strictEqual(passou, true);
});

test('REQ-002: apenasAdmin bloqueia usuário comum com 403', () => {
    let passou = false;
    const res = respostaFalsa();
    apenasAdmin({ usuario: { role: 'user' } }, res, () => { passou = true; });
    assert.strictEqual(passou, false);
    assert.strictEqual(res.statusCode, 403);
});

test('REQ-004: lê usageMetadata.totalTokenCount da resposta do Gemini', () => {
    assert.strictEqual(tokensDaResposta({ response: { usageMetadata: { totalTokenCount: 321 } } }), 321);
    assert.strictEqual(tokensDaResposta({ response: {} }), 0);
    assert.match(ler('controllers/chatController.js'), /result\.response\.usageMetadata\.totalTokenCount/);
});

test('REQ-005: analytics soma no banco com aggregate + $group + $sum (sem find + loop)', () => {
    const codigo = ler('controllers/analyticsController.js');
    assert.match(codigo, /Mensagem\.aggregate\(/);
    assert.match(codigo, /\$group/);
    assert.match(codigo, /\$sum/);
    assert.doesNotMatch(codigo, /\.find\(/);
});

test('REQ-006: rota tem autenticarToken e apenasAdmin em sequência', () => {
    assert.match(ler('routes/analyticsRoutes.js'), /router\.get\("\/tokens", autenticarToken, apenasAdmin,/);
});

test('REQ-006: GET /api/analytics/tokens sem Token -> 401 e com Token de usuário -> 403', async () => {
    const app = express();
    app.use('/api/analytics', analyticsRoutes);
    const servidor = app.listen(0);
    const url = `http://localhost:${servidor.address().port}/api/analytics/tokens`;
    try {
        const semToken = await fetch(url);
        assert.strictEqual(semToken.status, 401);

        const tokenUsuario = jwt.sign({ id: '507f1f77bcf86cd799439011', nome: 'Ana', role: 'user' }, process.env.JWT_SECRET);
        const comum = await fetch(url, { headers: { Authorization: `Bearer ${tokenUsuario}` } });
        assert.strictEqual(comum.status, 403);
    } finally {
        servidor.close();
    }
});

test('REQ-007: dashboard.html tem o Chart.js via CDN e o canvas#graficoTokens', () => {
    const html = ler('frontend/dashboard.html');
    assert.ok(html.includes('<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>'));
    assert.match(html, /<canvas id="graficoTokens"><\/canvas>/);
});
