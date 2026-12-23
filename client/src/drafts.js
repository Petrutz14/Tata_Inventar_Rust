/**
 * What was typed but not yet saved, kept on this computer so a crash does not lose it.
 * A draft is removed only when it is saved or deliberately discarded: a crash unmounts
 * the screens too, so unmounting must never remove it.
 */
const PREFIX = 'draft:';

/** Drafts of the forms now on screen. */
const open = new Set();

export function readDraft(name) {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + name));
  } catch {
    return null;
  }
}

/** Writes the first of these that fits. A full store never gets in the way of the work. */
export function writeDraft(name, ...choices) {
  open.add(name);
  for (const value of choices) {
    try {
      localStorage.setItem(PREFIX + name, JSON.stringify(value));
      return;
    } catch {
      // Too big: try the smaller one.
    }
  }
}

export function dropDraft(name) {
  open.delete(name);
  localStorage.removeItem(PREFIX + name);
}

export const closeDraft = (name) => open.delete(name);

/** For "discard changes": the forms on screen are given up. */
export const dropOpenDrafts = () => [...open].forEach(dropDraft);

/** After a restore the same numbers may mean other photos. */
export const dropAllDrafts = () =>
  Object.keys(localStorage)
    .filter((key) => key.startsWith(PREFIX))
    .forEach((key) => dropDraft(key.slice(PREFIX.length)));
