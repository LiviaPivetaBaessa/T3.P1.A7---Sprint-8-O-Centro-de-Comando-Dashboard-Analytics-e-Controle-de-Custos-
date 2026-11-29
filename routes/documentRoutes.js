const express = require('express');
const multer = require('multer');
const {
    perguntarAoDocumento,
    buscarDocumentoAtivo,
    removerDocumento
} = require('../controllers/documentController');
const { autenticarToken } = require('../middlewares/authMiddleware');

const router = express.Router();

const TAMANHO_MAXIMO_MB = 10;
const EXTENSOES_PERMITIDAS = ['.pdf', '.txt'];

// memoryStorage: o documento fica só na RAM (req.file.buffer).
// Nada é gravado na pasta do projeto no Render (sem lixo digital no servidor).
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: TAMANHO_MAXIMO_MB * 1024 * 1024, files: 1 },
    fileFilter: (req, arquivo, callback) => {
        const nome = arquivo.originalname.toLowerCase();
        const extensaoOk = EXTENSOES_PERMITIDAS.some((ext) => nome.endsWith(ext));
        if (!extensaoOk) return callback(new Error('TIPO_INVALIDO'));
        callback(null, true);
    }
});

/**
 * Recebe UM arquivo (opcional) no campo "documento".
 * Sem arquivo, a pergunta usa o documento já salvo no MongoDB (RAG Persistente).
 */
function receberDocumento(req, res, next) {
    upload.single('documento')(req, res, (erro) => {
        if (!erro) return next();

        if (erro.message === 'TIPO_INVALIDO') {
            return res.status(400).json({ erro: 'Formato não suportado. Envie um arquivo PDF ou TXT.' });
        }
        if (erro.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ erro: `Arquivo muito grande. O limite é ${TAMANHO_MAXIMO_MB} MB.` });
        }
        if (erro instanceof multer.MulterError) {
            return res.status(400).json({ erro: 'Envie apenas um arquivo no campo "documento".' });
        }
        return next(erro);
    });
}

// O "Segurança do Prédio" (JWT) vem ANTES de tudo: sem Token -> 401
router.post('/', autenticarToken, receberDocumento, perguntarAoDocumento); // POST   /api/chat/documento
router.get('/', autenticarToken, buscarDocumentoAtivo);                    // GET    /api/chat/documento
router.delete('/', autenticarToken, removerDocumento);                     // DELETE /api/chat/documento

module.exports = router;
