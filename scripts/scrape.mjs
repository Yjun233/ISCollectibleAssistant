import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  toSegments,
  stripComments,
  findTemplateEnd,
  splitTopLevel,
  segmentsToPlain,
  referenceVisibleText,
} from './lib/wikitext.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.join(__dirname, '..', 'src', 'data', 'collection.json');
const HISTORY_PATH = path.join(__dirname, '..', 'src', 'data', 'history.json');
const ID_MAP_PATH = path.join(__dirname, 'id-map.json');

const API = 'https://prts.wiki/api.php';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const RARITY_RELIC = { 0: '低', 1: '中', 2: '高' };
const RARITY_TOTEM = { NORMAL: '低', RARE: '中', SUPER_RARE: '高' };
const COIN_TYPES = new Set(['衡钱', '花钱', '厉钱']);
const COIN_DIRECTION_BY_CODE = {
  rogue_5_copper_E_19: '左',
  rogue_5_copper_E_20: '右',
  rogue_5_copper_E_21: '上',
  rogue_5_copper_E_22: '下',
};

const NAV_SECTIONS = new Set([
  '收藏品导航',
  '密文板导航',
  '密文板分类索引',
  '零件清单',
  '思绪导航',
  '通宝目录',
  '币制',
  '品相',
  '筹谋机制',
  '通宝稀有度',
  '通宝交换规则',
  '零件交换规则',
  '图标差异',
  '参考资料',
]);

const THEMES = [
  {
    id: 'is1',
    name: '傀影与猩红孤钻',
    main: { page: '傀影与猩红孤钻/长生者宝盒', count: 245, multi: 0 },
  },
  {
    id: 'is2',
    name: '水月与深蓝之树',
    main: { page: '水月与深蓝之树/生物制品陈设', count: 262, multi: 0 },
  },
  {
    id: 'is3',
    name: '探索者的银凇止境',
    main: { page: '探索者的银凇止境/仪式用品索引', count: 263, multi: 18 },
    extra: {
      id: 'totem',
      name: '密文板',
      page: '探索者的银凇止境/密文板研究',
      template: ':探索者的银凇止境/密文板',
      count: 43,
      excludedSections: ['修辞'],
    },
  },
  {
    id: 'is4',
    name: '萨卡兹的无终奇语',
    main: { page: '萨卡兹的无终奇语/想象实体图鉴', count: 296, multi: 20 },
    extra: {
      id: 'fragment',
      name: '思绪',
      page: '萨卡兹的无终奇语/佚散思维辑录',
      template: ':萨卡兹的无终奇语/思绪',
      count: 54,
    },
  },
  {
    id: 'is5',
    name: '岁的界园志异',
    main: { page: '岁的界园志异/珍玩集册', count: 294, multi: 15 },
    extra: {
      id: 'copper',
      name: '通宝',
      page: '岁的界园志异/藏钱木盒',
      template: ':岁的界园志异/通宝',
      count: 106,
    },
  },
  {
    id: 'is6',
    name: '沉沦者的黑流树海',
    main: { page: '沉沦者的黑流树海/拟造物质编目', count: 251, multi: 13 },
    extra: {
      id: 'scrap',
      name: '零件',
      page: '沉沦者的黑流树海/引擎配件目录',
      template: ':沉沦者的黑流树海/零件',
      count: 44,
    },
  },
];

const EXPECTED_TOTAL = THEMES.reduce(
  (sum, theme) => sum + theme.main.count + (theme.extra ? theme.extra.count : 0),
  0,
);
const RELIC_TEMPLATE = '收藏品';
const BADGE_TEMPLATE = '模板:收藏品/角标';
/** 数据结构版本：新增字段时递增，用于让旧备份码走历史顺序映射。 */
const SCHEMA_VERSION = 2;

