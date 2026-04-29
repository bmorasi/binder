const { User } = require('../lib/db');

const DAILY_FREE = 3;
const DAILY_PREMIUM = 100;

async function enforceScanLimit(userId) {
  if (!userId) return { allowed: false, reason: 'Missing userId' };

  const today = new Date().toISOString().slice(0, 10); // 'YYYY-MM-DD'

  // Upsert user doc if not exists
  let user = await User.findOne({ userId });
  if (!user) {
    user = new User({ userId, plan: 'free', scanCount: 0, scanDate: today });
    await user.save();
  }

  // Reset count if new day
  if (user.scanDate !== today) {
    user.scanDate = today;
    user.scanCount = 0;
    await user.save();
  }

  const limit = user.plan === 'premium' ? DAILY_PREMIUM : DAILY_FREE;

  if (user.scanCount >= limit) {
    return {
      allowed: false,
      reason: `Daily scan limit of ${limit} reached.${user.plan === 'free' ? ' Upgrade to Premium for 100 scans/day.' : ''}`,
      user,
    };
  }

  // Increment and save
  user.scanCount += 1;
  await user.save();

  return { allowed: true, user };
}

module.exports = { enforceScanLimit };