import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { AppContext } from './context.js';
import Dialog from './Dialog.jsx';
import { dictionaries } from './i18n.js';
import Photos from './Photos.jsx';
import Register from './Register.jsx';
import Settings from './Settings.jsx';
import Icon from './Icon.jsx';
import { Problem } from './Problem.jsx';
import { onProblem, report, setVersion } from './problems.js';
import Tour, { STEPS } from './Tour.jsx';
import { useReminders } from './reminders.js';

const PAGES = { photos: Photos, register: Register, settings: Settings };

const savedTheme = () => document.documentElement.dataset.theme;

const savedLanguage = () => (localStorage.getItem('lang') === 'en' ? 'en' : 'ro');

export default function App() {
  const [lang, setLang] = useState(savedLanguage);
  const [page, setPage] = useState('photos');
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('formats'); // open tab in Settings
  const [theme, setTheme] = useState(savedTheme);
  const [focus, setFocus] = useState(null); // photo to show when the Photos page opens
  const [closed, setClosed] = useState(false);
  const [tour, setTour] = useState(() => (localStorage.getItem('tourDone') ? null : 0));
  const [message, setMessage] = useState(null); // what went well
  const [problem, setProblem] = useState(null); // what did not; it stays until closed
  const [dialog, setDialog] = useState(null);
  const [pageVersion, setPageVersion] = useState(0);
  const dirty = useRef(new Set()).current; // forms with unsaved changes
  const words = dictionaries[lang];

  const reminders = useReminders();
  const reload = useCallback(async () => setData(await api('GET', '/data')), []);

  // A list that fails to load must not hide the message about a save.
  useEffect(
    () => onProblem((next) => setProblem((old) => (next.outcome === 'load' && old && old.outcome !== 'load' ? old : next))),
    [],
  );

  const load = useCallback(() => {
    setProblem(null);
    return reload().catch((error) => report(Object.assign(error, { mainLoad: true }), 'load'));
  }, [reload]);

  /** Runs a change, refreshes the data and shows the outcome. Returns false if it was not done. */
  const run = useCallback(
    async (action, success) => {
      setMessage(null);
      setProblem(null);
      let result;
      try {
        result = await action();
      } catch (error) {
        report(error, error.unknown ? 'unknown' : 'notSaved');
        await reload().catch(() => {}); // the error above already says what happened
        return false;
      }
      // Saved. A screen that cannot be refreshed is a different matter.
      try {
        await reload();
        if (success) setMessage({ ok: true, key: success, result });
      } catch (error) {
        report(error, 'savedNotShown');
      }
      return result ?? true;
    },
    [reload],
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (data) setVersion(data.version);
  }, [data]);

  // A success message goes away by itself.
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    localStorage.setItem('lang', lang);
    document.documentElement.lang = lang;
    document.title = words.appName;
  }, [lang, words]);

  const t = (key, values = {}) =>
    Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, v), words[key] ?? key);
  /** Shows a dialog in the app. Resolves to the typed text or true, and to null when cancelled. */
  const ask = (options) =>
    new Promise((resolve) =>
      setDialog({
        ...options,
        onAnswer: (answer) => {
          setDialog(null);
          resolve(answer);
        },
      }),
    );
  /** True if nothing is unsaved, or the user agrees to lose it. */
  const leave = async () =>
    !dirty.size || Boolean(await ask({ message: t('unsaved'), confirmLabel: t('discard') }));

  // Closing or reloading the tab can only use the browser's own warning.
  useEffect(() => {
    const warn = (event) => {
      if (dirty.size) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const goTo = async (name, settingsTab) => {
    if (name !== page && !(await leave())) return;
    setFocus(null);
    setPage(name);
    if (settingsTab) setTab(settingsTab);
    setMessage(null);
  };
  const openPhoto = async (id) => {
    if (!(await leave())) return;
    setFocus(id);
    setPage('photos');
    setMessage(null);
  };
  const quit = async () => {
    if (!(await leave())) return;
    if (!(await ask({ message: t('quitAsk'), confirmLabel: t('quit') }))) return;
    try {
      await api('POST', '/quit');
      setClosed(true);
    } catch (error) {
      report(error, error.unknown ? 'unknown' : 'notSaved');
    }
  };
  const showStep = (step) => {
    setTour(step);
    setPage(STEPS[step].page);
    if (STEPS[step].tab) setTab(STEPS[step].tab);
  };
  const startTour = async () => {
    if (!(await leave())) return;
    setFocus(null);
    resetPage();
    setMessage(null);
    showStep(0);
  };
  const finishTour = () => {
    localStorage.setItem('tourDone', '1');
    setTour(null);
    setPage('photos');
  };
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('theme', next);
    document.documentElement.dataset.theme = next;
    setTheme(next);
  };

  // A picture dropped next to a drop box must not make the browser open it and leave the app.
  useEffect(() => {
    const block = (event) => event.preventDefault();
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => {
      window.removeEventListener('dragover', block);
      window.removeEventListener('drop', block);
    };
  }, []);
  const resetPage = () => setPageVersion((v) => v + 1);

  const backupState = data?.backup;
  const warning = backupState?.folderMissing ? 'warnFolderMissing' : backupState?.onlyLocal ? 'warnOnlyLocal' : null;
  const Page = PAGES[page];
  if (closed)
    return (
      <main>
        <div className="card empty" role="status">
          <h2>{t('closedTitle')}</h2>
          <p>{t('closedHint')}</p>
        </div>
      </main>
    );
  return (
    <AppContext.Provider value={{ data, run, t, lang, ask, leave, dirty, resetPage, goTo, openPhoto, focus, tab, setTab, reminders }}>
      <header>
        <h1>{t('appName')}</h1>
        <nav>
          {Object.keys(PAGES).map((name) => (
            <button key={name} className={page === name ? 'active' : ''} onClick={() => goTo(name)}>
              {t(name)}
            </button>
          ))}
        </nav>
        <div className="tools" data-tour="tools">
          {['ro', 'en'].map((l) => (
            <button key={l} className={lang === l ? 'active' : ''} onClick={() => setLang(l)}>
              {l.toUpperCase()}
            </button>
          ))}
          <button onClick={toggleTheme} title={t(theme === 'dark' ? 'dayMode' : 'nightMode')} aria-label={t(theme === 'dark' ? 'dayMode' : 'nightMode')}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
          <button onClick={startTour} title={t('retakeTour')} aria-label={t('retakeTour')}>
            <Icon name="help" />
          </button>
          {data?.canQuit && (
            <button onClick={quit}>
              <Icon name="power" /> {t('quit')}
            </button>
          )}
        </div>
      </header>
      {message && (
        <p className="message ok" role="status" onClick={() => setMessage(null)}>
          {t(message.key, message.result ?? {})}
        </p>
      )}
      {data?.problem && (
        <p className="message warning">
          <span>{t('autoBackupFailed')} <small>{data.problem}</small></span>
        </p>
      )}
      {warning && !reminders.hidden(warning) && (
        <p className="message warning">
          <span>{t(warning)}</span>
          <span className="actions">
            {(page !== 'settings' || tab !== 'backups') && <button onClick={() => goTo('settings', 'backups')}>{t('tabBackups')}</button>}
            <button onClick={() => reminders.later(warning)}>{t('remindLater')}</button>
            <button onClick={() => reminders.never(warning)}>{t('remindNever')}</button>
          </span>
        </p>
      )}
      {data?.sheet.error && (
        <p className="message warning">
          <span>{t('sheetWarn')} {words.errors[data.sheet.error] ?? data.sheet.error}</span>
          {(page !== 'settings' || tab !== 'sheet') && (
            <span className="actions">
              <button onClick={() => goTo('settings', 'sheet')}>{t('tabSheet')}</button>
            </span>
          )}
        </p>
      )}
      <main>{data ? <Page key={pageVersion} /> : <p>…</p>}</main>
      {problem && (
        <Problem
          key={problem.at.getTime()} problem={problem} lang={lang} onClose={() => setProblem(null)}
          onRetry={problem.error.mainLoad || problem.outcome === 'savedNotShown' ? load : null}
        />
      )}
      {dialog && <Dialog {...dialog} />}
      {data && tour !== null && <Tour step={tour} onStep={showStep} onFinish={finishTour} setLang={setLang} />}
    </AppContext.Provider>
  );
}
