import { Router } from 'express';
import { requireAdmin } from '../middleware/auth.js';
import { encrypt, decrypt } from '../utils/crypto.js';
import { getApiKeys, createApiKey, updateApiKey, deleteApiKey } from '../services/database.js';

const router = Router();

router.use(requireAdmin);

router.get('/', async (req, res, next) => {
  try {
    const keys = await getApiKeys();
    const masked = keys.map((k) => {
      const realKey = decrypt(k.api_key);
      return {
        ...k,
        api_key: realKey.substring(0, 8) + '...' + realKey.substring(realKey.length - 4),
        api_secret: k.api_secret ? '***' : null,
      };
    });
    res.json({ apiKeys: masked });
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { provider, apiKey, apiSecret, label, extraConfig } = req.body;
    if (!provider || !apiKey) {
      return res.status(400).json({ error: { message: 'provider and apiKey are required' } });
    }
    const result = await createApiKey(
      provider,
      encrypt(apiKey),
      apiSecret ? encrypt(apiSecret) : null,
      label,
      extraConfig
    );
    res.status(201).json(result);
  } catch (err) { next(err); }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const { label, is_active } = req.body;
    const updates = {};
    if (label !== undefined) updates.label = label;
    if (is_active !== undefined) updates.is_active = is_active;
    const result = await updateApiKey(req.params.id, updates);
    res.json(result);
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await deleteApiKey(req.params.id);
    res.json({ success: true });
  } catch (err) { next(err); }
});

export default router;
