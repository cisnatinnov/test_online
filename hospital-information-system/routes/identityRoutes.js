const express = require('express');
const router = express.Router();
const authenticateToken = require('../middlewares/authenticate');
const allergyController = require('../controllers/allergyController');
const identityController = require('../controllers/identityController');

router.get('/', authenticateToken, identityController.getIdentities);
router.post('/', authenticateToken, identityController.createIdentity);
router.put('/:id', authenticateToken, identityController.updateIdentity);

router.get('/:identityId/allergies', authenticateToken, allergyController.list);
router.post('/:identityId/allergies', authenticateToken, allergyController.create);
router.put('/:identityId/allergies/:allergyId', authenticateToken, allergyController.update);
router.delete('/:identityId/allergies/:allergyId', authenticateToken, allergyController.remove);

module.exports = router;
