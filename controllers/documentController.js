const { GoogleGenerativeAI } = require('@google/generative-ai');
const { PDFParse } = require('pdf-parse');
const Documento = require('../models/Documento');
const Mensagem = require('../models/Mensagem');
const { tokensDaResposta, registrarGasto } = require('../services/telemetriaService');

const NOME_MODELO = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

// Modelo SEM ferramentas e com temperatura baixa: o analista não improvisa
const modeloAnalista = genAI.getGenerativeModel({
    model: NOME_MODELO,
    generationConfig: { temperature: 0.1 }
});

const MENSAGEM_NAO_ENCONTRADO = 'Desculpe, não encontrei essa informação no documento.';
const PERGUNTA_PADRAO = 'Faça um resumo dos pontos principais deste documento.';
const MAX_CARACTERES = 300000; // ~75 mil tokens: protege o banco e o limite do Gemini

/**
 * Extrai o texto puro de um PDF ou TXT que está na memória RAM (Buffer).
 * Nada é salvo em disco.
 */
async function extrairTextoDoArquivo(buffer, nomeArquivo) {
    const nome = String(nomeArquivo || '').toLowerCase();

    if (nome.endsWith('.txt')) {
        return { tipo: 'txt', texto: buffer.toString('utf-8').trim() };
    }

    if (nome.endsWith('.pdf')) {
        const parser = new PDFParse({ data: new Uint8Array(buffer) });
        try {
            const resultado = await parser.getText();
            return { tipo: 'pdf', texto: String(resultado.text || '').trim() };
        } finally {
            await parser.destroy();
        }
    }

    throw new Error('TIPO_INVALIDO');
}

/**
 * Template do RAG (Context Injection): o documento vai "escondido" junto com a pergunta.
 */
function montarPromptRAG(textoExtraidoDoPDF, perguntaDoUsuario) {
    return `
Você é um analista de dados corporativo extremamente preciso.
Abaixo está um documento de referência. Responda à pergunta do usuário
baseando-se APENAS no texto fornecido.
Se a resposta não estiver no texto, diga exatamente: "${MENSAGEM_NAO_ENCONTRADO}" NÃO INVENTE DADOS.
Não use conhecimentos gerais, mesmo que você saiba a resposta.
Responda em português do Brasil. Você pode usar Markdown (negrito e listas) para organizar a resposta.

DOCUMENTO:
"""
${textoExtraidoDoPDF}
"""

PERGUNTA DO USUÁRIO: ${perguntaDoUsuario}
`.trim();
}

function resumoDocumento(doc) {
    return {
        nomeArquivo: doc.nomeArquivo,
        tipo: doc.tipo,
        caracteres: doc.caracteres,
        truncado: doc.truncado,
        atualizadoEm: doc.atualizadoEm
    };
}

/**
 * POST /api/chat/documento (protegida)
 * multipart/form-data: documento (PDF/TXT, opcional) + pergunta (texto)
 * - Com arquivo: extrai o texto, salva no MongoDB e responde.
 * - Sem arquivo: usa o documento salvo (o usuário não precisa reenviar).
 */
async function perguntarAoDocumento(req, res) {
    try {
        const usuarioId = req.usuario.id;
        const pergunta = String(req.body.pergunta || '').trim() || PERGUNTA_PADRAO;
        let documento;

        if (req.file) {
            const { tipo, texto } = await extrairTextoDoArquivo(req.file.buffer, req.file.originalname);

            if (!texto) {
                return res.status(422).json({
                    erro: 'Não encontrei texto nesse arquivo. Se for um PDF escaneado (imagem), envie uma versão com texto selecionável.'
                });
            }

            const truncado = texto.length > MAX_CARACTERES;
            const textoFinal = truncado ? texto.slice(0, MAX_CARACTERES) : texto;

            // RAG Persistente: um documento ativo por usuário (substitui o anterior)
            documento = await Documento.findOneAndUpdate(
                { usuario: usuarioId },
                {
                    usuario: usuarioId,
                    nomeArquivo: req.file.originalname,
                    tipo,
                    texto: textoFinal,
                    caracteres: textoFinal.length,
                    truncado,
                    atualizadoEm: new Date()
                },
                { upsert: true, new: true, setDefaultsOnInsert: true }
            );
        } else {
            documento = await Documento.findOne({ usuario: usuarioId });
            if (!documento) {
                return res.status(400).json({ erro: 'Envie um documento PDF ou TXT primeiro.' });
            }
        }

        const promptRAG = montarPromptRAG(documento.texto, pergunta);
        const result = await modeloAnalista.generateContent(promptRAG);
        const resposta = result.response.text();

        // Telemetria (Sprint 8): o RAG envia o documento inteiro, então é o que mais gasta tokens
        const tokensGastos = tokensDaResposta(result);
        await Mensagem.create([
            { usuario: usuarioId, role: 'user', parts: [{ text: `[Documento: ${documento.nomeArquivo}] ${pergunta}` }], origem: 'documento' },
            { usuario: usuarioId, role: 'model', parts: [{ text: resposta }], tokensGastos, origem: 'documento', dataHora: new Date(Date.now() + 1) }
        ]);
        registrarGasto(tokensGastos, 'documento');

        return res.status(200).json({
            sucesso: true,
            resposta,
            pergunta,
            documento: resumoDocumento(documento)
        });

    } catch (erro) {
        if (erro.message === 'TIPO_INVALIDO') {
            return res.status(400).json({ erro: 'Formato não suportado. Envie um arquivo PDF ou TXT.' });
        }
        console.error('❌ Erro no RAG:', erro);
        return res.status(500).json({ erro: 'Não consegui ler o documento. Verifique se o PDF não está corrompido.' });
    }
}

/**
 * GET /api/chat/documento (protegida)
 * Informa qual documento está ativo (para o Front mostrar após o F5).
 */
async function buscarDocumentoAtivo(req, res) {
    try {
        const documento = await Documento.findOne({ usuario: req.usuario.id });
        return res.status(200).json({ documento: documento ? resumoDocumento(documento) : null });
    } catch (erro) {
        console.error('❌ Erro ao buscar documento:', erro);
        return res.status(500).json({ erro: 'Erro ao buscar o documento.' });
    }
}

/**
 * DELETE /api/chat/documento (protegida)
 * Remove o documento ativo do usuário.
 */
async function removerDocumento(req, res) {
    try {
        await Documento.deleteOne({ usuario: req.usuario.id });
        return res.status(200).json({ sucesso: true, mensagem: 'Documento removido.' });
    } catch (erro) {
        console.error('❌ Erro ao remover documento:', erro);
        return res.status(500).json({ erro: 'Erro ao remover o documento.' });
    }
}

module.exports = {
    perguntarAoDocumento,
    buscarDocumentoAtivo,
    removerDocumento,
    extrairTextoDoArquivo,
    montarPromptRAG,
    MENSAGEM_NAO_ENCONTRADO
};
