const STORAGE_KEY = 'etude_notariale_state_v1';

export function loadLocalState<T>(defaultValue: T): T {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultValue;
    return JSON.parse(raw) as T;
  } catch (err) {
    console.error('Error loading localStorage state:', err);
    return defaultValue;
  }
}

export function saveLocalState<T>(value: T): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch (err) {
    console.error('Error saving localStorage state:', err);
  }
}