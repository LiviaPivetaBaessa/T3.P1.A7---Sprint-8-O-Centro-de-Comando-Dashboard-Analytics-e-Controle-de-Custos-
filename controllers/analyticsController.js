const Mensagem = require('../models/Mensagem');
const MensagemSala = require('../models/MensagemSala');
const Usuario = require('../models/Usuario');

const FUSO = 'America/Sao_Paulo';
const DIAS_PADRAO = 7;
const DIAS_MAXIMO = 30;
const TOP_USUARIOS = 5;

/**
 * Traz as mensagens da Sala Pública para dentro do mesmo pipeline ($unionWith),
 * marcando a origem como "sala". Tudo continua sendo calculado DENTRO do MongoDB.
 */
function unirComSala(filtro = {}) {
    return {
        $unionWith: {
            coll: MensagemSala.collection.name,
            pipeline: [
                { $match: filtro },
                { $project: { dataHora: 1, tokensGastos: 1, origem: { $literal: 'sala' } } }
            ]
        }
    };
}

/**
 * GET /api/analytics/tokens (protegida: autenticarToken + apenasAdmin)
 * Query opcional: ?dias=7 (1 a 30)
 *
 * Toda soma é feita pelo MongoDB Aggregation Pipeline ($match, $group, $sum),
 * sem baixar as mensagens para o Node.js.
 */
async function obterAnaliseDeTokens(req, res) {
    try {
        const dias = Math.min(Math.max(parseInt(req.query.dias, 10) || DIAS_PADRAO, 1), DIAS_MAXIMO);
        const inicio = new Date();
        inicio.setHours(0, 0, 0, 0);
        inicio.setDate(inicio.getDate() - (dias - 1));

        const [
            resumoChat,
            resumoSala,
            totalUsuarios,
            totalAdmins,
            porDia,
            porOrigem,
            porHora,
            topUsuarios
        ] = await Promise.all([
            // 1. Totais do chat privado (jogo, imagens e documentos)
            Mensagem.aggregate([
                {
                    $group: {
                        _id: null,
                        totalTokens: { $sum: '$tokensGastos' },
                        totalMensagens: { $sum: 1 },
                        respostasIA: { $sum: { $cond: [{ $eq: ['$role', 'model'] }, 1, 0] } }
                    }
                }
            ]),

            // 2. Totais da Sala Pública (Moderador Gemini)
            MensagemSala.aggregate([
                {
                    $group: {
                        _id: null,
                        totalTokens: { $sum: '$tokensGastos' },
                        totalMensagens: { $sum: 1 },
                        respostasIA: { $sum: { $cond: [{ $eq: ['$tipo', 'bot'] }, 1, 0] } }
                    }
                }
            ]),

            // 3. Usuários cadastrados
            Usuario.countDocuments(),
            Usuario.countDocuments({ role: 'admin' }),

            // 4. Tokens e mensagens por dia (últimos N dias)
            Mensagem.aggregate([
                { $match: { dataHora: { $gte: inicio } } },
                { $project: { dataHora: 1, tokensGastos: 1, origem: 1 } },
                unirComSala({ dataHora: { $gte: inicio } }),
                {
                    $group: {
                        _id: { $dateToString: { format: '%Y-%m-%d', date: '$dataHora', timezone: FUSO } },
                        tokens: { $sum: '$tokensGastos' },
                        mensagens: { $sum: 1 }
                    }
                },
                { $sort: { _id: 1 } }
            ]),

            // 5. Tokens por origem (chat, documento, sala)
            Mensagem.aggregate([
                { $project: { tokensGastos: 1, origem: { $ifNull: ['$origem', 'chat'] } } },
                unirComSala(),
                { $group: { _id: '$origem', tokens: { $sum: '$tokensGastos' }, mensagens: { $sum: 1 } } },
                { $sort: { tokens: -1 } }
            ]),

            // 6. Horários de pico (mensagens por hora do dia, no período)
            Mensagem.aggregate([
                { $match: { dataHora: { $gte: inicio } } },
                { $project: { dataHora: 1, tokensGastos: 1 } },
                unirComSala({ dataHora: { $gte: inicio } }),
                {
                    $group: {
                        _id: { $hour: { date: '$dataHora', timezone: FUSO } },
                        mensagens: { $sum: 1 },
                        tokens: { $sum: '$tokensGastos' }
                    }
                },
                { $sort: { _id: 1 } }
            ]),

            // 7. Quem mais gasta tokens (chat privado + documentos)
            Mensagem.aggregate([
                { $match: { tokensGastos: { $gt: 0 } } },
                { $group: { _id: '$usuario', tokens: { $sum: '$tokensGastos' }, respostas: { $sum: 1 } } },
                { $sort: { tokens: -1 } },
                { $limit: TOP_USUARIOS },
                { $lookup: { from: Usuario.collection.name, localField: '_id', foreignField: '_id', as: 'dados' } },
                { $project: { _id: 0, nome: { $ifNull: [{ $arrayElemAt: ['$dados.nome', 0] }, 'Usuário removido'] }, tokens: 1, respostas: 1 } }
            ])
        ]);

        const chat = resumoChat[0] || { totalTokens: 0, totalMensagens: 0, respostasIA: 0 };
        const sala = resumoSala[0] || { totalTokens: 0, totalMensagens: 0, respostasIA: 0 };

        // Preenche os dias sem movimento com zero (só para o gráfico não "pular" dias)
        const mapaDias = new Map(porDia.map((d) => [d._id, d]));
        const formatoDia = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' });
        const serieDiaria = [];
        for (let i = dias - 1; i >= 0; i--) {
            const data = new Date();
            data.setDate(data.getDate() - i);
            const chave = formatoDia.format(data);
            const dia = mapaDias.get(chave);
            serieDiaria.push({ data: chave, tokens: dia ? dia.tokens : 0, mensagens: dia ? dia.mensagens : 0 });
        }

        const mapaHoras = new Map(porHora.map((h) => [h._id, h]));
        const serieHoras = Array.from({ length: 24 }, (_, hora) => ({
            hora,
            mensagens: mapaHoras.has(hora) ? mapaHoras.get(hora).mensagens : 0,
            tokens: mapaHoras.has(hora) ? mapaHoras.get(hora).tokens : 0
        }));

        const respostasIA = chat.respostasIA + sala.respostasIA;
        const totalTokens = chat.totalTokens + sala.totalTokens;

        return res.status(200).json({
            periodoDias: dias,
            totais: {
                totalTokens,
                totalMensagens: chat.totalMensagens + sala.totalMensagens,
                respostasIA,
                mediaTokensPorResposta: respostasIA ? Math.round(totalTokens / respostasIA) : 0,
                totalUsuarios,
                totalAdmins
            },
            porDia: serieDiaria,
            porOrigem: porOrigem.map((o) => ({ origem: o._id, tokens: o.tokens, mensagens: o.mensagens })),
            porHora: serieHoras,
            topUsuarios,
            geradoEm: new Date()
        });
    } catch (erro) {
        console.error('❌ Erro no Analytics:', erro);
        return res.status(500).json({ erro: 'Erro ao gerar as estatísticas.' });
    }
}

module.exports = { obterAnaliseDeTokens };
