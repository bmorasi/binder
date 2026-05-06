#!/usr/bin/env node
/**
 * generate-link-code.js
 * Generates a device link code for a given userId.
 *
 * Usage:
 *   node scripts/generate-link-code.js <userId>
 *
 * Optional env override:
 *   MONGODB_URI=mongodb+srv://... node scripts/generate-link-code.js <userId>
 */

require('dotenv').config();
const mongoose = require('mongoose');

const userId = process.argv[2];
if (!userId) {
  console.error('Usage: node scripts/generate-link-code.js <userId>');
  process.exit(1);
}

const LINK_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const EXPIRY_MINUTES = 15;

const linkCodeSchema = new mongoose.Schema({
  code:      { type: String, required: true, unique: true, uppercase: true },
  userId:    { type: String, required: true, index: true },
  expiresAt: { type: Date, required: true },
  used:      { type: Boolean, default: false },
});
linkCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const LinkCode = mongoose.model('LinkCode', linkCodeSchema);

async function generateCode() {
  const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/tcg-vault';
  await mongoose.connect(mongoUri);

  try {
    let code = '';
    let foundUnique = false;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      code = Array.from(
        { length: 8 },
        () => LINK_CODE_CHARS[Math.floor(Math.random() * LINK_CODE_CHARS.length)]
      ).join('');
      const exists = await LinkCode.findOne({ code });
      if (!exists) {
        foundUnique = true;
        break;
      }
    }

    if (!foundUnique) {
      throw new Error('Failed to generate a unique link code after 10 attempts');
    }

    const expiresAt = new Date(Date.now() + EXPIRY_MINUTES * 60 * 1000);
    await LinkCode.create({ code, userId, expiresAt });

    console.log('\n  User ID   :', userId);
    console.log('  Link Code :', code);
    console.log('  Expires   :', expiresAt.toLocaleTimeString(), `(${EXPIRY_MINUTES} min)\n`);
  } finally {
    await mongoose.disconnect();
  }
}

generateCode().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
