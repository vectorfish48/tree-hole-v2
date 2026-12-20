const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const EMOTIONS = new Set(['难过', '开心', '迷茫', '平静']);
const MAX_CONTENT_LENGTH = 500;
const MAX_NICKNAME_LENGTH = 20;

function openDatabase(databasePath) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });

  const db = new DatabaseSync(databasePath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nickname TEXT NOT NULL,
      content TEXT NOT NULL,
      emotion TEXT,
      likes INTEGER NOT NULL DEFAULT 0,
      ip_address TEXT,
      ip_province TEXT NOT NULL DEFAULT '未知',
      ip_masked TEXT NOT NULL DEFAULT 'IP 已隐藏',
      created_at TEXT NOT NULL
    );
  `);

  ensureColumn(db, 'posts', 'likes', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'posts', 'emotion', 'TEXT');
  ensureColumn(db, 'posts', 'ip_address', 'TEXT');
  ensureColumn(db, 'posts', 'ip_province', "TEXT NOT NULL DEFAULT '未知'");
  ensureColumn(db, 'posts', 'ip_masked', "TEXT NOT NULL DEFAULT 'IP 已隐藏'");
  ensureColumn(db, 'posts', 'created_at', "TEXT NOT NULL DEFAULT ''");

  const count = db.prepare('SELECT COUNT(*) AS total FROM posts').get().total;
  if (Number(count) === 0) {
    seedPosts(db);
  }

  return db;
}

function ensureColumn(db, tableName, columnName, definition) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
  if (!columns.some((column) => column.name === columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  }
}

function seedPosts(db) {
  const insert = db.prepare(`
    INSERT INTO posts (
      nickname, content, emotion, likes, ip_address, ip_province, ip_masked, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const now = Date.now();
  const samples = [
    {
      nickname: '夜色17',
      content: '最近总在凌晨醒来，脑子里的声音很多。写下来以后，好像终于有一点地方可以安放它们。',
      emotion: '迷茫',
      likes: 18,
      province: '江苏',
      masked: '114.114.*.*',
      minutesAgo: 18,
    },
    {
      nickname: '云边23',
      content: '今天完成了拖了很久的展示。没有想象中完美，但我很认真地走完了每一步，想替自己开心一下。',
      emotion: '开心',
      likes: 27,
      province: '浙江',
      masked: '223.5.*.*',
      minutesAgo: 76,
    },
    {
      nickname: '山茶09',
      content: '离家以后才发现，想念不会每天都很响，它更像傍晚突然暗下来的天色，让人愣了一下。',
      emotion: '难过',
      likes: 13,
      province: '四川',
      masked: '61.139.*.*',
      minutesAgo: 192,
    },
    {
      nickname: '微光31',
      content: '图书馆靠窗的位置今天有很好的光。复习还是很累，但那一刻我决定先原谅自己慢一点。',
      emotion: '平静',
      likes: 21,
      province: '广东',
      masked: '119.29.*.*',
      minutesAgo: 340,
    },
    {
      nickname: '白露06',
      content: '想谢谢那个在雨天把伞借给我的陌生人。可能对方已经忘了，但我会记得很久。',
      emotion: '开心',
      likes: 35,
      province: '北京',
      masked: '180.76.*.*',
      minutesAgo: 610,
    },
  ];

  db.exec('BEGIN');
  try {
    for (const sample of samples) {
      insert.run(
        sample.nickname,
        sample.content,
        sample.emotion,
        sample.likes,
        null,
        sample.province,
        sample.masked,
        new Date(now - sample.minutesAgo * 60_000).toISOString(),
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function mapPost(row) {
  return {
    id: Number(row.id),
    nickname: row.nickname,
    content: row.content,
    emotion: row.emotion || '',
    likes: Number(row.likes) || 0,
    ipProvince: row.ip_province || '未知',
    ipMasked: row.ip_masked || 'IP 已隐藏',
    createdAt: row.created_at,
  };
}

function createPostRepository(db) {
  const listStatement = db.prepare(`
    SELECT id, nickname, content, emotion, likes, ip_province, ip_masked, created_at
    FROM posts
    ORDER BY datetime(created_at) DESC, id DESC
    LIMIT ?
  `);
  const getStatement = db.prepare(`
    SELECT id, nickname, content, emotion, likes, ip_province, ip_masked, created_at
    FROM posts
    WHERE id = ?
  `);
  const insertStatement = db.prepare(`
    INSERT INTO posts (
      nickname, content, emotion, likes, ip_address, ip_province, ip_masked, created_at
    ) VALUES (?, ?, ?, 0, ?, ?, ?, ?)
  `);
  const likeStatement = db.prepare('UPDATE posts SET likes = likes + 1 WHERE id = ?');
  const statsStatement = db.prepare(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(likes), 0) AS likes,
      COUNT(DISTINCT CASE WHEN ip_province != '未知' THEN ip_province END) AS provinces
    FROM posts
  `);

  return {
    list(limit = 100) {
      return listStatement.all(Math.min(Math.max(Number(limit) || 100, 1), 200)).map(mapPost);
    },
    get(id) {
      const row = getStatement.get(id);
      return row ? mapPost(row) : null;
    },
    create(data) {
      const result = insertStatement.run(
        data.nickname,
        data.content,
        data.emotion || null,
        data.ipAddress || null,
        data.ipProvince || '未知',
        data.ipMasked || 'IP 已隐藏',
        new Date().toISOString(),
      );
      return this.get(Number(result.lastInsertRowid));
    },
    like(id) {
      const result = likeStatement.run(id);
      if (Number(result.changes) === 0) {
        return null;
      }
      return this.get(id);
    },
    stats() {
      const stats = statsStatement.get();
      return {
        total: Number(stats.total) || 0,
        likes: Number(stats.likes) || 0,
        provinces: Number(stats.provinces) || 0,
      };
    },
  };
}

function validatePostInput(input) {
  const content = String(input?.content || '').trim();
  const nickname = String(input?.nickname || '').trim();
  const emotion = String(input?.emotion || '').trim();
  const errors = {};

  if (!content) {
    errors.content = '请先写下想说的话。';
  } else if (content.length > MAX_CONTENT_LENGTH) {
    errors.content = `留言不能超过 ${MAX_CONTENT_LENGTH} 个字。`;
  }

  if (!nickname) {
    errors.nickname = '请填写或恢复匿名代号。';
  } else if (nickname.length > MAX_NICKNAME_LENGTH) {
    errors.nickname = `匿名代号不能超过 ${MAX_NICKNAME_LENGTH} 个字。`;
  }

  if (emotion && !EMOTIONS.has(emotion)) {
    errors.emotion = '请选择有效的情绪标签。';
  }

  return {
    value: { content, nickname, emotion },
    errors,
    valid: Object.keys(errors).length === 0,
  };
}

module.exports = {
  openDatabase,
  createPostRepository,
  validatePostInput,
  MAX_CONTENT_LENGTH,
  MAX_NICKNAME_LENGTH,
};
