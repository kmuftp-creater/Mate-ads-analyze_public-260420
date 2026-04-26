import { Router } from 'express';
import { requireAdmin } from '../middleware/auth.js';
import { encrypt, decrypt } from '../utils/crypto.js';
import {
  getApifyAccounts,
  createApifyAccount,
  updateApifyAccount,
  deleteApifyAccount,
} from '../services/database.js';

const router = Router();

// 所有 Apify 帳號路由都需要管理員驗證
router.use(requireAdmin);

router.get('/', async (req, res, next) => {
  try {
    const accounts = await getApifyAccounts();
    const masked = accounts.map((acc) => {
      const token = decrypt(acc.token);
      return {
        ...acc,
        token: token.substring(0, 12) + '...' + token.substring(token.length - 4),
      };
    });
    res.json({ accounts: masked });
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { label, token } = req.body;
    if (!label || !token) {
      return res.status(400).json({ error: { message: 'label and token are required' } });
    }
    const account = await createApifyAccount(label, encrypt(token));
    res.status(201).json(account);
  } catch (err) { next(err); }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const { label, is_active, monthly_limit } = req.body;
    const updates = {};
    if (label !== undefined) updates.label = label;
    if (is_active !== undefined) updates.is_active = is_active;
    if (monthly_limit !== undefined) updates.monthly_limit = monthly_limit;
    const account = await updateApifyAccount(req.params.id, updates);
    res.json(account);
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await deleteApifyAccount(req.params.id);
    res.json({ success: true });
  } catch (err) { next(err); }
});

export default router;
