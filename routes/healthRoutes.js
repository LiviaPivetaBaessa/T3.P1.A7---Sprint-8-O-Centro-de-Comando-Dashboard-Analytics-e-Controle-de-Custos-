const express = require('express');
const mongoose = require('mongoose');

const router = express.Router();

/**
 * Executa uma promise com tempo limite, para a rota
 * não ficar travada se o banco não responder.
 */
function comTimeout(promise, ms) {
    return Promise.race([
        promise,
        new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Tempo esgotado ao consultar o banco')), ms)
        )
    ]);
}

/**
 * GET /api/health — Health Check (rota PÚBLICA, sem autenticarToken)
 * Usada pelo indicador do Front-end e pelo UptimeRobot.
 */
router.get('/', async (req, res) => {
    const timestamp = new Date().toISOString();

    try {
        // readyState: 0 = desconectado, 1 = conectado, 2 = conectando, 3 = desconectando
        if (mongoose.connection.readyState !== 1) {
            throw new Error('Mongoose não está conectado ao MongoDB');
        }

        // Ping rápido no MongoDB para confirmar que o banco está respondendo
        await comTimeout(mongoose.connection.db.admin().ping(), 3000);

        return res.status(200).json({
            status: 'ok',
            bancoDeDados: 'conectado',
            timestamp
        });
    } catch (erro) {
        return res.status(503).json({
            status: 'erro',
            bancoDeDados: 'desconectado',
            detalhe: erro.message,
            timestamp
        });
    }
});

module.exports = router;
