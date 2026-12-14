const SAFE_ERROR_CODES = new Set([
  'ABORT_ERR',
  'EAUTH',
  'EAI_AGAIN',
  'ECLOUDINARY_HTTP',
  'ECONNABORTED',
  'ECONNCLOSED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EDNS',
  'EENVELOPE',
  'EHOSTUNREACH',
  'ELOGIN',
  'ENOTFOUND',
  'EREQUEST',
  'ESOCKET',
  'ETIMEDOUT',
  'ETLS',
  'ERR_NETWORK',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'ETIMEOUT',
]);

/** Return only allowlisted, low-sensitivity fields from an unknown error. */
export function safeErrorDetails(error) {
  if (!error || typeof error !== 'object') return {};

  const details = {};
  const code = error.code;
  if (typeof code === 'string' && SAFE_ERROR_CODES.has(code)) details.code = code;

  for (const field of ['status', 'statusCode', 'responseCode']) {
    const candidate = error[field];
    const status =
      typeof candidate === 'number'
        ? candidate
        : typeof candidate === 'string' && /^\d{3}$/.test(candidate)
          ? Number(candidate)
          : NaN;
    if (Number.isInteger(status) && status >= 400 && status <= 599) {
      details.status = status;
      break;
    }
  }

  return details;
}

/** Log only fixed context and safe diagnostic fields, never the error itself. */
export function logSafeError(scope, operation, error) {
  console.error(`[${scope}] ${operation} failed`, safeErrorDetails(error));
}

/** Safe concise diagnostic text for command-line maintenance tools. */
export function describeSafeError(error) {
  const details = safeErrorDetails(error);
  const fields = Object.entries(details).map(([key, value]) => `${key}=${value}`);
  return fields.length
    ? `Operation failed (${fields.join(', ')}).`
    : 'Operation failed; no safe diagnostic fields are available.';
}
