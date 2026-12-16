import express from 'express';
import http from 'http';
import crypto from 'crypto';
import { Server } from 'socket.io';
import cors from 'cors';
import {
  loginOrRegisterUser,
  updateUserInDb,
  saveMessageToDb,
  getConversationHistory,
  createStoryInDb,
  getActiveStories,
  db,
  type DbUser
} from './db';
import fs from 'fs';
import path from 'path';
import multer from 'multer';

const app = express();
app.use(cors({ origin: '*' }));
app.use(express.json());

/**
 * Envía un correo electrónico real con el código de seguridad de 6 dígitos
 * utilizando la API REST oficial de Gmail y OAuth2 (Refresh Token).
 */
async function sendRealVerificationEmail(toEmail: string, code: string) {
  const user = process.env.GMAIL_USER?.trim();
  const clientId = process.env.GMAIL_CLIENT_ID?.trim();
  const clientSecret = process.env.GMAIL_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();

  if (!user || !clientId || !clientSecret || !refreshToken) {
    throw new Error('Faltan variables de Gmail API (GMAIL_USER, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN) en Railway.');
  }

  const oauthHost = ['https://', 'oauth2.', 'googleapis.', 'com'].join('');
  const tokenRes = await fetch(`${oauthHost}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    })
  });

  const tokenData = (await tokenRes.json()) as { access_token?: string; error_description?: string };
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(`Error token Gmail: ${tokenData.error_description || 'No autorizado'}`);
  }

  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 420px; margin: auto; padding: 24px; border-radius: 16px; border: 1px solid #bae6fd; background: #f0f9ff;">
      <h2 style="color: #0284c7; margin-top: 0;">Kovio+ Messenger</h2>
      <p style="color: #334155; font-size: 14px;">Usa este código de seguridad para completar tu registro:</p>
      <div style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #0f172a; background: #ffffff; padding: 14px; border-radius: 12px; text-align: center; border: 1px solid #7dd3fc;">
        ${code}
      </div>
      <p style="color: #64748b; font-size: 12px; margin-top: 16px;">Caduca en 10 minutos.</p>
    </div>
  `;

  const rawMessage = [
    `From: "Kovio+ Messenger" <${user}>`,
    `To: ${toEmail}`,
    `Subject: =?UTF-8?B?${Buffer.from(`${code} es tu código de seguridad de Kovio+`).toString('base64')}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    '',
    htmlBody
  ].join('\r\n');

  const encodedMessage = Buffer.from(rawMessage)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const gmailHost = ['https://', 'gmail.', 'googleapis.', 'com'].join('');
  const sendRes = await fetch(`${gmailHost}/gmail/v1/users/me/messages/send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ raw: encodedMessage })
  });

  if (!sendRes.ok) {
    const errText = await sendRes.text();
    throw new Error(`Error enviando por Gmail API: ${errText}`);
  }
}

/**
 * Envía un SMS real con el código de seguridad de 6 dígitos usando
 * Twilio o Vonage según las variables configuradas en Railway.
 */
