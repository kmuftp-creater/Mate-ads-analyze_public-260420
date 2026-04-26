import { Router } from 'express';
import {
  getAllFanPages, getFanPage, createFanPage, updateFanPage, deleteFanPage,
  getFavoritePages, getPagesByGroup,
  getAllGroups, createGroup, updateGroup, deleteGroup,
  getAllFavoriteTags, createFavoriteTag, updateFavoriteTag, deleteFavoriteTag,
} from '../services/database.js';

const router = Router();

// ===== 粉專 =====

router.get('/', async (req, res, next) => {
  try {
    const { groupId, favorites } = req.query;
    let pages;
    if (favorites === 'true') pages = await getFavoritePages();
    else if (groupId) pages = await getPagesByGroup(groupId);
    else pages = await getAllFanPages();
    res.json({ fanPages: pages });
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try { res.json(await getFanPage(req.params.id)); }
  catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { pageUrl, pageName } = req.body;
    if (!pageUrl) return res.status(400).json({ error: { message: 'pageUrl is required' } });
    res.status(201).json(await createFanPage(pageUrl, pageName || pageUrl));
  } catch (err) { next(err); }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const { page_name, page_url, group_id, is_favorite, favorite_tags, numeric_page_id } = req.body;
    const updates = {};
    if (page_name !== undefined) updates.page_name = page_name;
    if (page_url !== undefined) updates.page_url = page_url;
    if (group_id !== undefined) updates.group_id = group_id;
    if (is_favorite !== undefined) updates.is_favorite = is_favorite;
    if (favorite_tags !== undefined) updates.favorite_tags = favorite_tags;
    if (numeric_page_id !== undefined) updates.numeric_page_id = numeric_page_id;
    res.json(await updateFanPage(req.params.id, updates));
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await deleteFanPage(req.params.id);
    res.json({ success: true });
  } catch (err) { next(err); }
});

// ===== 群組 =====

router.get('/groups/list', async (req, res, next) => {
  try { res.json({ groups: await getAllGroups() }); }
  catch (err) { next(err); }
});

router.post('/groups', async (req, res, next) => {
  try {
    const { name } = req.body;
    if (!name) return res.status(400).json({ error: { message: 'name is required' } });
    res.status(201).json(await createGroup(name));
  } catch (err) { next(err); }
});

router.patch('/groups/:id', async (req, res, next) => {
  try { res.json(await updateGroup(req.params.id, req.body)); }
  catch (err) { next(err); }
});

router.delete('/groups/:id', async (req, res, next) => {
  try {
    await deleteGroup(req.params.id);
    res.json({ success: true });
  } catch (err) { next(err); }
});

// ===== 最愛分類標籤 =====

router.get('/favorite-tags/list', async (req, res, next) => {
  try { res.json({ tags: await getAllFavoriteTags() }); }
  catch (err) { next(err); }
});

router.post('/favorite-tags', async (req, res, next) => {
  try {
    const { name, color } = req.body;
    if (!name) return res.status(400).json({ error: { message: 'name is required' } });
    res.status(201).json(await createFavoriteTag(name, color));
  } catch (err) { next(err); }
});

router.patch('/favorite-tags/:id', async (req, res, next) => {
  try { res.json(await updateFavoriteTag(req.params.id, req.body)); }
  catch (err) { next(err); }
});

router.delete('/favorite-tags/:id', async (req, res, next) => {
  try {
    await deleteFavoriteTag(req.params.id);
    res.json({ success: true });
  } catch (err) { next(err); }
});

export default router;
