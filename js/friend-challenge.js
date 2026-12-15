import { CONTENT_VERSION, contentById } from './content.js';
import { dailyKey } from './rules.js';

const GAME_URL = 'https://1b04519d-26e9-48e7-96ee-e0ae93f8bb76.starhermit.com/index.html';
const MAX_SCORE = 10_000_000;

export function readFriendChallenge(value) {
  if (typeof value !== 'string') return null;
  const parts = /^(\d{1,4})\.([a-z0-9-]{1,50})\.([1-9]\d{0,7})$/.exec(value);
  if (!parts || Number(parts[1]) !== CONTENT_VERSION) return null;
  const [, , id, score] = parts;
  const target = Number(score);
  if (target > MAX_SCORE) return null;
  if (id.startsWith('daily-')) {
    const day = id.slice(6);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const date = new Date(day + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || dailyKey(date) !== day) return null;
  }
  const item = contentById(id);
  return item && item.kind !== 'learn' ? { ...item, friendScore: target } : null;
}

export function friendChallengeLink(id, score) {
  const value = [CONTENT_VERSION, id, score].join('.');
  if (!readFriendChallenge(value)) return null;
  return GAME_URL + '#p.friend=' + value;
}
