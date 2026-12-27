import pako from 'pako';
import data from '../data/collection.json';
import history from '../data/history.json';
import { flatIds, state, getAcquired, getProgress, isFixedUnlocked, replaceAll } from './store.js';

const MAGIC = 'ISC1';

function pushVarint(out, value) {
  let rest = value;
  while (rest >= 0x80) {
    out.push((rest & 0x7f) | 0x80);
    rest = Math.floor(rest / 0x80);
  }
  out.push(rest);
}

function readVarint(bytes, start) {
  let value = 0;
  let shift = 0;
  let pos = start;
  for (;;) {
    if (pos >= bytes.length) throw new Error('备份码长度不足，可能已损坏');
    const byte = bytes[pos++];
    value += (byte & 0x7f) * 2 ** shift;
    if (!(byte & 0x80)) break;
    shift += 7;
    if (shift > 42) throw new Error('备份码包含异常数值，无法解析');
  }
  return [value, pos];
}

function toBase64Url(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const normalized = text.replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) throw new Error('备份码格式不正确');
  let padded = normalized;
  while (padded.length % 4 !== 0) padded += '=';
  let binary;
  try {
    binary = atob(padded);
  } catch {
    throw new Error('备份码格式不正确');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function encodeShare() {
  const body = [];
  for (const id of flatIds) {
    const acquired = getAcquired(id);
    const unlocked = state.unlocked[id] === 1 ? 1 : 0;
    const progress = getProgress(id);
    const hasProgress = progress !== null;
    body.push((acquired & 0x07) | (unlocked << 3) | (hasProgress ? 1 << 4 : 0));
    if (hasProgress) pushVarint(body, progress);
  }
  const compressed = pako.deflateRaw(new Uint8Array(body), { level: 9 });
  const full = new Uint8Array(1 + compressed.length);
  full[0] = data.dataVersion & 0xff;
  full.set(compressed, 1);
  return MAGIC + toBase64Url(full);
}

export function importShare(rawCode) {
  const code = (rawCode || '').replace(/\s+/g, '');
  if (!code) throw new Error('备份码为空');
  if (!code.startsWith(MAGIC)) throw new Error('不是有效的图鉴备份码');
  const bytes = fromBase64Url(code.slice(MAGIC.length));
  if (bytes.length < 2) throw new Error('备份码内容过短，无法解析');
  const version = bytes[0];
  let payload;
  try {
    payload = pako.inflateRaw(bytes.subarray(1));
  } catch {
    throw new Error('备份码内容损坏，无法解压');
  }

  const order = version === data.dataVersion ? flatIds : history[String(version)];
  if (!order) {
    throw new Error(
      `备份码的数据版本 v${version} 与当前数据 v${data.dataVersion} 不一致，且没有对应的历史数据，无法导入`,
    );
  }

  const states = new Map();
  let pos = 0;
  for (const id of order) {
    if (pos >= payload.length) throw new Error('备份码长度不足，可能已损坏');
    const byte = payload[pos++];
    const acquired = byte & 0x07;
    const unlocked = (byte >> 3) & 1;
    const hasProgress = (byte >> 4) & 1;
    if (acquired > 4) throw new Error('备份码包含无效的获得状态');
    let progress = null;
    if (hasProgress) {
      [progress, pos] = readVarint(payload, pos);
    }
    states.set(id, { unlocked: Boolean(unlocked), acquired, progress });
  }
  if (pos !== payload.length) throw new Error('备份码包含多余数据，可能来自不同版本');

  const current = new Set(flatIds);
  const next = { unlocked: {}, acquired: {}, progress: {}, fuzzy: { ...state.fuzzy } };
  let imported = 0;
  let dropped = 0;
  for (const [id, entry] of states) {
    if (!current.has(id)) {
      dropped++;
      continue;
    }
    imported++;
    const fixed = isFixedUnlocked(id);
    if (entry.acquired) {
      next.acquired[id] = entry.acquired;
      if (!fixed) next.unlocked[id] = 1;
    } else if (entry.unlocked && !fixed) {
      next.unlocked[id] = 1;
    }
    if (entry.progress !== null && !fixed && !next.unlocked[id] && !next.acquired[id]) {
      next.progress[id] = entry.progress;
    }
  }

  replaceAll(next);
  return { imported, dropped, version, migrated: version !== data.dataVersion };
}
