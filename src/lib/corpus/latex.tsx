import React from 'react';

/**
 * The corpus writes LaTeX between \( … \) (inline) and \[ … \] (display). RemNote keeps LaTeX
 * as an element of a Rem's text, not as delimiters, and a plugin widget draws plain HTML. So a
 * text from the provider is cut here into words and formulas, and turned into either.
 */
export type TexPiece = { text: string } | { latex: string; block: boolean };

export function splitLatex(text: string): TexPiece[] {
  const out: TexPiece[] = [];
  const re = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ latex: (m[1] ?? m[2]).trim(), block: m[2] !== undefined });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export const hasLatex = (text: string) => /\\\(|\\\[/.test(text);

/** The text as RemNote rich text: words (bold when asked) and LaTeX elements. */
export function toRemRichText(text: string, bold = false): unknown[] {
  return splitLatex(text).map((piece) =>
    'latex' in piece
      ? { i: 'x', text: piece.latex, ...(piece.block ? { block: true } : {}) }
      : bold
      ? { i: 'm', b: true, text: piece.text }
      : piece.text
  );
}

const SYMBOLS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ',
  iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ',
  varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ',
  Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', nabla: '∇', partial: '∂', infty: '∞', times: '×', cdot: '·', pm: '±', mp: '∓', le: '≤', leq: '≤',
  ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', sim: '∼', propto: '∝', equiv: '≡', to: '→', rightarrow: '→', leftarrow: '←',
  degree: '°', circ: '°', prime: '′', ldots: '…', dots: '…', cdots: '⋯', sum: '∑', int: '∫', sqrt: '√', quad: ' ', qquad: '  ',
  sin: 'sin', cos: 'cos', tan: 'tan', log: 'log', ln: 'ln', exp: 'exp', max: 'max', min: 'min',
};
const UPRIGHT = new Set(['text', 'mathrm', 'textrm', 'operatorname', 'mathit', 'mathbf', 'textbf', 'bar', 'overline', 'hat', 'vec', 'dot']);

/**
 * A small LaTeX reader for a widget: sub- and superscripts, Greek letters, common signs,
 * fractions as a/b, roots. Enough for the symbols of captions and descriptions; whatever it
 * does not know is shown as written, without the backslash.
 */
function math(src: string): React.ReactNode[] {
  let i = 0;
  let key = 0;
  const group = (): string => {
    while (src[i] === ' ') i++;
    if (src[i] !== '{') return src[i] === '\\' ? `\\${word(++i)}` : src[i++] ?? '';
    let depth = 0;
    const start = i + 1;
    for (; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) return src.slice(start, i++);
    }
    return src.slice(start);
  };
  const word = (from: number): string => {
    let j = from;
    while (j < src.length && /[A-Za-z]/.test(src[j])) j++;
    i = j === from ? from + 1 : j;
    return src.slice(from, i);
  };
  const out: React.ReactNode[] = [];
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      const name = word(i + 1);
      if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
        const a = group();
        const b = group();
        out.push(<span key={key++}>{math(a)}/{math(b)}</span>);
      } else if (name === 'sqrt') {
        out.push(<span key={key++}>√({math(group())})</span>);
      } else if (UPRIGHT.has(name)) {
        out.push(<span key={key++} style={{ fontStyle: name === 'mathit' ? 'italic' : 'normal', fontWeight: /bf$/.test(name) ? 700 : undefined, textDecoration: name === 'bar' || name === 'overline' ? 'overline' : undefined }}>{math(group())}</span>);
      } else if (name === 'left' || name === 'right' || name === 'displaystyle' || name === 'limits') {
        // sizing only
      } else if (name === ',' || name === ';' || name === ':' || name === ' ' || name === '!') {
        out.push(name === '!' ? '' : ' ');
      } else {
        out.push(<span key={key++} style={{ fontStyle: 'normal' }}>{SYMBOLS[name] ?? name}</span>);
      }
    } else if (ch === '_' || ch === '^') {
      i++;
      const inner = math(group());
      out.push(ch === '_' ? <sub key={key++}>{inner}</sub> : <sup key={key++}>{inner}</sup>);
    } else if (ch === '{' ) {
      out.push(<span key={key++}>{math(group())}</span>);
    } else if (ch === '}' || ch === '~') {
      i++;
      if (ch === '~') out.push(' ');
    } else {
      let j = i;
      while (j < src.length && !/[\\_^{}~]/.test(src[j])) j++;
      const run = src.slice(i, j);
      i = j;
      // Letters in italics, digits and signs upright, as in print.
      run.split(/([A-Za-z]+)/).forEach((part) => part && out.push(/^[A-Za-z]+$/.test(part) ? <i key={key++}>{part}</i> : <span key={key++} style={{ fontStyle: 'normal' }}>{part.replace(/-/g, '−')}</span>));
    }
  }
  return out;
}

/** A text from the provider, its formulas drawn. */
export function Tex({ text }: { text?: string | null }) {
  if (!text) return null;
  if (!hasLatex(text)) return <>{text}</>;
  return (
    <>
      {splitLatex(text).map((piece, n) =>
        'latex' in piece ? (
          <span key={n} style={{ fontFamily: '"Latin Modern Math", "STIX Two Math", "Cambria Math", "Times New Roman", serif', fontSize: '1.05em', whiteSpace: 'nowrap' }}>
            {math(piece.latex)}
          </span>
        ) : (
          <React.Fragment key={n}>{piece.text}</React.Fragment>
        )
      )}
    </>
  );
}

/** For a tooltip or another plain place: the formulas without their delimiters. */
export const plainLatex = (text: string) => splitLatex(text).map((p) => ('latex' in p ? p.latex : p.text)).join('');
