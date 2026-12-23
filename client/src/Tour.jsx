import { useEffect, useRef, useState } from 'react';
import { useApp } from './context.js';

/** Each step shows a page and points at something that exists even in an empty registry. */
export const STEPS = [
  { key: 'welcome', page: 'photos' },
  { key: 'add', page: 'photos', target: 'add' },
  { key: 'prints', page: 'photos', target: 'list' },
  { key: 'register', page: 'register', target: 'register' },
  { key: 'statistics', page: 'statistics', target: 'statistics' },
  { key: 'backups', page: 'settings', tab: 'backups', target: 'tabs' },
  { key: 'auto', page: 'settings', tab: 'backups', target: 'auto' },
  { key: 'tools', page: 'photos', target: 'tools' },
];

export default function Tour({ step, onStep, onFinish, setLang }) {
  const { t, lang } = useApp();
  const ref = useRef(null);
  const [box, setBox] = useState(null);
  const { key, target } = STEPS[step];
  const last = step === STEPS.length - 1;

  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);

  useEffect(() => {
    const element = target && document.querySelector(`[data-tour="${target}"]`);
    element?.scrollIntoView({ block: 'nearest' });
    const measure = () => {
      const r = element?.getBoundingClientRect();
      setBox(r ? { top: r.top - 6, left: r.left - 6, width: r.width + 12, height: Math.max(r.height, 24) + 12 } : null);
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure);
    };
  }, [step, target, lang]);

  // The card goes to whichever half of the window the highlighted part is not in.
  const onTop = box && box.top + box.height / 2 > window.innerHeight / 2;
  const place = !box ? 'middle' : onTop ? 'top' : 'bottom';

  return (
    <dialog ref={ref} className={box ? 'tour' : 'tour dim'} onCancel={(e) => { e.preventDefault(); onFinish(); }}>
      {box && <div className="spot" style={box} />}
      <div className={`tour-card ${place}`}>
        <p className="muted">{step + 1} / {STEPS.length}</p>
        <h2>{t(`tour_${key}`)}</h2>
        <p>{t(`tour_${key}_text`)}</p>
        {step === 0 && (
          <div className="actions">
            {[['ro', 'Română'], ['en', 'English']].map(([l, name]) => (
              <button key={l} className={lang === l ? 'active' : ''} onClick={() => setLang(l)}>{name}</button>
            ))}
          </div>
        )}
        <div className="actions end">
          {!last && <button onClick={onFinish}>{t('skip')}</button>}
          <span className="spacer" />
          {step > 0 && <button onClick={() => onStep(step - 1)}>{t('back')}</button>}
          <button className="primary" autoFocus onClick={() => (last ? onFinish() : onStep(step + 1))}>
            {t(last ? 'finish' : step === 0 ? 'startTour' : 'next')}
          </button>
        </div>
      </div>
    </dialog>
  );
}
