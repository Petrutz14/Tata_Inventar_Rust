import { useState } from 'react';

const DAY = 24 * 60 * 60 * 1000;
const read = () => {
  try {
    return JSON.parse(localStorage.getItem('backupReminder')) ?? {};
  } catch {
    return {};
  }
};

/**
 * Which backup warnings are put off. Each warning has its own entry, so silencing
 * "only on this laptop" does not hide a backup folder that stops being connected.
 */
export function useReminders() {
  const [state, setState] = useState(read); // warning -> time to show again, or 'never'
  const save = (next) => {
    localStorage.setItem('backupReminder', JSON.stringify(next));
    setState(next);
  };
  return {
    hidden: (warning) => state[warning] === 'never' || state[warning] > Date.now(),
    later: (warning) => save({ ...state, [warning]: Date.now() + DAY }),
    never: (warning) => save({ ...state, [warning]: 'never' }),
    muted: Object.values(state).includes('never'),
    restore: () => save({}),
  };
}
