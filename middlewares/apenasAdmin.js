/**
 * RBAC (Role-Based Access Control): o "Crachá de Diretor".
 * Deve vir DEPOIS do autenticarToken, que coloca o req.usuario (com o role do Token JWT).
 * - role "admin"  -> next()
 * - qualquer outro -> 403 Forbidden
 */
function apenasAdmin(req, res, next) {
    const role = req.usuario && req.usuario.role;

    if (role === 'admin') {
        return next();
    } else {
        return res.status(403).json({ erro: 'Acesso negado. Área restrita a administradores.' });
    }
}

module.exports = { apenasAdmin };