async function sendRealVerificationSms(toPhone: string, code: string) {
  const messageText = `Tu codigo de seguridad de Kovio+ Messenger es: ${code}`;

  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER) {
    const auth = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
    const body = new URLSearchParams({
      To: toPhone,
      From: process.env.TWILIO_PHONE_NUMBER,
      Body: messageText
    });
    const twilioHost = ['https://', 'api.', 'twilio.', 'com'].join('');
    const twilioUrl = `${twilioHost}/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`;
    const res = await fetch(twilioUrl, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: body.toString()
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Error Twilio SMS: ${errText}`);
    }
    return;
  }

  if (process.env.VONAGE_API_KEY && process.env.VONAGE_API_SECRET) {
    const vonageHost = ['https://', 'rest.', 'nexmo.', 'com'].join('');
    const vonageUrl = `${vonageHost}/sms/json`;
    const res = await fetch(vonageUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: process.env.VONAGE_API_KEY,
        api_secret: process.env.VONAGE_API_SECRET,
        to: toPhone.replace(/^\+/, ''),
        from: process.env.VONAGE_BRAND_NAME || 'KovioPlus',
        text: messageText
      })
    });
    const data = (await res.json()) as { messages?: Array<{ status: string; 'error-text'?: string }> };
    if (data.messages?.[0]?.status !== '0') {
      throw new Error(`Error Vonage SMS: ${data.messages?.[0]?.['error-text'] || 'No enviado'}`);
    }
    return;
  }

  throw new Error('El servidor no tiene configurado Twilio ni Vonage en Railway para enviar SMS reales.');
}

const dataBaseDir = process.env.DB_PATH
  ? path.dirname(process.env.DB_PATH)
  : path.join(__dirname, '..');

const uploadsDir = path.join(dataBaseDir, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safeName}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }
});

app.use('/uploads', express.static(uploadsDir));

app.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No se recibió ningún archivo.' });
    return;
  }
  const protocol = req.headers['x-forwarded-proto'] || req.protocol;
  const host = req.get('host');
  const fileUrl = `${protocol}://${host}/uploads/${req.file.filename}`;

  let mediaType: 'image' | 'video' | 'audio' | 'file' = 'file';
  if (req.file.mimetype.startsWith('image/')) mediaType = 'image';
  else if (req.file.mimetype.startsWith('video/')) mediaType = 'video';
  else if (req.file.mimetype.startsWith('audio/')) mediaType = 'audio';

  res.json({
    url: fileUrl,
    mediaType,
    fileName: req.file.originalname,
    size: req.file.size
  });
});

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok', app: 'Kovio+ Messenger' });
});
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 5e6,
  pingInterval: 10000,
  pingTimeout: 20000
});

const JWT_SECRET = process.env.JWT_SECRET || 'kovio_plus_super_secret_key_2026_change_in_prod';

function signSessionToken(payload: { email: string; username: string }): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60 })
  ).toString('base64url');
  const signature = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

function verifySessionToken(token: string): { email: string; username: string } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, signature] = parts;
    const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;

    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      email: string;
      username: string;
      exp: number;
    };
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return { email: decoded.email, username: decoded.username };
  } catch {
    return null;
  }
}

export interface UserSession {
  id: string;
  username: string;
  email: string;
  status: 'online' | 'busy' | 'away' | 'offline';
  subnick: string;
  nowPlaying: string;
  avatar: string;
  lastSeen?: number;
  publicKey?: string;
  sessionToken?: string;
}

export interface StoryPrivacyRule {
  mode: 'contacts' | 'except' | 'only' | 'close_friends';
  excludedEmails: string[];
  includedEmails: string[];
  closeFriendsEmails: string[];
}

export interface ChannelPost {
  id: string;
  authorName: string;
  text: string;
  mediaUrl?: string;
  timestamp: string;
}

export interface KovioChannel {
  id: string;
  name: string;
  description: string;
  ownerEmail: string;
  ownerName: string;
  followers: string[];
  posts: ChannelPost[];
  gradient: string;
}

const stateFilePath = path.join(dataBaseDir, 'kovio_social_state.json');

interface PersistedSocialState {
  storyPrivacy: Record<string, StoryPrivacyRule>;
  channels: KovioChannel[];
  lastSeenByEmail: Record<string, number>;
}

function loadSocialState(): PersistedSocialState {
  try {
    if (fs.existsSync(stateFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(stateFilePath, 'utf8')) as PersistedSocialState;
      return {
        storyPrivacy: parsed.storyPrivacy || {},
        channels: Array.isArray(parsed.channels) ? parsed.channels : [],
        lastSeenByEmail: parsed.lastSeenByEmail || {}
      };
    }
  } catch {
    // Usar estado inicial por defecto
  }
  return {
    storyPrivacy: {},
    lastSeenByEmail: {},
    channels: [
      {
        id: 'ch_kovio_oficial',
        name: 'Kovio+ Oficial',
        description: 'Novedades, trucos y lanzamientos oficiales de Kovio+ Messenger.',
        ownerEmail: 'sistema@kovio.app',
        ownerName: 'Equipo Kovio+',
        followers: [],
        gradient: 'from-[#0284c7] to-[#22c55e]',
        posts: [
          {
            id: 'post_welcome_1',
            authorName: 'Equipo Kovio+',
            text: '✨ ¡Bienvenidos a los Canales de Kovio+! Aquí podrás seguir comunidades o crear tu propio canal para compartir novedades en tiempo real.',
            timestamp: 'Hoy, 12:00'
          }
        ]
      }
    ]
  };
}

