const config = require('../src/config');
const { openDatabase } = require('../src/db');
const { lookupIpLocation } = require('../src/geo');

async function main() {
  const db = openDatabase(config.databasePath);
  const rows = db
    .prepare(
      `SELECT id, ip_address, ip_masked
       FROM posts
       WHERE ip_address IS NOT NULL
         AND ip_address != ''
         AND ip_province = '未知'`,
    )
    .all();
  const update = db.prepare('UPDATE posts SET ip_province = ?, ip_masked = ? WHERE id = ?');

  let updated = 0;
  for (const row of rows) {
    const location = await lookupIpLocation(row.ip_address, config.geoLookupEnabled);
    if (location.province !== '未知') {
      update.run(location.province, location.masked, row.id);
      updated += 1;
      console.log(`#${row.id}: ${location.masked} -> ${location.province}`);
    } else {
      console.log(`#${row.id}: ${location.masked} -> 仍无法识别`);
    }
  }

  const remaining = db
    .prepare("SELECT COUNT(*) AS total FROM posts WHERE ip_province = '未知'")
    .get().total;
  console.log(`Updated ${updated} record(s); ${Number(remaining)} unknown record(s) remain.`);
  db.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
