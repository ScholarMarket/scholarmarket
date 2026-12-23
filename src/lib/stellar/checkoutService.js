import { cacheGet, cacheSet, cacheDel } from "../cache/redis.js";
import logger from "../logger.js";

export { calculateDynamicFee, detectSurgePricing } from "./dynamicFee.js";

// Wallet address mismatch: maximum warnings before session is cleared
const MAX_ADDRESS_WARNINGS = Number(
  process.env.CHECKOUT_MAX_ADDRESS_WARNINGS || 2,
);

// Redis key prefix for address mismatch counter (keyed by session ID)
const MISMATCH_COUNTER_KEY_PREFIX = "checkout:address_mismatch:";

// TTL for mismatch counter in Redis (1 hour)
const MISMATCH_COUNTER_TTL_SECONDS = 3600;

/**
 * Get the current address mismatch warning count for a session.
 *
 * @param {string} sessionId - The session identifier (refresh token or user ID)
 * @returns {Promise<number>} - The current warning count
 */
export async function getAddressMismatchCount(sessionId) {
  if (!sessionId) return 0;
  const key = `${MISMATCH_COUNTER_KEY_PREFIX}${sessionId}`;
  const value = await cacheGet(key);
  return typeof value === "number" ? value : 0;
}

/**
 * Increment the address mismatch warning count for a session.
 *
 * @param {string} sessionId - The session identifier (refresh token or user ID)
 * @returns {Promise<number>} - The updated warning count
 */
export async function incrementAddressMismatchCount(sessionId) {
  if (!sessionId) return 0;
  const key = `${MISMATCH_COUNTER_KEY_PREFIX}${sessionId}`;
  const current = await getAddressMismatchCount(sessionId);
  const updated = current + 1;
  await cacheSet(key, updated, MISMATCH_COUNTER_TTL_SECONDS);
  return updated;
}

/**
 * Clear the address mismatch warning count for a session.
 *
 * @param {string} sessionId - The session identifier (refresh token or user ID)
 */
export async function clearAddressMismatchCount(sessionId) {
  if (!sessionId) return;
  const key = `${MISMATCH_COUNTER_KEY_PREFIX}${sessionId}`;
  await cacheDel(key);
}

/**
 * Verify that the wallet address in the signed checkout payload matches the
 * address stored in the user's session token.  Prevents address-spoofing
 * attacks where a buyer substitutes another wallet's signed credentials.
 *
 * @param {object} params
 * @param {string} params.sessionAddress  - Stellar G-address from the JWT session
 * @param {string} params.payloadAddress  - Stellar G-address extracted from the signed payload
 * @param {string} [params.sessionId]     - Session identifier for persisting counter (refresh token or user ID)
 * @returns {Promise<{ valid: boolean, reason?: string, clearSession?: boolean, warnings?: number }>}
 */
export async function verifyWalletAddressMatch({
  sessionAddress,
  payloadAddress,
  sessionId,
}) {
  if (!sessionAddress || !payloadAddress) {
    return { valid: false, reason: "missing_address" };
  }

  const normalised = (addr) => addr.trim().toUpperCase();
  const sessionNorm = normalised(sessionAddress);
  const payloadNorm = normalised(payloadAddress);

  if (sessionNorm !== payloadNorm) {
    const warnings = await incrementAddressMismatchCount(sessionId);

    logger.warn(
      {
        sessionAddress: sessionNorm,
        payloadAddress: payloadNorm,
        warnings,
        sessionId,
      },
      "Wallet address mismatch detected at checkout",
    );

    const clearSession = warnings >= MAX_ADDRESS_WARNINGS;
    if (clearSession) {
      logger.error(
        { sessionAddress: sessionNorm, payloadAddress: payloadNorm, sessionId },
        "Repeated address mismatch — clearing session",
      );
      await clearAddressMismatchCount(sessionId);
    }

    return {
      valid: false,
      reason: "address_mismatch",
      warnings,
      clearSession,
    };
  }

  // Reset warning counter on success
  await clearAddressMismatchCount(sessionId);
  return { valid: true };
}