function fail(message) {
  throw new Error(`[抓取失败] ${message}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelay() {
  return 5000 + Math.floor(Math.random() * 3000);
}

function parseArgs(argv) {
  const options = { cache: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--cache') options.cache = argv[i + 1];
  }
  return options;
}

let lastRequestAt = 0;

async function fetchWikitext(page, cacheDir) {
  if (cacheDir) {
    const file = path.join(cacheDir, `${page.replace(/[\\/:]/g, '__')}.json`);
    if (fs.existsSync(file)) {
      console.log(`  读取缓存 ${page}`);
      return fs.readFileSync(file, 'utf8');
    }
    const text = await fetchFromApi(page);
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(file, text, 'utf8');
    return text;
  }
  return fetchFromApi(page);
}

async function fetchFromApi(page) {
  const url = `${API}?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json&formatversion=2`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const wait = randomDelay() - (Date.now() - lastRequestAt);
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    console.log(`  请求 ${page}（第 ${attempt} 次）`);
    let response;
    try {
      response = await fetch(url, {
        headers: {
          'User-Agent': UA,
          Accept: 'application/json',
          'Accept-Language': 'zh-CN,zh;q=0.9',
        },
      });
    } catch (error) {
      console.warn(`  网络错误：${error.message}`);
      await sleep(10000);
      continue;
    }
    if (!response.ok) {
      console.warn(`  HTTP ${response.status}`);
      await sleep(10000);
      continue;
    }
    const json = await response.json();
    if (json.error) {
      fail(`页面「${page}」不存在或无法解析：${json.error.info || json.error.code}`);
    }
    return json.parse.wikitext;
  }
  fail(`页面「${page}」连续 3 次请求失败，请稍后重试`);
}

/** 找出二级标题（`== 标题 ==`），返回 [{ pos, title }]。 */
function findSections(text) {
  const sections = [];
  const re = /^==(?!=)[ \t]*([^=\n]+?)[ \t]*==[ \t]*$/gm;
  let match;
  while ((match = re.exec(text))) {
    sections.push({ pos: match.index, title: cleanHeading(match[1]) });
  }
  return sections;
}

function cleanHeading(raw) {
  const segments = toSegments(raw, []);
  return segmentsToPlain(segments).trim();
}

function normalizeSectionTitle(title) {
  return title
    .replace(/^(?:No\.|编号\.)\s*[\dPCS\-–—?]+[ \t]+/, '')
    .replace(/^PCS\?\s*/, '')
    .replace(/^[?？\s]+/, '')
    .trim();
}

function sectionAt(sections, pos) {
  let current = '';
  for (const section of sections) {
    if (section.pos <= pos) current = section.title;
    else break;
  }
  return current;
}

/**
 * 遍历指定名称的模板调用，产出 { params, category }。
 * params 为按出现顺序保存的键值对数组，重复键取第一个非空值。
 */
function* iterateCards(text, templateName) {
  const sections = findSections(text);
  let i = 0;
  while (i < text.length) {
    const start = text.indexOf('{{', i);
    if (start < 0) break;
    const end = findTemplateEnd(text, start);
    if (end < 0) fail('模板未闭合，页面结构可能已变化');
    const inner = text.slice(start + 2, end - 2);
    const parts = splitTopLevel(inner, '|');
    const name = parts[0].trim();
    if (name === templateName) {
      const params = {};
      for (const part of parts.slice(1)) {
        const eq = part.indexOf('=');
        if (eq <= 0) continue;
        const key = part.slice(0, eq).trim();
        const value = part.slice(eq + 1).trim();
        if (!(key in params) || (!params[key] && value)) params[key] = value;
      }
      yield {
        params,
        category: normalizeSectionTitle(sectionAt(sections, start)),
        position: start,
      };
    }
    i = end;
  }
}

function mergeSegmentLists(lists) {
  const merged = [];
  for (const list of lists) {
    for (const segment of list) {
      const last = merged[merged.length - 1];
      if (last && !last.fuzzy && !segment.fuzzy) last.text += `\n${segment.text}`;
      else merged.push({ ...segment });
    }
  }
  const result = merged.filter((segment) => segment.text.trim() !== '');
  if (result.length) {
    result[0].text = result[0].text.replace(/^\s+/, '');
    const last = result[result.length - 1];
    last.text = last.text.replace(/\s+$/, '');
  }
  return result.filter((segment) => segment.text.trim() !== '');
}

function acquireSegments(params, warnings, where) {
  const values = [];
  if (params['获取']) values.push(params['获取']);
  if (params['获取方式']) values.push(params['获取方式']);
  const numbered = Object.keys(params)
    .filter((key) => /^获取条件\d*$/.test(key))
    .sort((a, b) => (parseInt(a.replace(/\D/g, ''), 10) || 0) - (parseInt(b.replace(/\D/g, ''), 10) || 0));
  for (const key of numbered) values.push(params[key]);
  return mergeSegmentLists(values.map((value) => segmentsFor(value, warnings, `${where} 获取方式`)));
}

/** 可见文字统计用的字符集：中日韩文字、全角标点与中文常用符号。 */
const VISIBLE_CHAR_RE = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef\u2014\u2018-\u201d\u2026\u00b7]/;

function countVisibleChars(text) {
  const map = new Map();
  for (const ch of text) {
    if (!VISIBLE_CHAR_RE.test(ch)) continue;
    map.set(ch, (map.get(ch) || 0) + 1);
  }
  return map;
}

/** 清洗后若比 wikitext 少字（例如正文里的中文尖括号被当成标签清掉）就报错。 */
function verifyVisibleText(raw, segments, where) {
  const expected = countVisibleChars(referenceVisibleText(raw || ''));
  if (!expected.size) return;
  const actual = countVisibleChars(segmentsToPlain(segments));
  const missing = [];
  for (const [ch, count] of expected) {
    const lost = count - (actual.get(ch) || 0);
    if (lost > 0) missing.push(`${ch}×${lost}`);
  }
  if (missing.length) fail(`${where} 清洗后丢失可见文字：${missing.join(' ')}`);
}

function segmentsFor(raw, warnings, where) {
  const segments = toSegments(raw, warnings);
  verifyVisibleText(raw, segments, where);
  return segments;
}

function requireParam(params, key, where) {
  const value = (params[key] || '').trim();
  if (!value) fail(`${where} 缺少模板参数「${key}」`);
  return value;
}

/** 解析 模板:收藏品/角标 的 #switch：key → 右上角角标的提示文字。 */
function parseBadgeMap(text) {
  const marks = [];
  const re = /^\|([A-Za-z0-9_]+)[ \t]*=/gm;
  let match;
  while ((match = re.exec(text))) {
    marks.push({ key: match[1], index: match.index, bodyStart: match.index + match[0].length });
  }
  const map = {};
  for (let i = 0; i < marks.length; i += 1) {
    const bodyEnd = i + 1 < marks.length ? marks[i + 1].index : text.length;
    const label = badgeLabelFromBody(text.slice(marks[i].bodyStart, bodyEnd));
    if (label) map[marks[i].key] = label;
  }
  return map;
}

function badgeLabelFromBody(body) {
  const tip = /data-trigger="[^"]*"[^>]*>([\s\S]*?)<\/span>/.exec(body);
  return segmentsToPlain(toSegments(tip ? tip[1] : body, [])).trim();
}

/** 页面内的 {{#vardefine: key|<span ...>文字</span>}} 角标定义。 */
function parseVardefines(text) {
  const map = {};
  const re = /\{\{#vardefine:\s*([A-Za-z0-9_]+)\s*\|/g;
  let match;
  while ((match = re.exec(text))) {
    const end = findTemplateEnd(text, match.index);
    if (end < 0) continue;
    const body = text.slice(match.index + match[0].length, end - 2);
    const label = badgeLabelFromBody(body);
    if (label) map[match[1]] = label;
  }
  return map;
}

/** 收集物角标 key → 可读文字列表。 */
function badgeLabels(params, badgeMap, where) {
  const raw = (params['角标'] || '').trim();
  if (!raw) return [];
  const keys = [];
  const re = /\{\{\s*(?:收藏品\/角标\s*\||#var:)\s*([^|}]+?)\s*\}\}/g;
  let match;
  while ((match = re.exec(raw))) keys.push(match[1].trim());
  if (!keys.length) {
    for (const part of raw.split(/[,，、;；\s]+/)) if (part.trim()) keys.push(part.trim());
  }
  const labels = [];
  for (const key of keys) {
    const label = badgeMap[key];
    if (!label) fail(`${where} 的角标「${key}」在 ${BADGE_TEMPLATE} 中不存在`);
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}

/** 效果与角标：只读展示信息。 */
function extraFields(params, warnings, badgeMap, where) {
  return {
    effect: segmentsFor(params['效果'] || '', warnings, `${where} 效果`),
    tags: badgeLabels(params, badgeMap, where),
  };
}

function buildRelic(card, warnings, badgeMap, where) {
  const id = requireParam(card.params, 'iconId', where);
  const name = requireParam(card.params, '名称', where);
  const rarityRaw = requireParam(card.params, '稀有度', where);
  if (!(rarityRaw in RARITY_RELIC)) fail(`${where} 稀有度取值异常：${rarityRaw}`);
  const noNumber = (card.params['nono'] || '').trim() === 'true';
  const seqRaw = (card.params['ID'] || '').trim();
  const label = `${where}「${name}」`;
  return {
    id,
    seq: noNumber || !seqRaw ? null : `No.${seqRaw}`,
    name,
    rarity: RARITY_RELIC[rarityRaw],
    ...extraFields(card.params, warnings, badgeMap, label),
    unlock: segmentsFor(card.params['条件'] || '', warnings, `${label} 解锁条件`),
    acquire: acquireSegments(card.params, warnings, label),
  };
}

function buildTotem(card, warnings, idMap, badgeMap) {
  const name = requireParam(card.params, '名称', '密文板');
  const rarityRaw = requireParam(card.params, '稀有度', '密文板');
  if (!(rarityRaw in RARITY_TOTEM)) fail(`密文板「${name}」稀有度取值异常：${rarityRaw}`);
  const id = idMap.totem[name];
  if (!id) fail(`密文板「${name}」在解包 id 映射中不存在`);
  return {
    id,
    seq: null,
    name,
    rarity: RARITY_TOTEM[rarityRaw],
    ...extraFields(card.params, warnings, badgeMap, `密文板「${name}」`),
    unlock: segmentsFor(card.params['条件'] || '', warnings, `密文板「${name}」 解锁条件`),
    acquire: acquireSegments(card.params, warnings, `密文板「${name}」`),
  };
}

function buildFragment(card, warnings, idMap, badgeMap) {
  const name = requireParam(card.params, '名称', '思绪');
  const rarityRaw = requireParam(card.params, '稀有度', '思绪');
  const star = parseInt(rarityRaw, 10);
  if (!(star >= 1 && star <= 4)) fail(`思绪「${name}」稀有度取值异常：${rarityRaw}`);
  const id = idMap.fragment[name];
  if (!id) fail(`思绪「${name}」在解包 id 映射中不存在`);
  return {
    id,
    seq: null,
    name,
    rarity: `★${star}`,
    ...extraFields(card.params, warnings, badgeMap, `思绪「${name}」`),
    unlock: segmentsFor(card.params['条件'] || '', warnings, `思绪「${name}」 解锁条件`),
    acquire: acquireSegments(card.params, warnings, `思绪「${name}」`),
  };
}

function coinDisplayName(card) {
  const name = requireParam(card.params, '名称', '通宝');
  if (name !== '捕风') return name;
  const id = (card.params['ID'] || '').trim();
  const effect = card.params['效果'] || '';
  const directions = ['左', '右', '上', '下'];
  const hit = directions.filter((dir) => effect.includes(`朝${dir}`));
  let direction = hit.length === 1 ? hit[0] : null;
  if (!direction) direction = COIN_DIRECTION_BY_CODE[id] || null;
  if (!direction) fail(`通宝「捕风」（${id}）无法判断方位`);
  return `捕风·${direction}`;
}

function buildCopper(card, warnings, badgeMap) {
  const id = requireParam(card.params, 'ID', '通宝');
  const name = coinDisplayName(card);
  const coinType = requireParam(card.params, '币制', `通宝「${name}」`);
  if (!COIN_TYPES.has(coinType)) fail(`通宝「${name}」币制取值异常：${coinType}`);
  return {
    id,
    seq: null,
    name,
    rarity: coinType,
    ...extraFields(card.params, warnings, badgeMap, `通宝「${name}」`),
    unlock: segmentsFor(card.params['条件'] || '', warnings, `通宝「${name}」 解锁条件`),
    acquire: acquireSegments(card.params, warnings, `通宝「${name}」`),
  };
}

function buildScrap(card, warnings, badgeMap) {
  const id = requireParam(card.params, 'ID', '零件');
  const name = requireParam(card.params, '名称', '零件');
  const rarityRaw = requireParam(card.params, '稀有度', `零件「${name}」`);
  if (!(rarityRaw in RARITY_RELIC)) fail(`零件「${name}」稀有度取值异常：${rarityRaw}`);
  return {
    id,
    seq: null,
    name,
    rarity: RARITY_RELIC[rarityRaw],
    ...extraFields(card.params, warnings, badgeMap, `零件「${name}」`),
    unlock: segmentsFor(card.params['条件'] || '', warnings, `零件「${name}」 解锁条件`),
    acquire: acquireSegments(card.params, warnings, `零件「${name}」`),
  };
}

function collectGroups(cards, build, where, excludedSections = []) {
  const groups = [];
  const seen = new Set();
  for (const card of cards) {
    if (excludedSections.includes(card.category)) continue;
    if (!card.category) fail(`${where} 存在不属于任何分类板块的条目`);
    if (NAV_SECTIONS.has(card.category)) {
      fail(`${where} 的「${card.category}」小节中出现了条目，页面结构可能已变化`);
    }
    const item = build(card);
    if (seen.has(item.id)) fail(`${where} 出现重复 id：${item.id}`);
    seen.add(item.id);
    let group = groups.find((g) => g.name === card.category);
    if (!group) {
      group = { name: card.category, multi: card.category === '多元奇物', items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

function loadIdMap() {
  if (!fs.existsSync(ID_MAP_PATH)) fail(`缺少 id 映射文件 ${ID_MAP_PATH}`);
  return JSON.parse(fs.readFileSync(ID_MAP_PATH, 'utf8'));
}

function flattenItems(themes) {
  const ids = [];
  for (const theme of themes) {
    for (const category of theme.categories) {
      for (const group of category.groups) {
        for (const item of group.items) ids.push(item.id);
      }
    }
  }
  return ids;
}

function hashItems(themes) {
  const hash = crypto.createHash('sha1');
  for (const theme of themes) {
    for (const category of theme.categories) {
      hash.update(`${theme.id}|${category.id}|${category.rarityLabel}\n`);
      for (const group of category.groups) {
        hash.update(`#${group.name}|${group.multi}\n`);
        for (const item of group.items) hash.update(`${JSON.stringify(item)}\n`);
      }
    }
  }
  return hash.digest('hex').slice(0, 10);
}

function loadJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function countItems(category) {
  let total = 0;
  for (const group of category.groups) total += group.items.length;
  return total;
}

function serialize(data) {
  const themes = data.themes
    .map((theme) => {
      const categories = theme.categories
        .map((category) => {
          const groups = category.groups
            .map((group) => {
              const items = group.items.map((item) => `              ${JSON.stringify(item)}`).join(',\n');
              return [
                '            {',
                `              "name": ${JSON.stringify(group.name)},`,
                `              "multi": ${group.multi},`,
                '              "items": [',
                items,
                '              ]',
                '            }',
              ].join('\n');
            })
            .join(',\n');
          return [
            '        {',
            `          "id": ${JSON.stringify(category.id)},`,
            `          "name": ${JSON.stringify(category.name)},`,
            `          "rarityLabel": ${JSON.stringify(category.rarityLabel)},`,
            '          "groups": [',
            groups,
            '          ]',
            '        }',
          ].join('\n');
        })
        .join(',\n');
      return [
        '    {',
        `      "id": ${JSON.stringify(theme.id)},`,
        `      "name": ${JSON.stringify(theme.name)},`,
        '      "categories": [',
        categories,
        '      ]',
        '    }',
      ].join('\n');
    })
    .join(',\n');

  return [
    '{',
    `  "version": ${JSON.stringify(data.version)},`,
    `  "schemaVersion": ${data.schemaVersion},`,
    `  "dataVersion": ${data.dataVersion},`,
    `  "generatedAt": ${JSON.stringify(data.generatedAt)},`,
    '  "themes": [',
    themes,
    '  ]',
    '}',
    '',
  ].join('\n');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const idMap = loadIdMap();
  const warnings = [];
  const themes = [];

  console.log('开始抓取 PRTS 页面');
  const badgeMap = parseBadgeMap(stripComments(await fetchWikitext(BADGE_TEMPLATE, options.cache)));
  const badgeKeys = Object.keys(badgeMap).length;
  if (badgeKeys < 5) fail(`${BADGE_TEMPLATE} 只解析出 ${badgeKeys} 个角标，页面结构可能已变化`);
  console.log(`角标映射 ${badgeKeys} 项`);

  for (const theme of THEMES) {
    console.log(`\n主题：${theme.name}`);
    const mainText = stripComments(await fetchWikitext(theme.main.page, options.cache));
    const mainCards = [...iterateCards(mainText, RELIC_TEMPLATE)];
    const mainBadges = { ...badgeMap, ...parseVardefines(mainText) };
    const groups = collectGroups(
      mainCards,
      (card) => buildRelic(card, warnings, mainBadges, theme.main.page),
      theme.main.page,
    );
    const mainTotal = groups.reduce((sum, group) => sum + group.items.length, 0);
    if (mainTotal !== theme.main.count) {
      fail(`${theme.name} 收藏品条目数 ${mainTotal}，预期 ${theme.main.count}`);
    }
    const multiCount = groups
      .filter((group) => group.name === '多元奇物')
      .reduce((sum, group) => sum + group.items.length, 0);
    if (multiCount !== theme.main.multi) {
      fail(`${theme.name} 多元奇物条目数 ${multiCount}，预期 ${theme.main.multi}`);
    }

    const categories = [
      { id: 'relic', name: '收藏品', rarityLabel: '稀有度', groups },
    ];

    if (theme.extra) {
      const extra = theme.extra;
      const extraText = stripComments(await fetchWikitext(extra.page, options.cache));
      const cards = [...iterateCards(extraText, extra.template)];
      const extraBadges = { ...badgeMap, ...parseVardefines(extraText) };
      const build = {
        totem: (card) => buildTotem(card, warnings, idMap, extraBadges),
        fragment: (card) => buildFragment(card, warnings, idMap, extraBadges),
        copper: (card) => buildCopper(card, warnings, extraBadges),
        scrap: (card) => buildScrap(card, warnings, extraBadges),
      }[extra.id];
      if (!build) fail(`未知的专属收集物类型：${extra.id}`);
      const extraGroups = collectGroups(cards, build, extra.page, extra.excludedSections || []);
      const total = extraGroups.reduce((sum, group) => sum + group.items.length, 0);
      if (total !== extra.count) fail(`${extra.name}条目数 ${total}，预期 ${extra.count}`);
      categories.push({
        id: extra.id,
        name: extra.name,
        rarityLabel: extra.id === 'copper' ? '币制' : '稀有度',
        groups: extraGroups,
      });
      console.log(`  ${extra.name} ${total} 条`);
    }

    console.log(`  收藏品 ${mainTotal} 条`);
    themes.push({ id: theme.id, name: theme.name, categories });
  }

  const ids = flattenItems(themes);
  const idSet = new Set();
  for (const id of ids) {
    if (idSet.has(id)) fail(`id 全局重复：${id}`);
    idSet.add(id);
  }
  if (ids.length !== EXPECTED_TOTAL) fail(`条目总数 ${ids.length}，预期 ${EXPECTED_TOTAL}`);

  const multiItems = themes.flatMap((theme) =>
    theme.categories.flatMap((category) => category.groups.filter((group) => group.multi).flatMap((group) => group.items)),
  );
  const tierCount = (item) => segmentsToPlain(item.effect).split('\n').filter((line) => line.trim()).length;
  const badTiers = multiItems.filter((item) => tierCount(item) !== 4);
  if (badTiers.length) {
    fail(`多元奇物效果不是四档：${badTiers.slice(0, 3).map((item) => item.name).join('、')} 等 ${badTiers.length} 条`);
  }

  const previous = loadJson(DATA_PATH, null);
  const history = loadJson(HISTORY_PATH, {});
  const previousIds = previous ? flattenItems(previous.themes) : null;
  const orderChanged = !previousIds || previousIds.length !== ids.length || previousIds.some((id, i) => id !== ids[i]);
  const schemaChanged = !previous || previous.schemaVersion !== SCHEMA_VERSION;

  let dataVersion = previous ? previous.dataVersion || 1 : 1;
  if (previous && previousIds && (orderChanged || schemaChanged)) {
    history[String(dataVersion)] = previousIds;
    dataVersion += 1;
  }

  const data = {
    version: hashItems(themes),
    schemaVersion: SCHEMA_VERSION,
    dataVersion,
    generatedAt: new Date().toISOString(),
    themes,
  };

  fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
  fs.writeFileSync(DATA_PATH, serialize(data), 'utf8');

  const historyKeys = Object.keys(history).sort((a, b) => Number(b) - Number(a));
  const trimmedHistory = {};
  for (const key of historyKeys.slice(0, 30)) trimmedHistory[key] = history[key];
  fs.writeFileSync(HISTORY_PATH, `${JSON.stringify(trimmedHistory, null, 2)}\n`, 'utf8');

  if (warnings.length) {
    const unique = [...new Set(warnings)];
    console.log(`\n未处理的模板（已丢弃）：${unique.join(', ')}`);
  }
  const dup = ids.length - new Set(ids).size;
  console.log(`\n完成：${ids.length} 条，id 唯一（重复 ${dup}），version=${data.version}，dataVersion=${dataVersion}`);
  console.log(`未解锁条件为空的条目：${countEmpty(themes, 'unlock')}，获取方式为空的条目：${countEmpty(themes, 'acquire')}`);
  const tagged = themes.flatMap((theme) =>
    theme.categories.flatMap((category) => category.groups.flatMap((group) => group.items)),
  ).filter((item) => item.tags.length);
  console.log(`带角标的条目：${tagged.length}，多元奇物四档效果校验通过：${multiItems.length}`);
}

function countEmpty(themes, field) {
  let count = 0;
  for (const theme of themes) {
    for (const category of theme.categories) {
      for (const group of category.groups) {
        for (const item of group.items) if (!item[field].length) count++;
      }
    }
  }
  return count;
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
