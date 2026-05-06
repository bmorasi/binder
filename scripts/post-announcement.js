#!/usr/bin/env node
/**
 * post-announcement.js
 * Posts an app update announcement directly to the database and pushes
 * a notification to all opted-in users.
 *
 * Usage:
 *   node scripts/post-announcement.js --version "1.2" --title "New feature" [--body "Details..."] [--no-notify]
 *
 * Optional env override:
 *   MONGODB_URI=mongodb+srv://... node scripts/post-announcement.js ...
 */

require('dotenv').config();
const mongoose = require('mongoose');

// ── Parse CLI args ────────────────────────────────────────────────────────────
const args = process.argv.slice(2);

function getArg(flag) {
  const i = args.indexOf(flag);
  if (i === -1) return null;
  return args[i + 1] || null;
}

const version = getArg('--version');
const title   = getArg('--title');
const body    = getArg('--body') || '';
const notify  = !args.includes('--no-notify');

if (!version || !title) {
  console.error('\nUsage: node scripts/post-announcement.js --version "1.2" --title "New feature" [--body "Details..."] [--no-notify]\n');
  process.exit(1);
}

// ── Schemas (minimal, matching server.js) ────────────────────────────────────
const appUpdateSchema = new mongoose.Schema({
  version:  { type: String, required: true },
  title:    { type: String, required: true },
  body:     { type: String, default: '' },
  notify:   { type: Boolean, default: true },
  authorId: { type: String, default: '' },
}, { timestamps: true });

const notificationSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  type:   { type: String, required: true },
  read:   { type: Boolean, default: false },
  data:   { type: Object, default: {} },
}, { timestamps: true });

const notifPrefsSchema = new mongoose.Schema({
  userId:    { type: String, required: true },
  appUpdate: { type: Boolean, default: true },
});

const userSchema = new mongoose.Schema({
  userId: { type: String, required: true, unique: true },
});

const AppUpdate    = mongoose.model('AppUpdate',    appUpdateSchema);
const Notification = mongoose.model('Notification', notificationSchema);
const NotifPrefs   = mongoose.model('NotifPrefs',   notifPrefsSchema);
const User         = mongoose.model('User',         userSchema);

// ── Main ─────────────────────────────────────────────────────────────────────
async function run() {
  const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/tcg-vault';
  await mongoose.connect(mongoUri);

  try {
    const doc = await AppUpdate.create({ version, title, body, notify });

    console.log('\n  ✔ Announcement created');
    console.log('  Version :', version);
    console.log('  Title   :', title);
    if (body) console.log('  Body    :', body);
    console.log('  Notify  :', notify);

    if (notify) {
      const optedOut = await NotifPrefs.find({ appUpdate: false }).distinct('userId');
      const allUsers = await User.find({ userId: { $nin: optedOut } }).distinct('userId');

      if (allUsers.length === 0) {
        console.log('\n  No users to notify (database may be empty).\n');
      } else {
        const notifs = allUsers.map((uid) => ({
          userId: uid,
          type: 'app_update',
          data: { version, title, body, updateId: String(doc._id) },
        }));
        await Notification.insertMany(notifs, { ordered: false });
        console.log(`\n  ✔ Pushed notification to ${allUsers.length} user${allUsers.length === 1 ? '' : 's'}.\n`);
      }
    } else {
      console.log('\n  Notifications skipped (--no-notify).\n');
    }
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
