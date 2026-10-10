// A name's initial, drawn where a member has no picture (lib/photo.ts, decided 09/12/2026). Pure: the unit tests read it.

export const initialOf = (name: string) => (name.trim().charAt(0) || '?').toLocaleUpperCase();
