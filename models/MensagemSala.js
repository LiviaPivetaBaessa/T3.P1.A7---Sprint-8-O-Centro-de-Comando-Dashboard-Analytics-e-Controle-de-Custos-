const mongoose = require('mongoose');

/**
 * Mensagens da Sala Pública (tempo real).
 * Ficam separadas das conversas privadas do jogo (Mensagem.js).
 */
const MensagemSalaSchema = new mongoose.Schema({
    usuario: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', default: null }, // null = robô
    autor: { type: String, required: true },
    texto: { type: String, required: true },
    tipo: { type: String, enum: ['usuario', 'bot'], required: true },
    tokensGastos: { type: Number, default: 0 }, // Telemetria (Sprint 8): tokens gastos pelo Moderador Gemini
    dataHora: { type: Date, default: Date.now, index: true }
});

module.exports = mongoose.model('MensagemSala', MensagemSalaSchema);
