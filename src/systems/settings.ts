import { safeReadJson, safeWriteJson } from './storage';

export type QualityMode = 'standard' | 'low';
export type CameraViewMode = 'third' | 'first';

export interface GameSettings {
  cameraSensitivity: number;
  cameraView: CameraViewMode;
  muted: boolean;
  ambience: boolean;
  quality: QualityMode;
}

export const SETTINGS_STORAGE_KEY = 'wildbound_settings';

export const DEFAULT_SETTINGS: GameSettings = {
  cameraSensitivity: 1.0,
  cameraView: 'third',
  muted: false,
  ambience: true,
  quality: 'standard',
};

export const SETTINGS_CHANGED_EVENT = 'wildbound:settings-changed';
export const SETTINGS_OPEN_EVENT = 'wildbound:settings-open';
export const SETTINGS_CLOSE_EVENT = 'wildbound:settings-close';
export const SETTINGS_SYNC_EVENT = 'wildbound:settings-sync';

export function clampCameraSensitivity(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SETTINGS.cameraSensitivity;
  const clamped = Math.min(2.0, Math.max(0.4, num));
  return Math.round(clamped * 10) / 10;
}

export function normalizeSettings(raw: unknown): GameSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const record = raw as Record<string, unknown>;
  return {
    cameraSensitivity: clampCameraSensitivity(record.cameraSensitivity),
    cameraView: record.cameraView === 'first' ? 'first' : 'third',
    muted: Boolean(record.muted),
    ambience: record.ambience === undefined ? true : Boolean(record.ambience),
    quality: record.quality === 'low' ? 'low' : 'standard',
  };
}

export function loadSettings(): GameSettings {
  return normalizeSettings(safeReadJson<unknown>(SETTINGS_STORAGE_KEY, null));
}

export function saveSettings(settings: GameSettings): GameSettings {
  const normalized = normalizeSettings(settings);
  safeWriteJson(SETTINGS_STORAGE_KEY, normalized);
  return normalized;
}
