import { Component, useState } from 'react';
import { dictionaries } from './i18n.js';
import { report, reportText, technical } from './problems.js';

const OUTCOMES = { notSaved: 'problemNotSaved', unknown: 'problemUnknown', savedNotShown: 'problemShown', load: 'problemLoad', export: 'problemExport', update: 'problemUpdate', crash: 'problemCrash' };

/** The clear message, what happened to the work, and the technical message to pass on. */
export function Problem({ problem, lang, onClose, onRetry }) {
  const words = dictionaries[lang];
  const [copied, setCopied] = useState(null);
  const { error, outcome } = problem;
  const item = error.row === undefined ? '' : `${words.photoNo.replace('{n}', error.row + 1)}${error.item?.trim() ? ` (${error.item.trim()})` : ''}: `;
  const message = item + (words.errors[error.code] ?? words.errors.app_error);
  const result = words[OUTCOMES[outcome]];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(reportText([message, result], problem));
      setCopied('copied');
    } catch {
      setCopied('copyFailed'); // the text can still be selected by hand
    }
  };

  return (
    <div className="problem" role="alert">
      <p>
        <strong>{message}</strong>
      </p>
      {result && <p>{result}</p>}
      <p className="muted">{words.problemDetails}</p>
      <pre>{technical(error)}</pre>
      <div className="actions">
        <button className="primary" onClick={copy}>{words.copyReport}</button>
        {onRetry && <button onClick={onRetry}>{words.retry}</button>}
        {onClose && <button onClick={onClose}>{words.close}</button>}
        {copied && <span>{words[copied]}</span>}
      </div>
    </div>
  );
}

/** A screen that fails while drawing would otherwise stay blank. */
export class Boundary extends Component {
  state = { problem: null };

  static getDerivedStateFromError(error) {
    return { problem: { error, outcome: 'crash', at: new Date() } };
  }

  componentDidCatch(error) {
    report(error, 'crash');
  }

  render() {
    if (!this.state.problem) return this.props.children;
    const lang = localStorage.getItem('lang') === 'en' ? 'en' : 'ro';
    return <Problem problem={this.state.problem} lang={lang} onRetry={() => window.location.reload()} />;
  }
}
