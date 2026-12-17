import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';

// En producción (Railway/Render/VPS), apunta al disco persistente (ej. /data/kovio.db)
const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'kovio.db');
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new DatabaseSync(dbPath);

// Activar modo WAL para mejor concurrencia y velocidad en producción
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    subnick TEXT DEFAULT '¡Hola! Estoy usando Kovio+',
    now_playing TEXT DEFAULT '',
    avatar TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_email TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    receiver_email TEXT NOT NULL,
    text TEXT DEFAULT '',
    media_url TEXT,
    media_type TEXT,
    color TEXT DEFAULT '#1e293b',
    is_read INTEGER DEFAULT 0,
    timestamp TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS stories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    username TEXT NOT NULL,
    avatar TEXT DEFAULT '',
    media_url TEXT,
    caption TEXT DEFAULT '',
    bg_color TEXT DEFAULT 'linear-gradient(135deg, #0284c7, #10b981)',
    created_at INTEGER NOT NULL
  );
`);

export interface DbUser {
  id: number;
  email: string;
  username: string;
  password_hash: string;
  subnick: string;
  now_playing: string;
  avatar: string;
}

export async function loginOrRegisterUser(data: { email: string; username: string; password?: string; avatar?: string; isRegister?: boolean }): Promise<DbUser> {
  const rawIdentifier = (data.email || '').trim().toLowerCase();
  const isPhone = /^\+?\d[\d\s-]{6,18}$/.test(rawIdentifier);
  const cleanIdentifier = isPhone ? rawIdentifier.replace(/[\s-]/g, '') : rawIdentifier;

  if (!cleanIdentifier || (!cleanIdentifier.includes('@') && !isPhone)) {
    throw new Error('Introduce un correo electrónico o un teléfono válido (ej. +34612345678).');
  }

  const rawPassword = (data.password || '').trim();
  const stmt = db.prepare('SELECT * FROM users WHERE email = ?');
  let user = stmt.get(cleanIdentifier) as unknown as DbUser | undefined;

  if (!user) {
    if (data.isRegister === false) {
      throw new Error('No existe ninguna cuenta con ese correo o teléfono. Pulsa en "Regístrate" abajo.');
    }

    const strongPasswordRegex = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
    if (!strongPasswordRegex.test(rawPassword)) {
      throw new Error('La contraseña debe tener al menos 8 caracteres, una mayúscula, un número y un símbolo (ej. Kovio2026!).');
    }

    const hash = await bcrypt.hash(rawPassword, 12);
    const insert = db.prepare('INSERT INTO users (email, username, password_hash, avatar) VALUES (?, ?, ?, ?)');
    insert.run(cleanIdentifier, data.username.trim(), hash, data.avatar || data.username.trim());
    user = stmt.get(cleanIdentifier) as unknown as DbUser;
  } else {
    if (data.isRegister) {
      throw new Error('Ya existe una cuenta registrada con ese correo o teléfono. Inicia sesión o pulsa "Olvidé mi contraseña".');
    }
    const valid = await bcrypt.compare(rawPassword, user.password_hash);
    if (!valid) throw new Error('Contraseña incorrecta para esta cuenta.');
    if (data.username && data.username.trim() && data.username.trim() !== 'Usuario') {
      db.prepare('UPDATE users SET username = ? WHERE email = ?').run(data.username.trim(), cleanIdentifier);
    }
    user = stmt.get(cleanIdentifier) as unknown as DbUser;
  }

  return user;
}

export async function resetUserPasswordInDb(identifier: string, newPassword: string): Promise<DbUser> {
  const rawIdentifier = (identifier || '').trim().toLowerCase();
  const isPhone = /^\+?\d[\d\s-]{6,18}$/.test(rawIdentifier);
  const cleanIdentifier = isPhone ? rawIdentifier.replace(/[\s-]/g, '') : rawIdentifier;

  const stmt = db.prepare('SELECT * FROM users WHERE email = ?');
  const existingUser = stmt.get(cleanIdentifier) as unknown as DbUser | undefined;
  if (!existingUser) {
    throw new Error('No existe ninguna cuenta registrada con ese correo o teléfono.');
  }

  const cleanNewPass = (newPassword || '').trim();
  const strongPasswordRegex = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
  if (!strongPasswordRegex.test(cleanNewPass)) {
    throw new Error('La nueva contraseña debe tener mínimo 8 caracteres, una mayúscula, un número y un símbolo.');
  }

  const newHash = await bcrypt.hash(cleanNewPass, 12);
  db.prepare('UPDATE users SET password_hash = ? WHERE email = ?').run(newHash, cleanIdentifier);
  return stmt.get(cleanIdentifier) as unknown as DbUser;
}

export function updateUserInDb(email: string, data: { username?: string; subnick?: string; nowPlaying?: string; avatar?: string }) {
  const cleanEmail = email.trim().toLowerCase();
  if (data.username !== undefined && data.username.trim()) {
    db.prepare('UPDATE users SET username = ? WHERE email = ?').run(data.username.trim().slice(0, 32), cleanEmail);
  }
  if (data.subnick !== undefined) db.prepare('UPDATE users SET subnick = ? WHERE email = ?').run(data.subnick, cleanEmail);
  if (data.nowPlaying !== undefined) db.prepare('UPDATE users SET now_playing = ? WHERE email = ?').run(data.nowPlaying, cleanEmail);
  if (data.avatar !== undefined) db.prepare('UPDATE users SET avatar = ? WHERE email = ?').run(data.avatar, cleanEmail);
}

/**
 * Elimina permanentemente la cuenta del usuario, sus mensajes y sus historias de SQLite.
 */
export function deleteUserAccountInDb(email: string) {
  const cleanEmail = email.trim().toLowerCase();
  db.prepare('DELETE FROM stories WHERE LOWER(user_email) = ?').run(cleanEmail);
  db.prepare('DELETE FROM messages WHERE LOWER(sender_email) = ? OR LOWER(receiver_email) = ?').run(cleanEmail, cleanEmail);
  db.prepare('DELETE FROM users WHERE LOWER(email) = ?').run(cleanEmail);
}

export function saveMessageToDb(data: {
  senderEmail: string;
  senderName: string;
  receiverEmail: string;
  text?: string;
  mediaUrl?: string;
  mediaType?: string;
  color?: string;
  isRead: boolean;
  timestamp: string;
}) {
  const stmt = db.prepare(`
    INSERT INTO messages (sender_email, sender_name, receiver_email, text, media_url, media_type, color, is_read, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    data.senderEmail.toLowerCase(),
    data.senderName,
    data.receiverEmail.toLowerCase(),
    data.text || '',
    data.mediaUrl || null,
    data.mediaType || null,
    data.color || '#1e293b',
    data.isRead ? 1 : 0,
    data.timestamp
  );
}

