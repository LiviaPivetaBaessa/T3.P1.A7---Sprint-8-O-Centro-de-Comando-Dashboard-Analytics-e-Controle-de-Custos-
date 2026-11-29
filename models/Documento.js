const mongoose = require('mongoose');

/**
 * RAG Persistente: guarda o TEXTO extraído do documento (nunca o arquivo).
 * Cada usuário tem um documento ativo por vez; enviar outro substitui o anterior.
 */
const DocumentoSchema = new mongoose.Schema({
    usuario: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', required: true, unique: true },
    nomeArquivo: { type: String, required: true },
    tipo: { type: String, enum: ['pdf', 'txt'], required: true },
    texto: { type: String, required: true },
    caracteres: { type: Number, required: true },
    truncado: { type: Boolean, default: false },
    atualizadoEm: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Documento', DocumentoSchema);
