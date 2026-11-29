const express = require("express");
const { obterAnaliseDeTokens } = require("../controllers/analyticsController");
const { autenticarToken } = require("../middlewares/authMiddleware");
const { apenasAdmin } = require("../middlewares/apenasAdmin");

const router = express.Router();

// Proteção em camada dupla: 1) tem Token JWT válido? 2) é admin?
// GET /api/analytics/tokens -> totais, tokens por dia, por origem, horários de pico e top usuários
router.get("/tokens", autenticarToken, apenasAdmin, obterAnaliseDeTokens);

module.exports = router;
