// A JSON reader/writer that round-trips Dubler's files byte for byte.
//
// Dubler (JUCE) writes 4-space indents, no trailing newline, and keeps floats as
// floats: "min": 0.0, not "min": 0. JSON.parse loses that distinction, so this
// parser remembers which numbers were written with a fraction or exponent, and
// the writer puts the ".0" back on those paths. It also keeps each number's exact
// text: JUCE writes 17 significant digits (1.1478312015533448) where JS would
// write the shortest form (…447) of the same double, and an unchanged number
// should come back out exactly as it went in.

export function parse(text) {
  const floats = new Set();
  const literals = new Map();
  let i = 0;
  const ws = () => {
    while (i < text.length && ' \t\r\n'.includes(text[i])) i++;
  };
  const err = (msg) => new Error(`JSON: ${msg} at offset ${i}`);
  const value = (path) => {
    ws();
    const c = text[i];
    if (c === '{') {
      i++;
      const out = {};
      ws();
      if (text[i] === '}') return i++, out;
      for (;;) {
        ws();
        if (text[i] !== '"') throw err('expected key');
        const key = string();
        ws();
        if (text[i++] !== ':') throw err('expected :');
        out[key] = value(path.concat(key));
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') return i++, out;
        throw err('expected , or }');
      }
    }
    if (c === '[') {
      i++;
      const out = [];
      ws();
      if (text[i] === ']') return i++, out;
      for (;;) {
        out.push(value(path.concat(out.length)));
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') return i++, out;
        throw err('expected , or ]');
      }
    }
    if (c === '"') return string();
    if (text.startsWith('true', i)) return (i += 4), true;
    if (text.startsWith('false', i)) return (i += 5), false;
    if (text.startsWith('null', i)) return (i += 4), null;
    const m = /^-?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i, i + 64));
    if (!m) throw err('unexpected character');
    i += m[0].length;
    if (m[1] || m[2]) floats.add(pathKey(path));
    literals.set(pathKey(path), m[0]);
    return Number(m[0]);
  };
  const string = () => {
    const start = i;
    i++;
    while (text[i] !== '"') {
      if (i >= text.length) throw err('unterminated string');
      i += text[i] === '\\' ? 2 : 1;
    }
    i++;
    return JSON.parse(text.slice(start, i));
  };
  const data = value([]);
  ws();
  if (i !== text.length) throw err('trailing data');
  return { data, floats, literals };
}

export const pathKey = (path) => path.join('\u0000');

// Write `data` the way Dubler does. `floats` is a Set of pathKey()s that must be
// written as floats even when they hold a whole number; `literals` maps pathKey()s
// to the number text that was read there, reused when the value is unchanged.
export function stringify(data, floats = new Set(), literals = new Map(), indent = '    ') {
  const out = (v, path, pad) => {
    if (v === null) return 'null';
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new Error(`cannot write ${v} at ${path.join('.')}`);
      const lit = literals.get(pathKey(path));
      if (lit !== undefined && Number(lit) === v) return lit;
      const s = String(v);
      return floats.has(pathKey(path)) && Number.isInteger(v) ? `${s}.0` : s;
    }
    if (typeof v !== 'object') return JSON.stringify(v);
    const inner = pad + indent;
    if (Array.isArray(v)) {
      if (!v.length) return '[]';
      return `[\n${v.map((x, n) => inner + out(x, path.concat(n), inner)).join(',\n')}\n${pad}]`;
    }
    const keys = Object.keys(v);
    if (!keys.length) return '{}';
    return `{\n${keys.map((k) => `${inner}${JSON.stringify(k)}: ${out(v[k], path.concat(k), inner)}`).join(',\n')}\n${pad}}`;
  };
  return out(data, [], '');
}
