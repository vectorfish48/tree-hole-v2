const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const rawStudentId = process.env.STUDENT_ID || '249210319';
const studentId = /^\d{4,20}$/.test(rawStudentId) ? rawStudentId : '249210319';

module.exports = {
  projectRoot,
  publicDir: path.join(projectRoot, 'public'),
  dataDir: path.join(projectRoot, 'data'),
  databasePath: process.env.DATABASE_PATH || path.join(projectRoot, 'data', 'tree-hole.db'),
  studentId,
  basePath: `/${studentId}`,
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '0.0.0.0',
  geoLookupEnabled: process.env.GEO_LOOKUP !== 'off',
};
