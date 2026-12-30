/**
 * Strictly typed survivor profile: display name, hero model, personality trait,
 * and optional short bio. Personality subtly drives idle 3D animation nuance
 * (breathing cadence, glance speed, weight shift) and displays in the HUD card.
 */

export type PersonalityId = 'brave' | 'calm' | 'cheerful' | 'witty';
export type HeroId = 'ranger' | 'scout';

export interface PersonalityDef {
  id: PersonalityId;
  label: string;
  desc: string;
  breathSpeed: number;
  headLookAmp: number;
  headLookSpeed: number;
  shiftAmp: number;
  tiltAmp: number;
}

export interface HeroProfile {
  name: string;
  hero: HeroId;
  personality: PersonalityId;
  bio: string;
}

export const PROFILE_OPEN_EVENT = 'wildbound:profile-open';
export const PROFILE_SYNC_EVENT = 'wildbound:profile-sync';
export const PROFILE_UPDATED_EVENT = 'wildbound:profile-updated';

export const PERSONALITY_DEFS: readonly PersonalityDef[] = [
  {
    id: 'brave',
    label: 'Brave',
    desc: 'Steady posture, bold gaze toward the horizon',
    breathSpeed: 1.7,
    headLookAmp: 0.08,
    headLookSpeed: 0.55,
    shiftAmp: 0.012,
    tiltAmp: 0.02,
  },
  {
    id: 'calm',
    label: 'Calm',
    desc: 'Slow relaxed breathing and gentle sway',
    breathSpeed: 1.3,
    headLookAmp: 0.09,
    headLookSpeed: 0.42,
    shiftAmp: 0.015,
    tiltAmp: 0.032,
  },
  {
    id: 'cheerful',
    label: 'Cheerful',
    desc: 'Light upbeat stance and lively head tilts',
    breathSpeed: 2.35,
    headLookAmp: 0.14,
    headLookSpeed: 1.05,
    shiftAmp: 0.026,
    tiltAmp: 0.068,
  },
  {
    id: 'witty',
    label: 'Witty',
    desc: 'Quick curious glances around the forest',
    breathSpeed: 2.05,
    headLookAmp: 0.19,
    headLookSpeed: 1.3,
    shiftAmp: 0.02,
    tiltAmp: 0.052,
  },
];

const VALID_PERSONALITIES = new Set<string>(PERSONALITY_DEFS.map((p) => p.id));

export function isPersonalityId(value: unknown): value is PersonalityId {
  return typeof value === 'string' && VALID_PERSONALITIES.has(value);
}

export function findPersonalityDef(id: unknown): PersonalityDef {
  if (isPersonalityId(id)) {
    const found = PERSONALITY_DEFS.find((p) => p.id === id);
    if (found) return found;
  }
  return PERSONALITY_DEFS[0];
}

export function sanitizeHeroName(raw: unknown, fallback = 'Ranger'): string {
  const cleaned = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return cleaned || fallback;
}

export function sanitizeBio(raw: unknown): string {
  return String(raw ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48);
}

export function normalizeProfile(raw: unknown, fallbackHero: HeroId = 'ranger'): HeroProfile {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const hero: HeroId = rec.hero === 'scout' || rec.hero === 'ranger' ? rec.hero : fallbackHero;
  return {
    name: sanitizeHeroName(rec.name, hero === 'scout' ? 'Scout' : 'Ranger'),
    hero,
    personality: isPersonalityId(rec.personality) ? rec.personality : 'brave',
    bio: sanitizeBio(rec.bio),
  };
}
