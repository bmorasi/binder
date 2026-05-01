const SearchResultCard = React.memo(function SearchResultCard({
  card,
  inList,
  existingCard,
  listId,
  listName,
  onAdd,
  onRemove,
  onEdit,
  onPreview,
}) {
  // ── Derive a clean art‑variant label ──────────────────────────
  const artVariantLabel = (() => {
    // Helper to strip trailing index like " p1", "-p2", "P1"
    const stripIndex = (text) => text.replace(/[-\s]?[pP]\d+$/i, "").trim();

    // 1) Try artVariantLabel (already human‑readable, but may contain index)
    const avl = String(card?.artVariantLabel || "").trim();
    const cleanAvl = stripIndex(avl);
    if (cleanAvl) return cleanAvl;

    // 2) Try variantLabel (e.g. "EN Alternate Art P1")
    const vLabelRaw = String(card?.variantLabel || "").trim();
    if (vLabelRaw) {
      // Remove language prefix ("EN ", "JP ", etc.)
      let cleaned = vLabelRaw.replace(/^[A-Z]{2}\s+/, "").trim();
      cleaned = stripIndex(cleaned);
      if (cleaned && cleaned !== "Normal") return cleaned;
    }

    // 3) Fallback: map the variantType slug (e.g. "sp-p1" → "SP")
    const rawType = String(card?.variantType || "").trim();
    if (!rawType || rawType === "base") return null;

    // Strip trailing -pN
    const baseType = rawType.replace(/-p\d+$/i, "");

    // Friendly slug → display name
    const friendly = {
      "alternate-art":          "Alternate Art",
      "parallel":               "Parallel",
      "manga":                  "Manga Rare",
      "wanted":                 "Wanted",
      "sp":                     "SP",
      "super-parallel":         "Super Parallel",
      "treasure-rare":          "Treasure Rare",
      "red-super-alternate-art":"Red Super Alt Art",
      "event-manga":            "Event Manga",
      "event-alt":              "Event Alt",
      "golden-don":             "Golden DON!!",
      "promo":                  "Promo",
    };

    const key = baseType.toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (friendly[key]) return friendly[key];

    // Title‑case fallback
    return baseType
      .replace(/-/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  })();

  return (
    <div className="card-item card-clickable" onClick={() => onPreview && onPreview(card)}>
      <div className="card-img-wrap">
        <CardImage card={card} />
      </div>
      <div className="card-body">
        <div className="card-name">{card.name}</div>
        <div className="card-set">{formatCardSet(card)}</div>
        <div className="card-tags">
          {typeof card.confidencePct === "number" && (
            <span className="tag tag-price">{card.confidencePct}%</span>
          )}
          {card.language && card.language !== "EN" && (
            <span className="tag tag-lang">{card.language}</span>
          )}
          {card.imageFallbackUsed && (
            <span className="tag tag-img-fallback">Img {card.imageLanguage || "EN"}</span>
          )}
          {card.foil && <span className="tag tag-foil">✦ Foil</span>}
          {card.rarity && (
            <span className={`tag ${rarityClass(card.rarity, card.game)}`} title={card.rarity}>
              {rarityAbbr(card.rarity)}
            </span>
          )}
          {artVariantLabel && (
            <span className="tag tag-variant" title={artVariantLabel}>
              {artVariantLabel}
            </span>
          )}
        </div>
      </div>
    </div>
  );
});