export function getConversationHistory(emailA: string, emailB: string) {
  const a = emailA.toLowerCase();
  const b = emailB.toLowerCase();
  const stmt = db.prepare(`
    SELECT sender_email, sender_name, text, media_url, media_type, color, is_read, timestamp
    FROM messages
    WHERE (sender_email = ? AND receiver_email = ?) OR (sender_email = ? AND receiver_email = ?)
    ORDER BY id ASC
    LIMIT 100
  `);
  return stmt.all(a, b, b, a) as Array<{
    sender_email: string;
    sender_name: string;
    text: string;
    media_url: string | null;
    media_type: string | null;
    color: string;
    is_read: number;
    timestamp: string;
  }>;
}

export interface DbStory {
  id: number;
  user_email: string;
  username: string;
  avatar: string;
  media_url: string | null;
  caption: string;
  bg_color: string;
  created_at: number;
}

export function createStoryInDb(data: {
  userEmail: string;
  username: string;
  avatar: string;
  mediaUrl?: string;
  caption?: string;
  bgColor?: string;
}): DbStory {
  const now = Date.now();
  const stmt = db.prepare(`
    INSERT INTO stories (user_email, username, avatar, media_url, caption, bg_color, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const info = stmt.run(
    data.userEmail.toLowerCase(),
    data.username,
    data.avatar,
    data.mediaUrl || null,
    data.caption || '',
    data.bgColor || 'linear-gradient(135deg, #0284c7, #10b981)',
    now
  );
  return db.prepare('SELECT * FROM stories WHERE id = ?').get(info.lastInsertRowid) as unknown as DbStory;
}

export function getActiveStories(): DbStory[] {
  const twentyFourHoursAgo = Date.now() - 24 * 60 * 60 * 1000;
  db.prepare('DELETE FROM stories WHERE created_at < ?').run(twentyFourHoursAgo);
  return db.prepare('SELECT * FROM stories WHERE created_at >= ? ORDER BY id ASC').all(twentyFourHoursAgo) as unknown as DbStory[];
}
