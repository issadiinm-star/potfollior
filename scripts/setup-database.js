require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

async function main() {
  const databaseName = process.env.DB_NAME || 'afyatrack';
  const createDatabase = process.env.CREATE_DATABASE !== 'false';
  if (!/^[A-Za-z0-9_]+$/.test(databaseName)) throw new Error('DB_NAME may contain only letters, numbers, and underscores.');
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
    ...(createDatabase ? {} : { database: databaseName }),
  });
  try {
    if (createDatabase) {
      await connection.query(`CREATE DATABASE IF NOT EXISTS \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
      await connection.query(`USE \`${databaseName}\``);
    }
    const schema = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');
    await connection.query(schema);
    console.log(`Database ${databaseName} is ready.`);
  } finally {
    await connection.end();
  }
}

main().catch((error) => { console.error(`Database setup failed: ${error.message}`); process.exitCode = 1; });
