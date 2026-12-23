import { useState } from 'react';
import { api } from './api.js';
import { PaperList, PlaceList, useApp, useDirty, useHistory } from './context.js';
import History from './History.jsx';

const today = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD, local time

const EDITABLE = ['status', 'size_id', 'paper', 'price', 'sold_date', 'order_id', 'country', 'hologram', 'coa_note', 'void_reason', 'buyer', 'kept_at'];
const editable = (print) => Object.fromEntries(EDITABLE.map((k) => [k, print[k] ?? '']));

export default function PrintRow({ print, columns = [] }) {
  const { data, run, ask, t } = useApp();
  const useBuyer = data.settings.use_buyer === '1';
  const useLocation = data.settings.use_location === '1';
  const [form, setForm] = useState(null);
  const history = useHistory(`/prints/${print.id}/history`, form !== null);
  const isDirty = form !== null && EDITABLE.some((k) => String(form[k]) !== String(print[k] ?? ''));
  useDirty(`print:${print.id}`, isDirty);

  // A sold print cannot be a mistake, and a mistake can only go back to available.
  const statuses =
    print.status === 'void' ? ['available', 'void']
    : print.status === 'sold' ? ['available', 'sold', 'retired']
    : ['available', 'reserved', 'sold', 'retired', 'void'];

  const toggle = async () => {
    if (!form) return setForm(editable(print));
    if (isDirty && !(await ask({ message: t('unsaved'), confirmLabel: t('discard') }))) return;
    setForm(null);
  };
  const set = (name) => (event) => setForm({ ...form, [name]: event.target.value });
  const setStatus = (event) => {
    const status = event.target.value;
    setForm({ ...form, status, sold_date: status === 'sold' ? form.sold_date || today() : form.sold_date });
  };

  const save = async (event) => {
    event.preventDefault();
    await run(async () => {
      const updated = await api('PUT', `/prints/${print.id}`, form);
      setForm((f) => f && editable(updated));
    }, 'saved');
  };
  const markSold = async () => {
    const field = (name, label, props) => ({ name, label: t(label), value: String(print[name] ?? ''), ...props });
    const answers = await ask({
      message: t('soldAsk', { serial: print.serial }),
      confirmLabel: t('markSold'),
      fields: [
        // The price comes first: it is what is nearly always typed. A decimal comma is fine.
        field('price', 'price', { inputMode: 'decimal', pattern: '\\s*\\d+([.,]\\d{1,2})?\\s*' }),
        ...(useBuyer ? [field('buyer', 'buyer')] : []),
        field('order_id', 'orderId'),
        field('country', 'country'),
        field('hologram', 'hologram'),
        { ...field('sold_date', 'soldDate', { type: 'date', required: true }), value: today() },
      ],
    });
    if (answers === null) return;
    const body = { status: 'sold', ...answers };
    await run(() => api('PUT', `/prints/${print.id}`, body), 'saved');
  };
  const reprint = async () => {
    const note = await ask({ message: t('damageNote'), confirmLabel: t('reprint'), input: true });
    if (note === null) return;
    await run(async () => {
      const updated = await api('POST', `/prints/${print.id}/reprint`, { note });
      setForm((f) => f && { ...f, status: updated.status });
    }, 'saved');
  };

  return (
    <>
      <tr>
        <td className="serial">{print.serial}</td>
        {columns.map((value, i) => (
          <td key={i}>{value}</td>
        ))}
        <td>
          <span className={`badge ${print.status}`}>{t(print.status)}</span>
        </td>
        <td className="right">
          {['available', 'reserved'].includes(print.status) && !form && (
            <button className="accent" onClick={markSold}>{t('markSold')}</button>
          )}{' '}
          <button onClick={toggle}>{form ? t('close') : t('details')}</button>
        </td>
      </tr>
      {form && (
        <tr className="detail">
          <td colSpan={columns.length + 3}>
            <form onSubmit={save} className="grid">
              <label>
                {t('status')}
                <select value={form.status} onChange={setStatus}>
                  {statuses.map((s) => (
                    <option key={s} value={s}>{t(s)}</option>
                  ))}
                </select>
              </label>
              <label>
                {t('size')}
                <select value={form.size_id} onChange={set('size_id')}>
                  {data.sizes.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
              <label>
                {t('paper')}
                <input list="papers" value={form.paper} onChange={set('paper')} />
                <PaperList />
              </label>
              <label>
                {t('price')}
                <input inputMode="decimal" value={form.price} onChange={set('price')} />
              </label>
              <label>
                {t('country')}
                <input value={form.country} onChange={set('country')} />
              </label>
              <label>
                {t('hologram')}
                <input value={form.hologram} onChange={set('hologram')} />
              </label>
              <label>
                {t('soldDate')}
                <input type="date" value={form.sold_date} onChange={set('sold_date')} />
              </label>
              <label>
                {t('orderId')}
                <input value={form.order_id} onChange={set('order_id')} />
              </label>
              {useBuyer && (
                <label>
                  {t('buyer')}
                  <input value={form.buyer} onChange={set('buyer')} />
                </label>
              )}
              {useLocation && (
                <label>
                  {t('keptAt')}
                  <input list="places" value={form.kept_at} onChange={set('kept_at')} />
                  <PlaceList />
                </label>
              )}
              <label className="wide">
                {t('coaNote')}
                <input value={form.coa_note} onChange={set('coa_note')} />
              </label>
              {form.status === 'void' && (
                <label className="wide">
                  {t('voidReason')}
                  <input required value={form.void_reason} onChange={set('void_reason')} />
                </label>
              )}
              {data.settings.verify_url && (
                <p className="wide muted path">{t('verifyLink')}: {data.settings.verify_url + print.serial}</p>
              )}
              <div className="actions wide">
                <button className="primary">{t('save')}</button>
                <button type="button" onClick={reprint} disabled={print.status === 'void'}>{t('reprint')}</button>
              </div>
            </form>
            <p className="muted">{t('history')}</p>
            <History items={history} />
          </td>
        </tr>
      )}
    </>
  );
}
