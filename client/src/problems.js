/**
 * Every error ends up here, to be shown on the screen.
 * `outcome` says what happened to the work: notSaved, unknown, savedNotShown, load, export, update or crash.
 */
let show = null;
let waiting = null;
let version = '';

export const setVersion = (v) => {
  version = v;
};

export function report(error, outcome) {
  console.error(error);
  const problem = { error, outcome, at: new Date() };
  if (show) show(problem);
  else waiting = problem;
}

export function onProblem(listener) {
  show = listener;
  if (waiting) listener(waiting);
  waiting = null;
  return () => {
    show = null;
  };
}

/** The console message. Errors from the server describe themselves; others bring their stack. */
export const technical = (error) => error?.technical ?? error?.stack ?? String(error);

/** What the Copy button puts on the clipboard. No names, prices or other contents of the forms. */
export const reportText = (lines, { error, at }) =>
  [`Registru ${version}`, at.toISOString(), ...lines, technical(error), navigator.userAgent].filter(Boolean).join('\n');
