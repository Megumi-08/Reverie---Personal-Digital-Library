import { safeStorageGet, safeStorageSet } from '../utils/safeBrowser';

export const APP_VERSION = '1.0.0';
export const RECOVERY_BACKUP_VERSION = 2;
export const LOCAL_PROFILE_ID_KEY = 'reverie_local_profile_id_v1';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidProfileUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim());
}

/**
 * Generates a standard RFC 4122 v4 UUID locally on-device.
 * Never derives an identifier from a person's name or personal details.
 */
export function generateProfileUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  // Last-resort RFC 4122 v4 fallback when Web Crypto is unavailable
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getStoredLocalProfileId(): string | null {
  const raw = safeStorageGet('local', LOCAL_PROFILE_ID_KEY);
  if (!raw) return null;
  const trimmed = raw.trim();
  return isValidProfileUuid(trimmed) ? trimmed : null;
}

export function setStoredLocalProfileId(profileId: string): boolean {
  if (!isValidProfileUuid(profileId)) return false;
  return safeStorageSet('local', LOCAL_PROFILE_ID_KEY, profileId.trim());
}

/**
 * Resolves an existing valid UUID-based local profile ID from provided candidates
 * or localStorage, or generates and persists a brand-new UUID on first-time setup.
 */
export function resolveOrCreateLocalProfileId(
  candidates: Array<string | null | undefined> = []
): { profileId: string; created: boolean } {
  for (const candidate of candidates) {
    if (isValidProfileUuid(candidate)) {
      const normalized = candidate.trim();
      setStoredLocalProfileId(normalized);
      return { profileId: normalized, created: false };
    }
  }

  const stored = getStoredLocalProfileId();
  if (stored) {
    return { profileId: stored, created: false };
  }

  const createdId = generateProfileUuid();
  setStoredLocalProfileId(createdId);
  return { profileId: createdId, created: true };
}

export function formatProfileIdShort(profileId: string | null | undefined): string {
  if (!isValidProfileUuid(profileId)) return 'Unassigned';
  return profileId.trim().slice(0, 8);
}

/**
 * Formats a real Month YYYY label from an ISO createdAt date or fallback label.
 * Never returns a hardcoded fake month.
 */
export function formatMemberSince(
  createdAt?: string | null,
  fallbackJoinedDate?: string | null
): string {
  if (createdAt) {
    const parsed = new Date(createdAt);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }
  }
  const trimmedFallback = typeof fallbackJoinedDate === 'string' ? fallbackJoinedDate.trim() : '';
  if (trimmedFallback && trimmedFallback.toLowerCase() !== 'august 2026') {
    return trimmedFallback;
  }
  return new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

