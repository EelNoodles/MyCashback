'use strict';

/**
 * Card levels (卡片等級) per card network, lowest to highest. The network
 * decides the level's name and its own set of perks, so a level is only valid
 * together with its network. Names follow what issuers in Taiwan print.
 */

const TIERS = {
  visa: [
    { key: 'classic', label: '普卡' },
    { key: 'gold', label: '金卡' },
    { key: 'platinum', label: '白金卡' },
    { key: 'signature', label: '御璽卡', match: ['signature'] },
    { key: 'infinite', label: '無限卡', match: ['infinite'] }
  ],
  mastercard: [
    { key: 'standard', label: '普卡' },
    { key: 'gold', label: '金卡' },
    { key: 'platinum', label: '白金卡' },
    { key: 'titanium', label: '鈦金卡', match: ['鈦金', 'titanium'] },
    { key: 'world', label: '世界卡', match: ['world'] },
    { key: 'world_elite', label: '世界之極卡', match: ['世界之極', 'world elite'] },
    { key: 'world_legend', label: '世界傳奇卡', match: ['世界傳奇', 'world legend'] }
  ],
  jcb: [
    { key: 'standard', label: '普卡' },
    { key: 'gold', label: '金卡' },
    { key: 'platinum', label: '白金卡' },
    { key: 'precious', label: '晶緻卡', match: ['晶緻', '晶致', 'precious'] },
    { key: 'eternity', label: '極緻卡', match: ['極緻', '極致', 'eternity'] }
  ],
  amex: [
    { key: 'green', label: '綠卡' },
    { key: 'gold', label: '金卡' },
    { key: 'platinum', label: '白金卡' },
    { key: 'centurion', label: '百夫長卡', match: ['百夫長', 'centurion'] }
  ],
  unionpay: [
    { key: 'classic', label: '普卡' },
    { key: 'gold', label: '金卡' },
    { key: 'platinum', label: '白金卡' },
    { key: 'diamond', label: '鑽石卡', match: ['鑽石', 'diamond'] }
  ]
};

const NETWORK_LABELS = { visa: 'VISA', mastercard: 'Mastercard', jcb: 'JCB', amex: 'AMEX', unionpay: '銀聯' };
const NETWORK_WORDS = {
  visa: ['visa'], mastercard: ['mastercard', 'master card', 'master', '萬事達'], jcb: ['jcb'],
  amex: ['amex', 'american express', '美國運通'], unionpay: ['unionpay', '銀聯']
};

const find = (network, tier) => (TIERS[network] || []).find((t) => t.key === tier) || null;

/** The tier key when it exists for that network, otherwise null. */
function normalizeTier(network, tier) {
  return find(network, tier) ? tier : null;
}

/** 「VISA 無限卡」, or null when no level is set. */
function tierLabel(network, tier) {
  const t = find(network, tier);
  return t ? `${NETWORK_LABELS[network]} ${t.label}` : null;
}

/**
 * Guess network + level from what the user already typed. Only names that
 * belong to a single network's level (無限卡, 極緻卡…) can supply the network;
 * 金卡 / 白金卡 need it to be known.
 */
function suggestTier({ name, aliases, network }) {
  const text = `${name || ''} ${aliases || ''}`.toLowerCase();
  const inText = Object.keys(NETWORK_WORDS).filter((n) => NETWORK_WORDS[n].some((w) => text.includes(w)));
  let nets = Object.keys(TIERS);
  if (TIERS[network]) nets = [network];
  else if (inText.length) nets = inText;
  const hits = [];
  for (const n of nets) {
    let best = null;
    for (const t of TIERS[n]) {
      const words = [t.label.toLowerCase(), ...(t.match || [])];
      // 「白金卡」 also contains 「金卡」: the longest matching word wins.
      const len = Math.max(0, ...words.filter((w) => text.includes(w)).map((w) => w.length));
      if (len && (!best || len >= best.len)) best = { len, network: n, tier: t.key };
    }
    if (best) hits.push(best);
  }
  if (hits.length !== 1) return null;
  const { network: n, tier } = hits[0];
  return { network: n, tier, label: tierLabel(n, tier) };
}

module.exports = { TIERS, NETWORK_LABELS, normalizeTier, tierLabel, suggestTier };
