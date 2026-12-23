import { createContext, createElement, useContext, useEffect, useState } from 'react';
import { api } from './api.js';
import { report } from './problems.js';

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
export const code3 = (code) => String(code).padStart(3, '0');
export const formatDate = (at, lang) => new Date(at).toLocaleString(lang === 'ro' ? 'ro-RO' : 'en-GB');
/** A YYYY-MM-DD day, written the local way. Not through Date, which would shift it by time zone. */
export const formatDay = (day, lang) => day.split('-').reverse().join(lang === 'ro' ? '.' : '/');
/** The kinds of print a photo can have. */
export const kindsOf = (photo) => [...(photo.le_cap ? ['LE', ...(photo.ap_count ? ['AP'] : [])] : []), ...(photo.has_oe ? ['OE'] : [])];

const PAPERS = ['Hahnemühle Photo Rag Baryta 315g / Pigment', 'Hahnemühle Photo Rag 308g / Pigment'];
/** Suggestions for the paper field: the two the studio uses, and whatever was typed before. */
export function PaperList() {
  const { data } = useApp();
  const papers = new Set([...PAPERS, ...data.prints.map((p) => p.paper).filter(Boolean)]);
  return createElement('datalist', { id: 'papers' }, [...papers].map((p) => createElement('option', { key: p, value: p })));
}

/** Places already typed for other prints. */
export function PlaceList() {
  const { data } = useApp();
  const places = new Set(data.prints.map((p) => p.kept_at).filter(Boolean));
  return createElement('datalist', { id: 'places' }, [...places].map((p) => createElement('option', { key: p, value: p })));
}

export const thumbnailUrl = (photo) => `/api/photos/${photo.id}/thumbnail?v=${photo.thumb_version}`;

/** Marks a form as having unsaved changes, so leaving it asks first. */
export function useDirty(key, isDirty) {
  const { dirty } = useApp();
  useEffect(() => {
    if (!isDirty) return;
    dirty.add(key);
    return () => dirty.delete(key);
  }, [dirty, key, isDirty]);
}

/** Loads a history list while it is on screen, and again after every change. */
export function useHistory(path, active) {
  const { data } = useApp();
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (active) api('GET', path).then(setItems, (error) => report(error, 'load'));
  }, [path, active, data]);
  return items;
}
