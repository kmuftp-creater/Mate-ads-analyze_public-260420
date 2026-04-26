import { Router } from 'express';
import { createJob, getJob, updateJob } from '../jobs/jobManager.js';
import { startMediaBackupPipeline } from '../services/googleDrive.js';
import { logger } from '../utils/logger.js';

const router = Router();

router.post('/backup', async (req, res, next) => {
  try {
    const job = createJob();
    logger.info(`Media backup job created: ${job.jobId}`);

    startMediaBackupPipeline(job.jobId).catch((err) => {
      logger.error(`Media backup error: ${err.message}`);
      updateJob(job.jobId, { status: 'error', error: err.message });
    });

    res.status(201).json({ jobId: job.jobId });
  } catch (err) {
    next(err);
  }
});

router.get('/backup/:jobId', (req, res) => {
  const job = getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: { message: 'Job not found' } });
  }
  res.json(job);
});

export default router;
