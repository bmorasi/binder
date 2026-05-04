/**
 * Riftbound card symbol mappings and rendering utilities
 */

const RIFTBOUND_SYMBOLS = {
  // Energy symbols (0-12)
  ':rb_energy_0:':  { label: 'E0',  class: 'rb-energy rb-energy-0',  unicode: '⓪', svg: 'rb_energy_0.svg' },
  ':rb_energy_1:':  { label: 'E1',  class: 'rb-energy rb-energy-1',  unicode: '①', svg: 'rb_energy_1.svg' },
  ':rb_energy_2:':  { label: 'E2',  class: 'rb-energy rb-energy-2',  unicode: '②', svg: 'rb_energy_2.svg' },
  ':rb_energy_3:':  { label: 'E3',  class: 'rb-energy rb-energy-3',  unicode: '③', svg: 'rb_energy_3.svg' },
  ':rb_energy_4:':  { label: 'E4',  class: 'rb-energy rb-energy-4',  unicode: '④', svg: 'rb_energy_4.svg' },
  ':rb_energy_5:':  { label: 'E5',  class: 'rb-energy rb-energy-5',  unicode: '⑤', svg: 'rb_energy_5.svg' },
  ':rb_energy_6:':  { label: 'E6',  class: 'rb-energy rb-energy-6',  unicode: '⑥', svg: 'rb_energy_6.svg' },
  ':rb_energy_7:':  { label: 'E7',  class: 'rb-energy rb-energy-7',  unicode: '⑦', svg: 'rb_energy_7.svg' },
  ':rb_energy_8:':  { label: 'E8',  class: 'rb-energy rb-energy-8',  unicode: '⑧', svg: 'rb_energy_8.svg' },
  ':rb_energy_9:':  { label: 'E9',  class: 'rb-energy rb-energy-9',  unicode: '⑨', svg: 'rb_energy_9.svg' },
  ':rb_energy_10:': { label: 'E10', class: 'rb-energy rb-energy-10', unicode: '⑩', svg: 'rb_energy_10.svg' },
  ':rb_energy_11:': { label: 'E11', class: 'rb-energy rb-energy-11', unicode: '⑪', svg: 'rb_energy_11.svg' },
  ':rb_energy_12:': { label: 'E12', class: 'rb-energy rb-energy-12', unicode: '⑫', svg: 'rb_energy_12.svg' },

  // Rune symbols
  ':rb_rune_rainbow:': { label: 'Rune',  class: 'rb-rune rb-rune-rainbow', unicode: '◇', svg: 'rb_rune_rainbow.svg' },
  ':rb_rune_fury:':    { label: 'Fury',  class: 'rb-rune rb-rune-fury',    unicode: '⚡', svg: 'rb_rune_fury.svg' },
  ':rb_rune_mind:':    { label: 'Mind',  class: 'rb-rune rb-rune-mind',    unicode: '🧠', svg: 'rb_rune_mind.svg' },
  ':rb_rune_order:':   { label: 'Order', class: 'rb-rune rb-rune-order',   unicode: '⚖', svg: 'rb_rune_order.svg' },
  ':rb_rune_chaos:':   { label: 'Chaos', class: 'rb-rune rb-rune-chaos',   unicode: '⚛', svg: 'rb_rune_chaos.svg' },
  ':rb_rune_calm:':    { label: 'Calm',  class: 'rb-rune rb-rune-calm',    unicode: '☮', svg: 'rb_rune_calm.svg' },
  ':rb_rune_body:':    { label: 'Body',  class: 'rb-rune rb-rune-body',    unicode: '❤', svg: 'rb_rune_body.svg' },

  // Action/ability symbols
  ':rb_might:':   { label: 'Might',   class: 'rb-action rb-might',   unicode: '⚔', svg: 'rb_might.svg' },
  ':rb_exhaust:': { label: 'Exhaust', class: 'rb-action rb-exhaust', unicode: '💫', svg: 'rb_exhaust.svg' },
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