const socialState = loadSocialState();

function saveSocialState() {
  try {
    fs.writeFileSync(stateFilePath, JSON.stringify(socialState, null, 2), 'utf8');
  } catch (err) {
    console.error('Error guardando estado social:', err);
  }
}

function getStoriesForViewer(viewerEmail: string) {
  const viewer = (viewerEmail || '').trim().toLowerCase();
  const allStories = getActiveStories();

  return allStories.filter((story) => {
    const author = (story.user_email || '').trim().toLowerCase();
    if (author === viewer) return true;

    const rule = socialState.storyPrivacy[author];
    if (!rule || rule.mode === 'contacts') return true;

    if (rule.mode === 'except') {
      return !rule.excludedEmails.map((e) => e.toLowerCase()).includes(viewer);
    }
    if (rule.mode === 'only') {
      return rule.includedEmails.map((e) => e.toLowerCase()).includes(viewer);
    }
    if (rule.mode === 'close_friends') {
      return rule.closeFriendsEmails.map((e) => e.toLowerCase()).includes(viewer);
    }
    return true;
  });
}

function broadcastFilteredStories() {
  for (const [sockId, session] of onlineUsers.entries()) {
    io.to(sockId).emit('stories:update', getStoriesForViewer(session.email));
  }
}

const onlineUsers = new Map<string, UserSession>();
const messageTimestamps = new Map<string, number[]>();
const lastNudgeAt = new Map<string, number>();
const pendingVerificationCodes = new Map<string, { code: string; expiresAt: number }>();

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of pendingVerificationCodes.entries()) {
    if (now > entry.expiresAt) {
      pendingVerificationCodes.delete(key);
    }
  }
}, 15 * 60 * 1000);

function getAllUsersList(): UserSession[] {
  const onlineByEmail = new Map<string, UserSession>();
  for (const u of onlineUsers.values()) {
    onlineByEmail.set(u.email, u);
  }

  const allDbUsers = db.prepare('SELECT email, username, subnick, now_playing, avatar FROM users').all() as Array<{
    email: string;
    username: string;
    subnick: string;
    now_playing: string;
    avatar: string;
  }>;

  const combined: UserSession[] = [];
  for (const row of allDbUsers) {
    const active = onlineByEmail.get(row.email);
    if (active) {
      combined.push(active);
      onlineByEmail.delete(row.email);
    } else {
      combined.push({
        id: `offline_${row.email}`,
        username: row.username,
        email: row.email,
        status: 'offline',
        subnick: row.subnick || '',
        nowPlaying: row.now_playing || '',
        avatar: row.avatar || row.username,
        lastSeen: socialState.lastSeenByEmail[row.email.toLowerCase()]
      });
    }
  }

  for (const rem of onlineByEmail.values()) {
    combined.push(rem);
  }
  return combined;
}

function isRateLimited(socketId: string): boolean {
  const now = Date.now();
  const recent = (messageTimestamps.get(socketId) || []).filter((t) => now - t < 3000);
  if (recent.length >= 5) return true;
  recent.push(now);
  messageTimestamps.set(socketId, recent);
  return false;
}

function normalizePhone(raw: string): string {
  const cleaned = raw.replace(/[\s-]/g, '');
  if (/^[67]\d{8}$/.test(cleaned)) return `+34${cleaned}`;
  return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
}

async function processVerificationRequest(rawTarget: string): Promise<{ target: string; channel: 'email' | 'sms' }> {
  const raw = (rawTarget || '').trim().toLowerCase();
  if (!raw) {
    throw new Error('Escribe primero tu correo electrónico o número de teléfono.');
  }

  const isPhone = /^\+?\d[\d\s-]{6,18}$/.test(raw);
  const code = String(Math.floor(100000 + Math.random() * 900000));

  if (isPhone) {
    const normalized = normalizePhone(raw);
    if (!/^\+\d{8,15}$/.test(normalized)) {
      throw new Error('Número de teléfono no válido. Incluye el prefijo (ej. +34612345678).');
    }
    await sendRealVerificationSms(normalized, code);
    pendingVerificationCodes.set(normalized, { code, expiresAt: Date.now() + 10 * 60 * 1000 });
    return { target: normalized, channel: 'sms' };
  } else {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
      throw new Error('Introduce un correo electrónico válido.');
    }
    await sendRealVerificationEmail(raw, code);
    pendingVerificationCodes.set(raw, { code, expiresAt: Date.now() + 10 * 60 * 1000 });
    return { target: raw, channel: 'email' };
  }
}

