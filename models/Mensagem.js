const mongoose = require('mongoose');

// Definindo como a mensagem será salva no banco
const MensagemSchema = new mongoose.Schema({
    usuario: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', required: true, index: true }, // Dono da conversa
    role: { type: String, enum: ['user', 'model'], required: true }, // 'user' (usuário) ou 'model' (IA)
    parts: [{ text: String, _id: false }], // O conteúdo da mensagem (sem _id nos subdocumentos)
    imagemUrl: { type: String, default: null }, // URL segura do Cloudinary (só a imagem fica lá, não no banco)
    tokensGastos: { type: Number, default: 0 }, // Telemetria (Sprint 8): tokens que o Gemini gastou nesta resposta
    origem: { type: String, enum: ['chat', 'documento'], default: 'chat' }, // de onde veio a mensagem (jogo ou RAG)
    dataHora: { type: Date, default: Date.now } // Hora exata
});

// Criando a "Tabela" (Collection) baseada no Schema
const Mensagem = mongoose.model('Mensagem', MensagemSchema);

module.exports = Mensagem;