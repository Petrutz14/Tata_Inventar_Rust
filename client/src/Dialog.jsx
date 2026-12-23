import { useEffect, useRef, useState } from 'react';
import { useApp } from './context.js';

/** Answers with the typed text, the filled fields or true, and null when cancelled. */
export default function Dialog({ message, confirmLabel, input, fields, onAnswer }) {
  const { t } = useApp();
  const ref = useRef(null);
  const [value, setValue] = useState('');
  const [values, setValues] = useState(() => Object.fromEntries((fields ?? []).map((f) => [f.name, f.value])));

  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);

  const submit = (event) => {
    event.preventDefault();
    onAnswer(fields ? values : input ? value : true);
  };
  const cancel = (event) => {
    event.preventDefault();
    onAnswer(null);
  };

  return (
    <dialog ref={ref} onCancel={cancel}>
      <form onSubmit={submit}>
        {fields ? (
          <>
            <p>{message}</p>
            <div className="grid">
              {fields.map(({ name, label, value: initial, ...props }, i) => (
                <label key={name}>
                  {label}
                  <input {...props} autoFocus={i === 0} value={values[name]} onChange={(e) => setValues({ ...values, [name]: e.target.value })} />
                </label>
              ))}
            </div>
          </>
        ) : input ? (
          <label>
            {message}
            <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
        ) : (
          <p>{message}</p>
        )}
        <div className="actions end">
          <button type="button" onClick={cancel}>{t('cancel')}</button>
          <button className="primary">{confirmLabel}</button>
        </div>
      </form>
    </dialog>
  );
}
