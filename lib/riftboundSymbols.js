/**
 * Riftbound card symbol mappings and rendering utilities
 */

const RIFTBOUND_SYMBOLS = {
  // Energy symbols (0-5)
  ':rb_energy_0:': { label: 'E0', class: 'rb-energy rb-energy-0', unicode: '⓪' },
  ':rb_energy_1:': { label: 'E1', class: 'rb-energy rb-energy-1', unicode: '①' },
  ':rb_energy_2:': { label: 'E2', class: 'rb-energy rb-energy-2', unicode: '②' },
  ':rb_energy_3:': { label: 'E3', class: 'rb-energy rb-energy-3', unicode: '③' },
  ':rb_energy_4:': { label: 'E4', class: 'rb-energy rb-energy-4', unicode: '④' },
  ':rb_energy_5:': { label: 'E5', class: 'rb-energy rb-energy-5', unicode: '⑤' },

  // Rune symbols
  ':rb_rune_rainbow:': { label: 'Rune', class: 'rb-rune rb-rune-rainbow', unicode: '◇' },
  ':rb_rune_fury:': { label: 'Fury', class: 'rb-rune rb-rune-fury', unicode: '⚡' },
  ':rb_rune_mind:': { label: 'Mind', class: 'rb-rune rb-rune-mind', unicode: '🧠' },
  ':rb_rune_order:': { label: 'Order', class: 'rb-rune rb-rune-order', unicode: '⚖' },
  ':rb_rune_chaos:': { label: 'Chaos', class: 'rb-rune rb-rune-chaos', unicode: '⚛' },
  ':rb_rune_calm:': { label: 'Calm', class: 'rb-rune rb-rune-calm', unicode: '☮' },
  ':rb_rune_body:': { label: 'Body', class: 'rb-rune rb-rune-body', unicode: '❤' },

  // Action/ability symbols
  ':rb_might:': { label: 'Might', class: 'rb-action rb-might', unicode: '⚔' },
  ':rb_exhaust:': { label: 'Exhaust', class: 'rb-action rb-exhaust', unicode: '💫' },
};

/**
 * Convert Riftbound symbol placeholders to HTML or plain text
 * @param {string} text - Text containing symbol placeholders
 * @param {string} format - Output format: 'html' for <span> tags, 'unicode' for Unicode characters, 'text' for plain labels
 * @returns {string} Converted text
 */
function renderRiftboundSymbols(text, format = 'html') {
  if (!text || typeof text !== 'string') return text;

  let result = text;

  for (const [symbol, data] of Object.entries(RIFTBOUND_SYMBOLS)) {
    const regex = new RegExp(symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');

    if (format === 'html') {
      result = result.replace(regex, `<span class="${data.class}" title="${data.label}">${data.label}</span>`);
    } else if (format === 'unicode') {
      result = result.replace(regex, data.unicode);
    } else if (format === 'text') {
      result = result.replace(regex, `[${data.label}]`);
    }
  }

  return result;
}

/**
 * Get all symbol information for reference
 * @returns {Object} Symbol definitions
 */
function getRiftboundSymbolReference() {
  return RIFTBOUND_SYMBOLS;
}

module.exports = {
  RIFTBOUND_SYMBOLS,
  renderRiftboundSymbols,
  getRiftboundSymbolReference,
};
