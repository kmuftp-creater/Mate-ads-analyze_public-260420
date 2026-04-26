import { logger } from './logger.js';

/**
 * Meta Graph API error code 分類
 * https://developers.facebook.com/docs/graph-api/guides/error-handling/
 */
export const META_ERROR_TYPES = {
  RATE_LIMIT: 'rate_limit',      // 4, 17, 32, 613, 80004
  AUTH: 'auth',                  // 102, 190, 200, 458, 459, 460, 463, 464, 467
  PERMISSION: 'permission',      // 10, 200, 294
  PARAM: 'param',                // 100
  TRANSIENT: 'transient',        // 1, 2
  UNKNOWN: 'unknown',
};

export function classifyMetaError(code) {
  if ([4, 17, 32, 613, 80004].includes(code)) return META_ERROR_TYPES.RATE_LIMIT;
  if ([102, 190, 458, 459, 460, 463, 464, 467].includes(code)) return META_ERROR_TYPES.AUTH;
  if ([10, 200, 294].includes(code)) return META_ERROR_TYPES.PERMISSION;
  if (code === 100) return META_ERROR_TYPES.PARAM;
  if ([1, 2].includes(code)) return META_ERROR_TYPES.TRANSIENT;
  return META_ERROR_TYPES.UNKNOWN;
}

/**
 * 結構化的 fetch 結果
 * @returns {Promise<{ok: boolean, data?: any, errorType?: string, errorCode?: number, errorMessage?: string, httpStatus?: number}>}
 */
export async function safeFetch(url, options = {}, { retries = 3, baseDelay = 15000 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    let response;
    try {
      response = await fetch(url, options);
    } catch (err) {
      // 網路層錯誤，視為 transient，直接重試
      if (attempt < retries) {
        const wait = Math.min(60000, (attempt + 1) * 5000);
        logger.warn(`Network error: ${err.message}, retry ${attempt + 1}/${retries} in ${wait}ms`);
        await new Promise(r => setTimeout(r, wait));
        continue;
      }
      return {
        ok: false,
        errorType: META_ERROR_TYPES.TRANSIENT,
        errorMessage: `Network error: ${err.message}`,
      };
    }

    if (response.ok) {
      const data = await response.json();
      return { ok: true, data, httpStatus: response.status };
    }

    const body = await response.text();
    let errorData;
    try { errorData = JSON.parse(body); } catch { errorData = { error: { message: body } }; }

    const errorCode = errorData.error?.code;
    const errorMsg = errorData.error?.message || `HTTP ${response.status}`;
    const errorType = classifyMetaError(errorCode);

    // Rate limit：等待後重試
    if (errorType === META_ERROR_TYPES.RATE_LIMIT && attempt < retries) {
      const waitTime = Math.min(60000, (attempt + 1) * baseDelay);
      logger.warn(`Meta API rate limit (code ${errorCode}), waiting ${waitTime / 1000}s before retry ${attempt + 1}/${retries}`);
      await new Promise(r => setTimeout(r, waitTime));
      continue;
    }

    // Transient：短暫等待後重試
    if (errorType === META_ERROR_TYPES.TRANSIENT && attempt < retries) {
      const waitTime = 3000 * (attempt + 1);
      logger.warn(`Meta API transient error (code ${errorCode}), retry ${attempt + 1}/${retries}`);
      await new Promise(r => setTimeout(r, waitTime));
      continue;
    }

    // Auth / Permission / Param：不重試，直接回傳結構化錯誤
    return {
      ok: false,
      errorType,
      errorCode,
      errorMessage: errorMsg,
      httpStatus: response.status,
    };
  }

  return {
    ok: false,
    errorType: META_ERROR_TYPES.RATE_LIMIT,
    errorMessage: 'Rate limit exceeded after all retries',
  };
}
