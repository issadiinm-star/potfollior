require('dotenv').config();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const pool = require('../database');

async function main() {
  const password = crypto.randomBytes(24).toString('base64url');
  const hash = await bcrypt.hash(password, 12);
  const username = process.env.ADMIN_USERNAME || 'admin';
  try {
    const [rows] = await pool.execute('SELECT id FROM users WHERE username = ?', [username]);
    if (rows.length) throw new Error(`User ${username} already exists. Create additional accounts from the admin user screen.`);
    await pool.execute('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)', [username, hash, 'admin']);
    console.log(`Administrator created. Username: ${username}\nTemporary password (save this now): ${password}`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => { console.error(`Could not create administrator: ${error.message}`); process.exitCode = 1; });
