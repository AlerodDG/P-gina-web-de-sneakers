require('dotenv').config();
const bcrypt = require('bcryptjs');
const pool = require('../db');

async function createAdmin() {
  const username = process.argv[2] || 'admin';
  const password = process.argv[3] || 'Admin123!';

  try {
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO users (username, password_hash, role)
       VALUES ($1, $2, 'admin')
       ON CONFLICT (username) DO UPDATE SET role = 'admin', password_hash = EXCLUDED.password_hash
       RETURNING id, username, role`,
      [username, hash]
    );
    console.log('✅ Administrador listo:', result.rows[0]);
  } catch (err) {
    console.error('❌ Error al crear admin:', err.message);
  } finally {
    await pool.end();
  }
}

createAdmin();