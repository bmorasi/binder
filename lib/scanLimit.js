const { User } = require('../lib/db');

const DAILY_FREE = 3;
const DAILY_PREMIUM = 100;

async function enforceScanLimit(userId) {
  if (!userId) return { allowed: false, reason: 'Missing userId' };

  const today = new Date().toISOString().slice(0, 10); // 'YYYY-MM-DD'

  // Single atomic operation using an aggregation pipeline update:
  //   Stage 1 – reset scanCount to 0 if the stored date differs from today
  //   Stage 2 – increment scanCount only when it is still below the plan limit
  // returnDocument:'before' lets us inspect the pre-update state to determine
  // whether the increment was actually allowed, without a second round-trip.
  const before = await User.findOneAndUpdate(
    { userId },
    [
      {
        $set: {
          plan: { $ifNull: ['$plan', 'free'] },
          scanDate: today,
          scanCount: {
            $cond: {
              if: { $ne: ['$scanDate', today] },
              then: 0,
              else: { $ifNull: ['$scanCount', 0] },
            },
          },
        },
      },
      {
        $set: {
          scanCount: {
            $cond: {
              if: {
                $lt: [
                  '$scanCount',
                  { $cond: [{ $eq: ['$plan', 'premium'] }, DAILY_PREMIUM, DAILY_FREE] },
                ],
              },
              then: { $add: ['$scanCount', 1] },
              else: '$scanCount',
            },
          },
        },
      },
    ],
    { upsert: true, returnDocument: 'before', lean: true },
  );

  // Document didn't exist before – it was just created with scanCount=1.
  if (!before) return { allowed: true };

  const plan = before.plan || 'free';
  const limit = plan === 'premium' ? DAILY_PREMIUM : DAILY_FREE;
  // If the stored date was a different day the effective prior count is 0.
  const priorCount = before.scanDate !== today ? 0 : (before.scanCount ?? 0);

  if (priorCount >= limit) {
    return {
      allowed: false,
      reason: `Daily scan limit of ${limit} reached.${plan === 'free' ? ' Upgrade to Premium for 100 scans/day.' : ''}`,
    };
  }

  return { allowed: true };
}

/**
 * Refund a scan use when no high-confidence results were found.
 * Decrements scanCount by 1 (floor 0), but only if the stored date is still today.
 */
async function refundScanLimit(userId) {
  if (!userId) return;
  const today = new Date().toISOString().slice(0, 10);
  await User.findOneAndUpdate(
    { userId, scanDate: today, scanCount: { $gt: 0 } },
    { $inc: { scanCount: -1 } },
  ).catch(() => {});
}

module.exports = { enforceScanLimit, refundScanLimit };