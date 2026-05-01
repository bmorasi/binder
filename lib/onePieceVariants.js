function slugifyVariant(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function isNonVariantParenthetical(value) {
  const text = String(value || "").trim();
  if (!text) return true;
  if (/^\d+$/.test(text)) return true;
  if (/^(?:op|st|eb|prb)\d{1,3}-\d{1,3}$/i.test(text)) return true;
  return false;
}

function normalizeSetToken(value) {
  return String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "");
}

function extractAppearanceSetCodes(value) {
  const matches = String(value || "").toUpperCase().match(/[A-Z]+-?\d+/g) || [];
  return [...new Set(matches.map(normalizeSetToken).filter(Boolean))];
}

function extractOriginSetCode(cardSetId) {
  const match = String(cardSetId || "").toUpperCase().match(/^[A-Z]+\d+/);
  return match ? match[0] : "";
}

function parseCard(card = {}) {
  const rawName = String(card.card_name || card.name || "");
  const cardSetId = String(card.card_set_id || card.cardSetId || card.localId || "").trim();
  const appearanceSetCode = String(card.set_id || card.setId || card.set_code || card.setCode || "").trim();
  const appearanceSetTokens = extractAppearanceSetCodes(appearanceSetCode);
  const originSetCode = extractOriginSetCode(cardSetId);
  const variantLabels = [...rawName.matchAll(/\(([^)]+)\)/g)]
    .map((match) => String(match[1] || "").trim())
    .filter((label) => !isNonVariantParenthetical(label));

  const cardImageId = String(card.card_image_id || card.image_id || "").trim();
  const isVariant = cardImageId.includes("_");
  const variantSuffix = isVariant ? String(cardImageId.split("_").pop() || "").trim().toLowerCase() : "";

  // Extract the parallel number (p1, p2, p3, ...) from card_image_id.
  // This differentiates multiple alternate arts that share the same name
  // parenthetical (e.g. four OP13-118 cards all called "(Parallel)").
  const parallelMatch = cardImageId.match(/_p(\d+)/);
  const parallelTag = parallelMatch ? `p${parallelMatch[1]}` : "";

  const labelBase = variantLabels.join(" + ");
  // Append parallel tag to the label when the image ID carries one, so each
  // distinct art gets a unique artVariant and therefore a unique variantKey.
  const variantType = labelBase
    ? (parallelTag ? `${labelBase} ${parallelTag}` : labelBase)
    : (variantSuffix || "base");
  const variantSlug = slugifyVariant(variantType === "base" ? "" : variantType);

  const baseName = rawName
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const isReprint = !!originSetCode && appearanceSetTokens.length > 0 && !appearanceSetTokens.includes(originSetCode);
  const variantGroupKey = `${String(appearanceSetCode || appearanceSetTokens.join("-") || "unknown").trim().toUpperCase()}::${cardSetId || baseName || rawName}`;

  return {
    ...card,
    base_name: baseName || rawName,
    is_base: !isVariant && variantLabels.length === 0,
    is_reprint: isReprint,
    appearance_set_code: appearanceSetCode,
    appearance_set_tokens: appearanceSetTokens,
    origin_set_code: originSetCode,
    variant_labels: variantLabels,
    variant_suffix: variantSuffix || null,
    variant_type: variantType,
    variant_slug: variantSlug,
    variant_group_key: variantGroupKey,
    art_variant: variantType === "base" ? "" : variantType,
  };
}

function groupVariants(cards = []) {
  const groups = {};

  for (const card of cards) {
    const parsed = parseCard(card);
    const key = String(parsed.variant_group_key || parsed.card_set_id || parsed.number || parsed.id || parsed.card_id || parsed.base_name || "");
    if (!key) continue;

    if (!groups[key]) {
      groups[key] = { base: null, variants: [] };
    }

    if (parsed.is_base && !groups[key].base) {
      groups[key].base = parsed;
    } else {
      groups[key].variants.push(parsed);
    }
  }

  return groups;
}

module.exports = {
  parseCard,
  groupVariants,
  slugifyVariant,
};
