import type { Ambience } from '../scene/ambience';

/** The choices of the « Ambiance » menu, with the icon its button takes. */
export const AMBIENCE_CHOICES: Record<Ambience, { label: string; icon: string }> = {
  day: { label: 'Jour', icon: 'day' },
  golden: { label: 'Heure dorée', icon: 'sunset' },
  night: { label: 'Nuit', icon: 'moon' },
};