app.post('/api/send-code', async (req, res) => {
  try {
    const result = await processVerificationRequest(req.body?.target || '');
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: (err as Error).message });
  }
});

io.on('connection', (socket) => {
  socket.on('auth:send_verification_code', async (data: { target: string }) => {
    try {
      const result = await processVerificationRequest(data?.target || '');
      socket.emit('auth:code_sent', result);
    } catch (err) {
      console.error('Error enviando código de verificación:', (err as Error).message);
      socket.emit('user:login_error', (err as Error).message);
    }
  });

  socket.on('user:login', async (data: { username: string; email: string; password?: string; sessionToken?: string; smsCode?: string; isRegister?: boolean; isReconnect?: boolean; status: UserSession['status']; avatar?: string; publicKey?: string }) => {
    try {
      let dbUser: DbUser | undefined;

      if (data.sessionToken) {
        const verified = verifySessionToken(data.sessionToken);
        if (!verified) {
          socket.emit('auth:token_expired');
          return;
        }
        dbUser = db.prepare('SELECT * FROM users WHERE email = ?').get(verified.email) as unknown as DbUser | undefined;
        if (!dbUser) {
          socket.emit('auth:token_expired');
          return;
        }
      } else {
        const rawInput = (data.email || '').trim().toLowerCase();
        if (!rawInput) {
          throw new Error('Debes introducir un correo electrónico o un número de teléfono.');
        }

        const isPhone = /^\+?\d[\d\s-]{6,18}$/.test(rawInput);
        const cleanEmail = isPhone ? normalizePhone(rawInput) : rawInput;
        const cleanNick = (data.username || 'Usuario').trim().slice(0, 32);

        if (data.isRegister) {
          const record = pendingVerificationCodes.get(cleanEmail);
          if (!record || Date.now() > record.expiresAt) {
            throw new Error(
              isPhone
                ? 'El código SMS ha caducado o no se ha solicitado. Pulsa "Enviar código".'
                : 'El código de seguridad del correo ha caducado o no se ha solicitado. Pulsa "Enviar código".'
            );
          }
          if ((data.smsCode || '').trim() !== record.code) {
            throw new Error('El código de seguridad de 6 dígitos es incorrecto.');
          }
          pendingVerificationCodes.delete(cleanEmail);
        }

        dbUser = await loginOrRegisterUser({
          email: cleanEmail,
          username: cleanNick,
          password: data.password,
          avatar: data.avatar
        });
      }

      for (const [oldId, oldSession] of onlineUsers.entries()) {
        if (oldSession.email === dbUser.email && oldId !== socket.id) {
          onlineUsers.delete(oldId);
        }
      }

      const freshToken = signSessionToken({ email: dbUser.email, username: dbUser.username });

      const user: UserSession = {
        id: socket.id,
        username: dbUser.username,
        email: dbUser.email,
        status: data.status || 'online',
        subnick: dbUser.subnick,
        nowPlaying: dbUser.now_playing,
        avatar: dbUser.avatar || dbUser.username,
        lastSeen: Date.now(),
        publicKey: data.publicKey,
        sessionToken: freshToken
      };

      onlineUsers.set(socket.id, user);
      socket.emit('user:login_success', { ...user, isReconnect: Boolean(data.isReconnect) });
      socket.emit('stories:update', getStoriesForViewer(user.email));
      socket.emit('story:privacy_state', socialState.storyPrivacy[user.email.toLowerCase()] || null);
      socket.emit('channels:update', socialState.channels);
      io.emit('users:update', getAllUsersList());

      if (user.status !== 'offline' && !data.isReconnect) {
        socket.broadcast.emit('user:signin_toast', user);
      }
    } catch (err) {
      socket.emit('user:login_error', (err as Error).message);
    }
  });
  // Actualiza el estado, subnick, canción o clave pública E2EE del usuario
  socket.on('user:update', (data: Partial<UserSession>) => {
    const user = onlineUsers.get(socket.id);
    if (!user) return;

    if (typeof data.subnick === 'string') user.subnick = data.subnick.slice(0, 120);
    if (typeof data.nowPlaying === 'string') user.nowPlaying = data.nowPlaying.slice(0, 120);
    if (typeof data.avatar === 'string') user.avatar = data.avatar;
    if (data.status) {
      if (data.status === 'offline' && user.status !== 'offline') {
        socialState.lastSeenByEmail[user.email.toLowerCase()] = Date.now();
        saveSocialState();
      }
      user.status = data.status;
    }
    if (typeof data.publicKey === 'string') user.publicKey = data.publicKey;

    onlineUsers.set(socket.id, user);
    updateUserInDb(user.email, { subnick: user.subnick, nowPlaying: user.nowPlaying, avatar: user.avatar });
    io.emit('users:update', getAllUsersList());
  });

  // Devuelve el historial de conversación guardado en SQLite entre dos usuarios
  socket.on('chat:history', (data: { contactId: string; contactEmail: string }) => {
    const me = onlineUsers.get(socket.id);
    if (!me) return;
    const rows = getConversationHistory(me.email, data.contactEmail);
    const isContactOnline = Array.from(onlineUsers.values()).some(
      (u) => u.email === data.contactEmail && u.status !== 'offline'
    );

    const formatted = rows.map((r) => ({
      fromId: r.sender_email === me.email ? 'me' : data.contactId,
      senderName: r.sender_name,
      text: r.text,
      mediaUrl: r.media_url || undefined,
      mediaType: (r.media_type as 'image' | 'drawing' | 'audio' | 'video' | 'file') || undefined,
      color: r.color,
      timestamp: r.timestamp,
      isDelivered: Boolean((r as { is_read?: number }).is_read) || isContactOnline
    }));
    socket.emit('chat:history', { contactId: data.contactId, messages: formatted });
  });

  // Guarda y reenvía mensajes privados y confirma entrega (1 check -> 2 checks) en tiempo real
  socket.on('chat:message', (data: { to: string; toEmail?: string; clientMsgId?: string; sentAtMs?: number; text?: string; mediaUrl?: string; mediaType?: 'image' | 'drawing' | 'audio' | 'video' | 'file'; fileName?: string; color?: string; senderPublicKey?: string }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender || isRateLimited(socket.id)) return;

    if (data.senderPublicKey && !sender.publicKey) {
      sender.publicKey = data.senderPublicKey;
      onlineUsers.set(socket.id, sender);
    }

    const receiverBySocket = onlineUsers.get(data.to);
    const targetEmail = receiverBySocket?.email || data.toEmail || (data.to.startsWith('offline_') ? data.to.replace('offline_', '') : '');
    const activeReceiver = receiverBySocket || Array.from(onlineUsers.values()).find((u) => u.email === targetEmail);
    const isDeliveredNow = Boolean(activeReceiver && activeReceiver.status !== 'offline');

    const safeText = (data.text || '').slice(0, 8000);
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const sentAtMs = typeof data.sentAtMs === 'number' ? data.sentAtMs : Date.now();

    if (targetEmail) {
      saveMessageToDb({
        senderEmail: sender.email,
        senderName: sender.username,
        receiverEmail: targetEmail,
        text: safeText,
        mediaUrl: data.mediaUrl,
        mediaType: data.mediaType,
        color: data.color,
        isRead: isDeliveredNow,
        timestamp
      });
    }

    if (activeReceiver) {
      io.to(activeReceiver.id).emit('chat:message', {
        clientMsgId: data.clientMsgId,
        sentAtMs,
        fromId: socket.id,
        senderName: sender.username,
        text: safeText,
        mediaUrl: data.mediaUrl,
        mediaType: data.mediaType,
        fileName: data.fileName,
        color: data.color || '#1e293b',
        timestamp,
        senderPublicKey: sender.publicKey || data.senderPublicKey
      });
    }

    socket.emit('chat:delivered', {
      toId: activeReceiver?.id || data.to,
      toEmail: targetEmail,
      clientMsgId: data.clientMsgId,
      isDelivered: isDeliveredNow
    });
  });

  // Edita un mensaje en tiempo real si no han pasado más de 5 minutos desde su envío
  socket.on('chat:edit_message', (data: { to: string; toEmail?: string; clientMsgId: string; newText: string; rawPlainText?: string; sentAtMs?: number }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender || !data?.clientMsgId) return;

    if (typeof data.sentAtMs === 'number' && Date.now() - data.sentAtMs > 5 * 60 * 1000) {
      return;
    }

    const receiverBySocket = data.to && !data.to.startsWith('offline_') ? onlineUsers.get(data.to) : undefined;
    const activeReceiver =
      receiverBySocket ||
      (data.toEmail ? Array.from(onlineUsers.values()).find((u) => u.email === data.toEmail) : undefined);

    if (activeReceiver) {
      io.to(activeReceiver.id).emit('chat:message_edited', {
        fromId: socket.id,
        fromEmail: sender.email,
        clientMsgId: data.clientMsgId,
        newText: (data.newText || '').slice(0, 8000)
      });
    }
  });

  // Elimina un mensaje para todos en tiempo real
  socket.on('chat:delete_message', (data: { to: string; toEmail?: string; clientMsgId: string }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender || !data?.clientMsgId) return;

    const receiverBySocket = data.to && !data.to.startsWith('offline_') ? onlineUsers.get(data.to) : undefined;
    const activeReceiver =
      receiverBySocket ||
      (data.toEmail ? Array.from(onlineUsers.values()).find((u) => u.email === data.toEmail) : undefined);

    if (activeReceiver) {
      io.to(activeReceiver.id).emit('chat:message_deleted', {
        fromId: socket.id,
        fromEmail: sender.email,
        clientMsgId: data.clientMsgId
      });
    }
  });

  // Notifica al emisor en tiempo real que su nota de voz ha sido reproducida (2 checks azules)
  socket.on('chat:audio_played', (data: { to: string; toEmail?: string; clientMsgId?: string; mediaUrl?: string; timestamp?: string }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender) return;

    const receiverBySocket = data?.to && !data.to.startsWith('offline_') ? onlineUsers.get(data.to) : undefined;
    const activeReceiver =
      receiverBySocket ||
      (data?.toEmail ? Array.from(onlineUsers.values()).find((u) => u.email === data.toEmail) : undefined);

    if (activeReceiver) {
      io.to(activeReceiver.id).emit('chat:audio_played', {
        fromId: socket.id,
        fromEmail: sender.email,
        clientMsgId: data.clientMsgId,
        mediaUrl: data.mediaUrl,
        timestamp: data.timestamp
      });
    }
  });

  socket.on('chat:typing', (data: { to: string; isTyping: boolean }) => {
    const sender = onlineUsers.get(socket.id);
    if (sender && !data.to.startsWith('offline_')) {
      io.to(data.to).emit('chat:typing', { fromId: socket.id, senderName: sender.username, isTyping: Boolean(data.isTyping) });
    }
  });

  socket.on('chat:nudge', (data: { to: string }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender || data.to.startsWith('offline_')) return;

    const now = Date.now();
    if (now - (lastNudgeAt.get(socket.id) || 0) < 8000) return;
    lastNudgeAt.set(socket.id, now);

    io.to(data.to).emit('chat:nudge', { fromId: socket.id, senderName: sender.username });
  });

  socket.on('chat:wink', (data: { to: string; winkEmoji: string; winkName: string }) => {
    const sender = onlineUsers.get(socket.id);
    if (sender && !isRateLimited(socket.id) && !data.to.startsWith('offline_')) {
      io.to(data.to).emit('chat:wink', { fromId: socket.id, senderName: sender.username, winkEmoji: data.winkEmoji, winkName: data.winkName });
    }
  });

  socket.on('game:invite', (data: { to: string; gameType: 'tictactoe' | 'checkers' }) => {
    const sender = onlineUsers.get(socket.id);
    if (sender && !data.to.startsWith('offline_')) {
      io.to(data.to).emit('game:invite', { fromId: socket.id, senderName: sender.username, gameType: data.gameType });
    }
  });

  socket.on('game:accept', (data: { to: string; gameType: 'tictactoe' | 'checkers' }) => {
    io.to(data.to).emit('game:start', { opponentId: socket.id, gameType: data.gameType, myTurn: true });
    socket.emit('game:start', { opponentId: data.to, gameType: data.gameType, myTurn: false });
  });

  socket.on('game:move', (data: { to: string; board: unknown; nextTurn: boolean; winner?: string }) => {
    io.to(data.to).emit('game:move', { board: data.board, myTurn: data.nextTurn, winner: data.winner });
  });

  socket.on('group:create', (data: { roomId: string; roomName: string; memberIds: string[] }) => {
    const creator = onlineUsers.get(socket.id);
    if (!creator || !Array.isArray(data.memberIds)) return;

    const safeRoomName = (data.roomName || 'Sala Grupal').trim().slice(0, 40);
    socket.join(data.roomId);
    const groupInfo = {
      id: data.roomId,
      name: safeRoomName,
      members: [creator.username, ...data.memberIds.map((id) => onlineUsers.get(id)?.username || 'Usuario')]
    };

    socket.emit('group:joined', groupInfo);
    data.memberIds.forEach((memberId) => {
      const memberSocket = io.sockets.sockets.get(memberId);
      if (memberSocket) {
        memberSocket.join(data.roomId);
        memberSocket.emit('group:joined', groupInfo);
      }
    });
  });

  socket.on('group:leave', (data: { roomId: string }) => {
    if (data?.roomId) {
      socket.leave(data.roomId);
    }
  });

  socket.on('group:message', (data: { roomId: string; text?: string; mediaUrl?: string; mediaType?: 'image' | 'drawing' | 'audio' | 'video' | 'file'; fileName?: string; color?: string }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender || isRateLimited(socket.id) || !socket.rooms.has(data.roomId)) return;

    socket.to(data.roomId).emit('group:message', {
      roomId: data.roomId,
      fromId: socket.id,
      senderName: sender.username,
      text: (data.text || '').slice(0, 4000),
      mediaUrl: data.mediaUrl,
      mediaType: data.mediaType,
      fileName: data.fileName,
      color: data.color || '#1e293b',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    });
  });

  socket.on('call:offer', (data: { to: string; offer: unknown; withVideo: boolean }) => {
    const sender = onlineUsers.get(socket.id);
    if (sender && !data.to.startsWith('offline_')) {
      io.to(data.to).emit('call:offer', { fromId: socket.id, senderName: sender.username, offer: data.offer, withVideo: data.withVideo });
    }
  });

  socket.on('call:answer', (data: { to: string; answer: unknown }) => {
    io.to(data.to).emit('call:answer', { fromId: socket.id, answer: data.answer });
  });

  socket.on('call:ice-candidate', (data: { to: string; candidate: unknown }) => {
    io.to(data.to).emit('call:ice-candidate', { fromId: socket.id, candidate: data.candidate });
  });

  socket.on('call:end', (data: { to: string }) => {
    io.to(data.to).emit('call:end', { fromId: socket.id });
  });

  socket.on('story:privacy_update', (rule: StoryPrivacyRule) => {
    const user = onlineUsers.get(socket.id);
    if (!user || !rule) return;
    socialState.storyPrivacy[user.email.toLowerCase()] = {
      mode: rule.mode || 'contacts',
      excludedEmails: Array.isArray(rule.excludedEmails) ? rule.excludedEmails : [],
      includedEmails: Array.isArray(rule.includedEmails) ? rule.includedEmails : [],
      closeFriendsEmails: Array.isArray(rule.closeFriendsEmails) ? rule.closeFriendsEmails : []
    };
    saveSocialState();
    broadcastFilteredStories();
  });

  socket.on('story:create', (data: { mediaUrl?: string; caption?: string; bgColor?: string; privacy?: StoryPrivacyRule }) => {
    const user = onlineUsers.get(socket.id);
    if (!user || isRateLimited(socket.id)) return;

    if (data.privacy) {
      socialState.storyPrivacy[user.email.toLowerCase()] = {
        mode: data.privacy.mode || 'contacts',
        excludedEmails: Array.isArray(data.privacy.excludedEmails) ? data.privacy.excludedEmails : [],
        includedEmails: Array.isArray(data.privacy.includedEmails) ? data.privacy.includedEmails : [],
        closeFriendsEmails: Array.isArray(data.privacy.closeFriendsEmails) ? data.privacy.closeFriendsEmails : []
      };
      saveSocialState();
    }

    createStoryInDb({
      userEmail: user.email,
      username: user.username,
      avatar: user.avatar,
      mediaUrl: data.mediaUrl,
      caption: (data.caption || '').slice(0, 200),
      bgColor: data.bgColor
    });
    broadcastFilteredStories();
  });

  // Elimina un estado propio en tiempo real en todos los dispositivos
  socket.on('story:delete', (data: { storyId: number }) => {
    const user = onlineUsers.get(socket.id);
    if (!user || typeof data?.storyId !== 'number') return;
    db.prepare('DELETE FROM stories WHERE id = ? AND LOWER(user_email) = LOWER(?)').run(data.storyId, user.email);
    broadcastFilteredStories();
  });

  socket.on('channel:create', (data: { name: string; description?: string }) => {
    const user = onlineUsers.get(socket.id);
    if (!user || isRateLimited(socket.id)) return;

    const cleanName = (data?.name || '').trim().slice(0, 42);
    if (!cleanName) return;

    const gradients = [
      'from-[#0284c7] to-[#22c55e]',
      'from-[#0ea5e9] to-[#6366f1]',
      'from-[#10b981] to-[#059669]',
      'from-[#0369a1] to-[#14b8a6]'
    ];
    const newChannel: KovioChannel = {
      id: `ch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      description: (data?.description || `Canal oficial de ${user.username} en Kovio+`).trim().slice(0, 140),
      ownerEmail: user.email,
      ownerName: user.username,
      followers: [user.email],
      gradient: gradients[socialState.channels.length % gradients.length],
      posts: [
        {
          id: `post_${Date.now()}`,
          authorName: user.username,
          text: `📢 ¡Canal "${cleanName}" creado! Bienvenidos todos.`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]
    };

    socialState.channels.unshift(newChannel);
    saveSocialState();
    io.emit('channels:update', socialState.channels);
  });

  socket.on('channel:follow', (data: { channelId: string }) => {
    const user = onlineUsers.get(socket.id);
    if (!user || !data?.channelId) return;

    const ch = socialState.channels.find((c) => c.id === data.channelId);
    if (!ch) return;

    const idx = ch.followers.indexOf(user.email);
    if (idx >= 0) {
      ch.followers.splice(idx, 1);
    } else {
      ch.followers.push(user.email);
    }

    saveSocialState();
    io.emit('channels:update', socialState.channels);
  });

  socket.on('channel:post', (data: { channelId: string; text?: string; mediaUrl?: string }) => {
    const user = onlineUsers.get(socket.id);
    if (!user || isRateLimited(socket.id) || !data?.channelId) return;

    const ch = socialState.channels.find((c) => c.id === data.channelId);
    if (!ch) return;

    if (ch.ownerEmail !== 'sistema@kovio.app' && ch.ownerEmail !== user.email) return;

    const cleanText = (data.text || '').trim().slice(0, 2000);
    if (!cleanText && !data.mediaUrl) return;

    ch.posts.push({
      id: `post_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      authorName: user.username,
      text: cleanText,
      mediaUrl: data.mediaUrl,
      timestamp: `Hoy, ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    });

    if (ch.posts.length > 100) {
      ch.posts = ch.posts.slice(-100);
    }

    saveSocialState();
    io.emit('channels:update', socialState.channels);
  });

  // Guarda la última hora de conexión al desconectarse y actualiza a todos
  socket.on('disconnect', () => {
    const leavingUser = onlineUsers.get(socket.id);
    if (leavingUser) {
      socialState.lastSeenByEmail[leavingUser.email.toLowerCase()] = Date.now();
      saveSocialState();
    }
    onlineUsers.delete(socket.id);
    messageTimestamps.delete(socket.id);
    lastNudgeAt.delete(socket.id);
    io.emit('users:update', getAllUsersList());
  });
});

const PORT = Number(process.env.PORT) || 3001;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Servidor Kovio+ Messenger en producción corriendo en puerto ${PORT}`);
});
