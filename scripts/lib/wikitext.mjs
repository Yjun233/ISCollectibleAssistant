// 解析 PRTS wikitext 的通用工具：模板查找、参数切分、文本清洗成展示片段。

const COMMENT_RE = /<!--[\s\S]*?-->/g;

export function stripComments(text) {
  return text.replace(COMMENT_RE, '');
}

/**
 * 从 start（指向 "{{"）开始，返回配对的模板结束位置（"}}"" 之后的下标）。
 * 无法配对时返回 -1。
 */
export function findTemplateEnd(text, start) {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '{') {
      let n = 0;
      while (text[i + n] === '{') n++;
      if (n >= 2) {
        depth += n;
        i += n;
        continue;
      }
      i++;
      continue;
    }
    if (ch === '}') {
      let n = 0;
      while (text[i + n] === '}') n++;
      depth -= n;
      i += n;
      if (depth <= 0) return i + depth;
      continue;
    }
    i++;
  }
  return -1;
}

/** 按顶层分隔符切分（忽略 {{...}} 与 [[...]] 内部的分隔符）。 */
export function splitTopLevel(str, sep = '|') {
  const parts = [];
  let buf = '';
  let i = 0;
  let tplDepth = 0;
  let linkDepth = 0;
  while (i < str.length) {
    if (str[i] === '{' && str[i + 1] === '{') {
      tplDepth++;
      buf += '{{';
      i += 2;
      continue;
    }
    if (str[i] === '}' && str[i + 1] === '}') {
      tplDepth--;
      buf += '}}';
      i += 2;
      continue;
    }
    if (str[i] === '[' && str[i + 1] === '[') {
      linkDepth++;
      buf += '[[';
      i += 2;
      continue;
    }
    if (str[i] === ']' && str[i + 1] === ']') {
      linkDepth--;
      buf += ']]';
      i += 2;
      continue;
    }
    if (str[i] === sep && tplDepth === 0 && linkDepth === 0) {
      parts.push(buf);
      buf = '';
      i++;
      continue;
    }
    buf += str[i];
    i++;
  }
  parts.push(buf);
  return parts;
}

/** 形如 `原文=无瑕花园` 的具名参数。 */
function isKeyedArg(arg) {
  const eq = arg.indexOf('=');
  if (eq <= 0) return false;
  const key = arg.slice(0, eq).trim();
  return /^[\w\u4e00-\u9fa5-]{1,12}$/.test(key);
}

function positionalArgs(args) {
  return args.filter((a) => !isKeyedArg(a));
}

const DROPPED_TEMPLATES = new Set(['mdi', 'popup', 'popup/range', '锚点', 'clear']);

const FIRST_ARG_TEMPLATES = new Set(['特殊机制', '修正', 'ruby', 'font', '字体', 'ruby/上标']);
const LAST_ARG_TEMPLATES = new Set(['color', '变动数值lite']);

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function cleanText(text) {
  return decodeEntities(text)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/'''/g, '')
    .replace(/''/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n');
}

function pushSegment(out, seg) {
  const last = out[out.length - 1];
  if (seg.fuzzy) {
    if (!seg.text) return;
    if (last && last.fuzzy) {
      last.text += seg.text;
      return;
    }
    out.push({ text: seg.text, fuzzy: true });
    return;
  }
  if (!seg.text) return;
  if (last && !last.fuzzy) last.text += seg.text;
  else out.push({ text: seg.text });
}

/**
 * 把 wikitext 片段清洗成展示片段：[{ text }, { text, fuzzy: true }]
 * 不认识的模板会被丢弃并记入 warnings。
 */
export function toSegments(raw, warnings = []) {
  const out = [];
  scan(raw || '', out, warnings);
  const cleaned = out.filter((segment) => segment.text.trim() !== '');
  if (!cleaned.length) return [];
  cleaned[0].text = cleaned[0].text.replace(/^\s+/, '');
  const last = cleaned[cleaned.length - 1];
  last.text = last.text.replace(/\s+$/, '');
  return cleaned.filter((segment) => segment.text.trim() !== '');
}

function scan(raw, out, warnings) {
  let text = '';
  let i = 0;
  const flush = () => {
    if (!text) return;
    const t = cleanText(text);
    text = '';
    pushSegment(out, { text: t });
  };

  while (i < raw.length) {
    if (raw.startsWith('{{', i)) {
      const end = findTemplateEnd(raw, i);
      if (end < 0) {
        text += raw[i];
        i++;
        continue;
      }
      const inner = raw.slice(i + 2, end - 2);
      i = end;
      flush();
      const parts = splitTopLevel(inner, '|');
      const name = parts[0].trim();
      const args = parts.slice(1);
      const pos = positionalArgs(args);

      if (name === '模糊') {
        if (pos.length) {
          const sub = [];
          scan(pos[0], sub, warnings);
          const content = sub.map((s) => s.text).join('');
          if (content.trim()) pushSegment(out, { text: content, fuzzy: true });
        }
        continue;
      }
      if (LAST_ARG_TEMPLATES.has(name)) {
        if (pos.length > 1) scan(pos[pos.length - 1], out, warnings);
        else if (pos.length === 1) scan(pos[0], out, warnings);
        continue;
      }
      if (FIRST_ARG_TEMPLATES.has(name)) {
        if (pos.length) scan(pos[0], out, warnings);
        continue;
      }
      if (DROPPED_TEMPLATES.has(name)) continue;
      if (name === '!') {
        text += '|';
        continue;
      }
      if (name.startsWith('File:') || name.startsWith('文件:') || name.startsWith('Image:')) continue;
      warnings.push(name);
      continue;
    }

    if (raw.startsWith('[[', i)) {
      const end = raw.indexOf(']]', i + 2);
      if (end < 0) {
        text += raw[i];
        i++;
        continue;
      }
      const inner = raw.slice(i + 2, end);
      i = end + 2;
      flush();
      const parts = splitTopLevel(inner, '|');
      const target = parts[0];
      if (/^(File|文件|Image|图像|分类|Category):/i.test(target)) continue;
      if (parts.length > 1) {
        scan(parts.slice(1).join('|'), out, warnings);
      } else {
        const plain = target.replace(/^:/, '').split('#')[0];
        if (plain) text += plain;
      }
      continue;
    }

    if (raw.startsWith('<br', i)) {
      const close = raw.indexOf('>', i);
      if (close > 0) {
        text += '\n';
        i = close + 1;
        continue;
      }
    }
    text += raw[i];
    i++;
  }
  flush();
}

/** 片段转纯文本，用于日志与校验。 */
export function segmentsToPlain(segments) {
  if (!segments) return '';
  return segments.map((s) => s.text).join('');
}
