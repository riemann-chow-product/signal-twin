'use strict';

const DEFAULT_DENYLIST = [
  /^\[removed\]$/i,
  /^\[dead\]$/i,
  /^(show|ask|tell) hn:/i,
  /^(sponsored|advertisement|广告|推广)/i,
];

/** Normalize whitespace, repair split words and truncate on a word boundary. */
function cleanTitle(raw, maxLength = 60) {
  let title = String(raw || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\u00a0\u200b\u200e\u200f\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '$1')
    .trim();

  // Repair "Ag entic AI" style fragments from truncated RSS titles. Acronyms
  // like "AI model" are left alone (the first token is all uppercase).
  title = title.replace(/\b([A-Za-z]{1,2}) ([a-z]{3,})\b/g, (match, first, rest) => {
    if (/^[a-z]$/.test(first)) return match;
    if (first === first.toUpperCase()) return match;
    return `${first}${rest}`;
  });

  // Drop a trailing separator with a broken fragment ("... | Ag entic").
  title = title.replace(/\s*[|｜—–-]\s*[A-Za-z]{1,4}\s*$/, '').trim();
  title = title.replace(/[，,、；;]{2,}/g, '，').replace(/\s*\|\s*/g, ' | ');

  if (title.length <= maxLength) return title;
  const head = title.slice(0, maxLength - 1);
  const boundary = Math.max(head.lastIndexOf(' '), head.lastIndexOf('，'), head.lastIndexOf('。'));
  const cut = boundary > maxLength * 0.6 ? head.slice(0, boundary) : head;
  return `${cut.trimEnd()}…`;
}

function isLowQualityTitle(title) {
  if (title.length < 8) return true;
  if (DEFAULT_DENYLIST.some((pattern) => pattern.test(title))) return true;
  return false;
}

/** Keep only scorable, distinct, non-junk signals before planning. */
function filterSignals(signals, config) {
  const minScore = Number(config.research?.minSignalScore ?? 0.2);
  const extraDenylist = (config.research?.titleDenylist || [])
    .map((pattern) => {
      try { return new RegExp(pattern, 'i'); } catch (error) { return null; }
    })
    .filter(Boolean);
  const seen = new Set();
  const result = [];

  for (const signal of Array.isArray(signals) ? signals : []) {
    const score = Number(signal.twinScore ?? 0.5);
    if (!Number.isFinite(score) || score < minScore) continue;
    const title = cleanTitle(signal.title);
    if (isLowQualityTitle(title)) continue;
    if (extraDenylist.some((pattern) => pattern.test(title))) continue;
    const key = title.toLowerCase().replace(/[\s\W_]/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ ...signal, title, twinScore: score });
  }
  return result;
}

module.exports = { cleanTitle, filterSignals, isLowQualityTitle };
