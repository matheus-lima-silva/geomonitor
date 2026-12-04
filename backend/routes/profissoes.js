const express = require('express');
const router = express.Router();
const { verifyToken, requireActiveUser, requireAdmin } = require('../utils/authMiddleware');
const profissaoRepository = require('../repositories/profissaoRepository');
const { createResourceHateoasResponse } = require('../utils/hateoas');

// Profissao nao tem GET/PUT por id: so listagem, criacao e remocao.
function createProfissaoResponse(req, item) {
    return createResourceHateoasResponse(req, item, `profissoes/${encodeURIComponent(item.id)}`, {
        allowSelf: false,
        allowUpdate: false,
        collectionPath: 'profissoes',
    });
}
const { asyncHandler } = require('../utils/asyncHandler');
const { validateBody } = require('../middleware/validate');
const { profissaoCreateSchema } = require('../schemas/profissaoSchemas');

const adminGuards = Array.isArray(requireAdmin) ? requireAdmin : [requireAdmin];

router.get('/', verifyToken, requireActiveUser, asyncHandler(async (req, res) => {
    const items = (await profissaoRepository.list())
        .map((item) => createProfissaoResponse(req, item));
    return res.status(200).json({ status: 'success', data: items });
}));

router.post('/', verifyToken, ...adminGuards, validateBody(profissaoCreateSchema), asyncHandler(async (req, res) => {
    const { id, nome } = req.body;
    const created = await profissaoRepository.create({ id, nome });
    return res.status(201).json({
        status: 'success',
        data: createProfissaoResponse(req, created),
    });
}));

router.delete('/:id', verifyToken, ...adminGuards, asyncHandler(async (req, res) => {
    await profissaoRepository.remove(req.params.id);
    return res.status(204).send();
}));

module.exports = router;
