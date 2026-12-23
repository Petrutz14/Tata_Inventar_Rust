import { useApp } from './context.js';

/** A form says "limited" once the choice is made here; before that the size decides. */
export const isLimited = (form) => form.limited ?? Number(form.le_cap) > 0;

/**
 * Limited (LE), open (OE) or both, with the size asked only for a limited one.
 * Pressing the chosen one again leaves it for later. Types that already have prints stay.
 */
export default function EditionPicker({ value, onChange, lockedLe = false, lockedOe = false, required = true }) {
  const { data, t } = useApp();
  const le = isLimited(value);
  const oe = Boolean(value.has_oe);
  const chosen = le && oe ? 'both' : le ? 'le' : oe ? 'oe' : '';
  const options = [
    ['le', t('optLe'), true, false],
    ['oe', t('optOe'), false, true],
    ['both', t('optBoth'), true, true],
  ];
  const pick = (name, limited, has_oe) => {
    const off = chosen === name && !lockedLe && !lockedOe;
    const next = off ? { limited: false, has_oe: false } : { limited, has_oe };
    onChange({ ...next, le_cap: next.limited ? value.le_cap : '' });
  };

  return (
    <fieldset className="wide edition">
      <legend>{t('edition')}</legend>
      <div className="segmented">
        {options.map(([name, label, limited, has_oe]) => (
          <button
            key={name} type="button" className={chosen === name ? 'active' : ''} aria-pressed={chosen === name}
            disabled={(lockedLe && !limited) || (lockedOe && !has_oe)} onClick={() => pick(name, limited, has_oe)}
          >
            {label}
          </button>
        ))}
      </div>
      {le && (
        <div className="size">
          <label>
            {t('leCap')}
            <input
              type="number" min="1" step="1" required={required} disabled={lockedLe} value={value.le_cap}
              onChange={(e) => onChange({ limited: true, has_oe: oe, le_cap: e.target.value })}
            />
          </label>
          {!lockedLe &&
            data.caps.map((c) => (
              <button
                key={c.id} type="button" className={String(value.le_cap) === String(c.value) ? 'active' : ''}
                onClick={() => onChange({ limited: true, has_oe: oe, le_cap: c.value })}
              >
                {c.value}
              </button>
            ))}
        </div>
      )}
      <small className="muted">{t(`edition_${chosen || 'none'}`)}</small>
    </fieldset>
  );
}
