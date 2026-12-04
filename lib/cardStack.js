// A "stack" is one row for copies that are identical to the owner: same card, same
// condition, foil, language and grading. Different stacks of one card can coexist in a list.
function deriveStackKey(input = {}) {
  const graded = input.graded ? [input.gradingCompany, input.grade].map((v) => String(v || "").trim().toUpperCase()).join(" ").trim() || "GRADED" : "";
  return [
    String(input.condition || "NM").trim().toUpperCase(),
    input.foil ? "FOIL" : "",
    String(input.language || "EN").trim().toUpperCase(),
    graded,
  ].join("|");
}

const OLD_INDEX = "userId_1_listId_1_cardId_1";

// One-time, idempotent: give existing cards a stackKey and replace the old unique index.
async function migrateCardStacks(Card) {
  try {
    await Card.collection.updateMany(
      { stackKey: { $exists: false } },
      [{ $set: { stackKey: { $concat: [
        { $toUpper: { $ifNull: ["$condition", "NM"] } }, "|",
        { $cond: ["$foil", "FOIL", ""] }, "|",
        { $toUpper: { $ifNull: ["$language", "EN"] } }, "|",
        { $cond: ["$graded", { $let: {
          vars: { g: { $trim: { input: { $concat: [{ $toUpper: { $ifNull: ["$gradingCompany", ""] } }, " ", { $toUpper: { $ifNull: ["$grade", ""] } }] } } } },
          in: { $cond: [{ $eq: ["$$g", ""] }, "GRADED", "$$g"] },
        } }, ""] },
      ] } } }]
    );
    await Card.syncIndexes().catch(() => {});
    const indexes = await Card.collection.indexes();
    if (indexes.some((i) => i.name === OLD_INDEX)) await Card.collection.dropIndex(OLD_INDEX);
    await Card.createIndexes();
  } catch (err) {
    console.warn("[cards] stack migration failed:", err.message);
  }
}

module.exports = { deriveStackKey, migrateCardStacks };
