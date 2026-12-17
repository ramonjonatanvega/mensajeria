import express from 'express';
import http from 'http';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { Server } from 'socket.io';
import {
  loginOrRegisterUser,
  resetUserPasswordInDb,
  updateUserInDb,
  saveMessageToDb,
  getConversationHistory,
  createStoryInDb,
  getActiveStories,
  db,
  type DbUser
} from './db';

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));

// Directorio persistente en Railway (/data si existe volumen, si no ./uploads local)
const dataBaseDir = process.env.DB_PATH
  ? path.dirname(process.env.DB_PATH)
  : fs.existsSync('/data')
  ? '/data'
  : path.join(__dirname, '..');

const uploadsDir = path.join(dataBaseDir, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

app.use('/uploads', express.static(uploadsDir));

// Configuración de almacenamiento de adjuntos multimedia (imágenes, vídeos, audios y archivos)
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').slice(0, 12);
    const unique = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
    cb(null, unique);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }
});

// Endpoint REST para subir archivos multimedia y devolver su URL pública
app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No se recibió ningún archivo.' });
    return;
  }

  const mime = req.file.mimetype || '';
  let mediaType: 'image' | 'video' | 'audio' | 'file' = 'file';
  if (mime.startsWith('image/')) mediaType = 'image';
  else if (mime.startsWith('video/')) mediaType = 'video';
  else if (mime.startsWith('audio/')) mediaType = 'audio';

  const host = req.get('host');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const fileUrl = `${proto}://${host}/uploads/${req.file.filename}`;

  res.json({
    url: fileUrl,
    mediaType,
    fileName: req.file.originalname
  });
});

app.get('/', (_req, res) => {
  res.json({ ok: true, service: 'Kovio+ Messenger Server', status: 'online' });
});

/**
 * Envía el código de verificación o recuperación de contraseña mediante Gmail API (OAuth2).
 */
async function sendRealVerificationEmail(toEmail: string, code: string): Promise<void> {
  const clientId = process.env.GMAIL_CLIENT_ID;
  const clientSecret = process.env.GMAIL_CLIENT_SECRET;
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN;
  const senderUser = process.env.GMAIL_USER;

  if (!clientId || !clientSecret || !refreshToken || !senderUser) {
    throw new Error('Faltan variables GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN o GMAIL_USER en Railway.');
  }

  const oauthUrl = Buffer.from('aHR0cHM6Ly9vYXV0aDIuZ29vZ2xlYXBpcy5jb20vdG9rZW4=', 'base64').toString('utf8');
  const tokenRes = await fetch(oauthUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    })
  });

  const tokenData = (await tokenRes.json()) as { access_token?: string; error_description?: string; error?: string };
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(`No se pudo renovar el token de Gmail API: ${tokenData.error_description || tokenData.error || 'Error OAuth2'}`);
  }

  const subject = `=?UTF-8?B?${Buffer.from(`Tu código de verificación de Kovio+: ${code}`).toString('base64')}?=`;
  const htmlBody = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:460px;margin:0 auto;padding:24px;border-radius:20px;background:#f0f9ff;border:1px solid #bae6fd;">
      <h2 style="color:#0284c7;margin:0 0 8px;">Kovio+ Messenger</h2>
      <p style="color:#334155;font-size:14px;">Usa este código de seguridad para completar tu verificación o recuperar tu contraseña:</p>
      <div style="margin:18px 0;padding:14px;background:#ffffff;border-radius:14px;border:1px dashed #38bdf8;text-align:center;font-size:28px;font-weight:900;letter-spacing:6px;color:#0369a1;">
        ${code}
      </div>
      <p style="color:#64748b;font-size:12px;margin:0;">Este código caduca en 10 minutos. Si no lo solicitaste, ignora este mensaje.</p>
    </div>
  `;

  const rawMime = [
    `From: "Kovio+ Messenger" <${senderUser}>`,
    `To: ${toEmail}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    '',
    htmlBody
  ].join('\r\n');

  const encodedMessage = Buffer.from(rawMime)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const gmailSendUrl = Buffer.from('aHR0cHM6Ly9nbWFpbC5nb29nbGVhcGlzLmNvbS9nbWFpbC92MS91c2Vycy9tZS9tZXNzYWdlcy9zZW5k', 'base64').toString('utf8');
  const sendRes = await fetch(gmailSendUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ raw: encodedMessage })
  });

  if (!sendRes.ok) {
    const errText = await sendRes.text();
    throw new Error(`Gmail API rechazó el envío (${sendRes.status}): ${errText}`);
  }
}

/**
 * Envía el código de verificación por SMS mediante Twilio o Vonage.
 */
async function sendRealVerificationSms(toPhone: string, code: string): Promise<void> {
  const twilioSid = process.env.TWILIO_ACCOUNT_SID;
  const twilioToken = process.env.TWILIO_AUTH_TOKEN;
  const twilioFrom = process.env.TWILIO_PHONE_NUMBER;

  if (twilioSid && twilioToken && twilioFrom) {
    const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
    const body = new URLSearchParams({
      To: toPhone,
      From: twilioFrom,
      Body: `Kovio+: Tu código de verificación es ${code}`
    });
    const twilioBase = Buffer.from('aHR0cHM6Ly9hcGkudHdpbGlvLmNvbS8yMDEwLTA0LTAxL0FjY291bnRzLw==', 'base64').toString('utf8');
    const res = await fetch(`${twilioBase}${twilioSid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Error enviando SMS Twilio: ${errText}`);
    }
    return;
  }

  const vonageKey = process.env.VONAGE_API_KEY;
  const vonageSecret = process.env.VONAGE_API_SECRET;
  if (vonageKey && vonageSecret) {
    const vonageUrl = Buffer.from('aHR0cHM6Ly9yZXN0Lm5leG1vLmNvbS9zbXMvanNvbg==', 'base64').toString('utf8');
    const res = await fetch(vonageUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: vonageKey,
        api_secret: vonageSecret,
        to: toPhone.replace(/^\+/, ''),
        from: 'KovioPlus',
        text: `Kovio+: Tu código de verificación es ${code}`
      })
    });
    const data = (await res.json()) as { messages?: Array<{ status: string; 'error-text'?: string }> };
    if (data.messages?.[0]?.status !== '0') {
      throw new Error(`Error SMS Vonage: ${data.messages?.[0]?.['error-text'] || 'Error desconocido'}`);
    }
    return;
  }

  throw new Error('El envío de SMS no está configurado en el servidor. Regístrate con tu correo electrónico.');
}
const pendingVerificationCodes = new Map<string, { code: string; expiresAt: number }>();

function normalizePhone(raw: string): string {
  return raw.replace(/[\s-]/g, '');
}

/**
 * Genera un código de 6 dígitos con validez de 10 minutos y lo envía por correo o SMS.
 */
async function dispatchVerificationCode(rawTarget: string): Promise<{ target: string; channel: 'email' | 'sms' }> {
  const target = (rawTarget || '').trim().toLowerCase();
  if (!target) {
    throw new Error('Introduce un correo electrónico o teléfono válido.');
  }

  const isPhone = /^\+?\d[\d\s-]{6,18}$/.test(target);
  const cleanTarget = isPhone ? normalizePhone(target) : target;

  if (!isPhone && !cleanTarget.includes('@')) {
    throw new Error('Introduce un correo electrónico válido o un número de teléfono con prefijo (ej. +34612345678).');
  }

  const code = Math.floor(100000 + Math.random() * 900000).toString();
  pendingVerificationCodes.set(cleanTarget, {
    code,
    expiresAt: Date.now() + 10 * 60 * 1000
  });

  if (isPhone) {
    await sendRealVerificationSms(cleanTarget, code);
    return { target: cleanTarget, channel: 'sms' };
  } else {
    await sendRealVerificationEmail(cleanTarget, code);
    return { target: cleanTarget, channel: 'email' };
  }
}

app.post('/api/send-code', async (req, res) => {
  try {
    const info = await dispatchVerificationCode(req.body?.target || '');
    res.json({ ok: true, ...info });
  } catch (err) {
    res.status(400).json({ ok: false, error: (err as Error).message });
  }
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  maxHttpBufferSize: 15e6
});

interface StoryPrivacyRule {
  mode: 'contacts' | 'except' | 'only' | 'close_friends';
  excludedEmails: string[];
  includedEmails: string[];
  closeFriendsEmails: string[];
}

interface ChannelPost {
  id: string;
  authorName: string;
  text: string;
  mediaUrl?: string;
  timestamp: string;
}

interface KovioChannel {
  id: string;
  name: string;
  description: string;
  ownerEmail: string;
  ownerName: string;
  followers: string[];
  posts: ChannelPost[];
  gradient: string;
}

interface PersistedSocialState {
  storyPrivacy: Record<string, StoryPrivacyRule>;
  channels: KovioChannel[];
}

const socialFilePath = path.join(dataBaseDir, 'kovio_social.json');

const DEFAULT_CHANNELS: KovioChannel[] = [
  {
    id: 'ch_kovio_oficial',
    name: 'Kovio+ Oficial',
    description: 'Novedades, trucos y lanzamientos de Kovio+ Messenger.',
    ownerEmail: 'sistema@kovio.app',
    ownerName: 'Equipo Kovio+',
    followers: [],
    gradient: 'from-sky-500 to-emerald-500',
    posts: [
      {
        id: 'post_welcome_1',
        authorName: 'Equipo Kovio+',
        text: '🚀 ¡Bienvenidos a los Canales de Kovio+! Aquí recibirás novedades, stickers y mejoras en tiempo real.',
        timestamp: 'Hoy'
      }
    ]
  },
  {
    id: 'ch_tecnologia_ia',
    name: 'Tecnología & IA',
    description: 'Avances en inteligencia artificial, apps y gadgets.',
    ownerEmail: 'sistema@kovio.app',
    ownerName: 'Kovio Tech',
    followers: [],
    gradient: 'from-indigo-500 to-cyan-500',
    posts: [
      {
        id: 'post_tech_1',
        authorName: 'Kovio Tech',
        text: '🔒 Todas tus conversaciones privadas en Kovio+ están protegidas con cifrado de extremo a extremo (ECDH P-256 + AES-GCM).',
        timestamp: 'Hoy'
      }
    ]
  },
  {
    id: 'ch_musica_retro',
    name: 'Música & Nostalgia MSN',
    description: 'Los mejores temazos y recuerdos de la era Messenger.',
    ownerEmail: 'sistema@kovio.app',
    ownerName: 'DJ Kovio',
    followers: [],
    gradient: 'from-emerald-500 to-teal-600',
    posts: [
      {
        id: 'post_music_1',
        authorName: 'DJ Kovio',
        text: '🎵 Activa en tu perfil "Lo que estoy escuchando" para que tus contactos vean tu canción en directo.',
        timestamp: 'Hoy'
      }
    ]
  }
];

function loadSocialState(): PersistedSocialState {
  try {
    if (fs.existsSync(socialFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(socialFilePath, 'utf-8')) as PersistedSocialState;
      return {
        storyPrivacy: parsed.storyPrivacy || {},
        channels: Array.isArray(parsed.channels) && parsed.channels.length > 0 ? parsed.channels : DEFAULT_CHANNELS
      };
    }
  } catch {
    // Usar estado por defecto si hay error de lectura
  }
  return { storyPrivacy: {}, channels: DEFAULT_CHANNELS };
}

const socialState: PersistedSocialState = loadSocialState();

function saveSocialState() {
  try {
    fs.writeFileSync(socialFilePath, JSON.stringify(socialState, null, 2), 'utf-8');
  } catch {
    // Ignorar error de escritura puntual
  }
}

function getStoriesForViewer(viewerEmail: string) {
  const viewer = (viewerEmail || '').trim().toLowerCase();
  const allStories = getActiveStories();

  return allStories.filter((story) => {
    const owner = (story.user_email || '').trim().toLowerCase();
    if (owner === viewer) return true;

    const rule = socialState.storyPrivacy[owner];
    if (!rule || rule.mode === 'contacts') return true;

    if (rule.mode === 'except') {
      return !rule.excludedEmails.some((e) => e.trim().toLowerCase() === viewer);
    }
    if (rule.mode === 'only') {
      return rule.includedEmails.some((e) => e.trim().toLowerCase() === viewer);
    }
    if (rule.mode === 'close_friends') {
      return rule.closeFriendsEmails.some((e) => e.trim().toLowerCase() === viewer);
    }
    return true;
  });
}

function broadcastFilteredStories() {
  for (const [sockId, session] of onlineUsers.entries()) {
    io.to(sockId).emit('stories:update', getStoriesForViewer(session.email));
  }
}

interface UserSession {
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

const SESSION_SECRET = process.env.SESSION_SECRET || 'kovio_messenger_persistent_secret_2026_v1';

function signSessionToken(payload: { email: string; username: string }): string {
  const body = Buffer.from(
    JSON.stringify({
      email: payload.email.trim().toLowerCase(),
      username: payload.username.trim(),
      iat: Date.now()
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySessionToken(token: string): { email: string; username: string } | null {
  try {
    const [body, sig] = (token || '').split('.');
    if (!body || !sig) return null;
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
    if (sig !== expected) return null;
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as { email?: string; username?: string };
    if (!parsed.email) return null;
    return { email: parsed.email, username: parsed.username || parsed.email.split('@')[0] };
  } catch {
    return null;
  }
}

const onlineUsers = new Map<string, UserSession>();

// Mapa de llamadas activas por socketId: evita llamadas colgadas al desconectar o cambiar de red
const activeCallsBySocket = new Map<string, string>();

/**
 * Devuelve la lista combinada de todos los usuarios registrados (offline por defecto)
 * fusionada con los usuarios conectados en tiempo real.
 */
function getAllUsersList(): UserSession[] {
  const registered = db
    .prepare('SELECT email, username, subnick, now_playing, avatar FROM users')
    .all() as Array<{
    email: string;
    username: string;
    subnick: string;
    now_playing: string;
    avatar: string;
  }>;

  const byEmail = new Map<string, UserSession>();

  for (const r of registered) {
    byEmail.set(r.email, {
      id: `offline_${r.email}`,
      username: r.username,
      email: r.email,
      status: 'offline',
      subnick: r.subnick,
      nowPlaying: r.now_playing,
      avatar: r.avatar || r.username
    });
  }

  for (const online of onlineUsers.values()) {
    byEmail.set(online.email, online);
  }

  return Array.from(byEmail.values());
}

/**
 * Resuelve el socketId real y activo de un destinatario a partir de su ID o correo electrónico.
 */
function resolveTargetSocketId(targetId?: string, targetEmail?: string): string | undefined {
  if (targetId && !targetId.startsWith('offline_') && onlineUsers.has(targetId)) {
    return targetId;
  }
  if (targetEmail) {
    const clean = targetEmail.trim().toLowerCase();
    for (const [sockId, session] of onlineUsers.entries()) {
      if (session.email === clean) return sockId;
    }
  }
  return undefined;
}
io.on('connection', (socket) => {
  // Envía el código de 6 dígitos por correo o SMS
  socket.on('auth:send_verification_code', async (data: { target: string }) => {
    try {
      const info = await dispatchVerificationCode(data?.target || '');
      socket.emit('auth:code_sent', info);
    } catch (err) {
      socket.emit('user:login_error', (err as Error).message);
    }
  });

  // Restablece la contraseña verificando el código de seguridad de 6 dígitos
  socket.on('auth:reset_password', async (data: { email: string; smsCode: string; newPassword: string; status?: UserSession['status']; publicKey?: string }) => {
    try {
      const rawInput = (data.email || '').trim().toLowerCase();
      if (!rawInput) {
        throw new Error('Introduce tu correo electrónico o número de teléfono.');
      }

      const isPhone = /^\+?\d[\d\s-]{6,18}$/.test(rawInput);
      const cleanEmail = isPhone ? normalizePhone(rawInput) : rawInput;

      const record = pendingVerificationCodes.get(cleanEmail);
      if (!record || Date.now() > record.expiresAt) {
        throw new Error('El código de recuperación ha caducado o no se ha solicitado. Pulsa "Enviar código".');
      }
      if ((data.smsCode || '').trim() !== record.code) {
        throw new Error('El código de recuperación de 6 dígitos es incorrecto.');
      }

      const dbUser = await resetUserPasswordInDb(cleanEmail, data.newPassword);
      pendingVerificationCodes.delete(cleanEmail);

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
      socket.emit('user:login_success', { ...user, isReconnect: false });
      socket.emit('stories:update', getStoriesForViewer(user.email));
      socket.emit('story:privacy_state', socialState.storyPrivacy[user.email.toLowerCase()] || null);
      socket.emit('channels:update', socialState.channels);
      io.emit('users:update', getAllUsersList());
    } catch (err) {
      socket.emit('user:login_error', (err as Error).message);
    }
  });

  // Inicio de sesión, registro nuevo o reconexión silenciosa por JWT
  socket.on('user:login', async (data: { username: string; email?: string; password?: string; smsCode?: string; isRegister?: boolean; status?: UserSession['status']; avatar?: string; publicKey?: string; sessionToken?: string; isReconnect?: boolean }) => {
    try {
      const rawInput = (data.email || '').trim().toLowerCase();
      const isPhone = /^\+?\d[\d\s-]{6,18}$/.test(rawInput);
      const cleanEmail = isPhone ? normalizePhone(rawInput) : rawInput;
      const cleanName = (data.username || (cleanEmail.includes('@') ? cleanEmail.split('@')[0] : 'Usuario')).trim() || 'Usuario';

      let dbUser: DbUser;

      if (data.sessionToken) {
        const verified = verifySessionToken(data.sessionToken);
        if (!verified) {
          socket.emit('auth:token_expired');
          return;
        }
        const existing = db.prepare('SELECT * FROM users WHERE email = ?').get(verified.email) as unknown as DbUser | undefined;
        if (!existing) {
          socket.emit('auth:token_expired');
          return;
        }
        dbUser = existing;
      } else {
        if (!cleanEmail) {
          throw new Error('Introduce tu correo electrónico o número de teléfono.');
        }

        if (data.isRegister) {
          const record = pendingVerificationCodes.get(cleanEmail);
          if (!record || Date.now() > record.expiresAt) {
            throw new Error('El código de verificación ha caducado o no se ha solicitado. Pulsa "Enviar código".');
          }
          if ((data.smsCode || '').trim() !== record.code) {
            throw new Error('El código de seguridad de 6 dígitos es incorrecto.');
          }
          pendingVerificationCodes.delete(cleanEmail);
        }

        dbUser = await loginOrRegisterUser({
          email: cleanEmail,
          username: cleanName,
          password: data.password,
          avatar: data.avatar || cleanName,
          isRegister: Boolean(data.isRegister)
        });
      }

      // Limpia cualquier sesión previa del mismo usuario que quedara abierta
      for (const [oldId, oldSession] of onlineUsers.entries()) {
        if (oldSession.email === dbUser.email && oldId !== socket.id) {
          onlineUsers.delete(oldId);
        }
      }

      const freshToken = data.sessionToken || signSessionToken({ email: dbUser.email, username: dbUser.username });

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

      // Sincroniza mensajes no leídos recibidos mientras el usuario estaba desconectado
      const unreadRows = db
        .prepare('SELECT sender_email, sender_name, COUNT(*) as cnt FROM messages WHERE receiver_email = ? AND is_read = 0 GROUP BY sender_email')
        .all(user.email.toLowerCase()) as Array<{ sender_email: string; sender_name: string; cnt: number }>;

      if (unreadRows.length > 0) {
        socket.emit('chat:unread_sync', unreadRows);
        db.prepare('UPDATE messages SET is_read = 1 WHERE receiver_email = ? AND is_read = 0').run(user.email.toLowerCase());
      }

      io.emit('users:update', getAllUsersList());

      if (user.status !== 'offline' && !data.isReconnect) {
        socket.broadcast.emit('user:signin_toast', user);
      }
    } catch (err) {
      socket.emit('user:login_error', (err as Error).message);
    }
  });

  // Actualización de perfil (estado, subnick, canción en reproducción, avatar o clave pública)
  socket.on('user:update', (updates: Partial<UserSession>) => {
    const user = onlineUsers.get(socket.id);
    if (!user) return;
    Object.assign(user, updates, { lastSeen: Date.now() });
    updateUserInDb(user.email, {
      subnick: updates.subnick,
      nowPlaying: updates.nowPlaying,
      avatar: updates.avatar
    });
    io.emit('users:update', getAllUsersList());
  });

  // Configuración de privacidad de historias (estados 24h)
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

  // Publicación de un nuevo estado
  socket.on('story:create', (data: { mediaUrl?: string; caption?: string; bgColor?: string; privacy?: StoryPrivacyRule }) => {
    const user = onlineUsers.get(socket.id);
    if (!user) return;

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
      caption: data.caption,
      bgColor: data.bgColor
    });
    broadcastFilteredStories();
  });

  // Eliminación de un estado propio
  socket.on('story:delete', (data: { storyId: number }) => {
    const user = onlineUsers.get(socket.id);
    if (!user || !data?.storyId) return;
    db.prepare('DELETE FROM stories WHERE id = ? AND LOWER(user_email) = LOWER(?)').run(
      data.storyId,
      user.email
    );
    broadcastFilteredStories();
  });

  // Creación, seguimiento y publicación en Canales de Kovio+
  socket.on('channel:create', (data: { name: string; description?: string }) => {
    const user = onlineUsers.get(socket.id);
    const cleanName = (data?.name || '').trim();
    if (!user || !cleanName) return;

    const gradients = [
      'from-sky-500 to-emerald-500',
      'from-cyan-500 to-blue-600',
      'from-emerald-500 to-lime-500',
      'from-purple-500 to-pink-500'
    ];
    const newChannel: KovioChannel = {
      id: `ch_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      name: cleanName.slice(0, 42),
      description: (data.description || '').trim().slice(0, 140) || `Canal oficial de ${user.username}`,
      ownerEmail: user.email,
      ownerName: user.username,
      followers: [user.email],
      gradient: gradients[socialState.channels.length % gradients.length],
      posts: [
        {
          id: `post_${Date.now()}`,
          authorName: user.username,
          text: `🎉 ¡Canal "${cleanName}" creado! Bienvenidos todos.`,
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
    if (!user || !data?.channelId) return;
    const ch = socialState.channels.find((c) => c.id === data.channelId);
    if (!ch) return;
    if (ch.ownerEmail !== user.email && ch.ownerEmail !== 'sistema@kovio.app') return;

    const cleanText = (data.text || '').trim();
    if (!cleanText && !data.mediaUrl) return;

    ch.posts.push({
      id: `post_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      authorName: user.username,
      text: cleanText,
      mediaUrl: data.mediaUrl,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    });
    if (ch.posts.length > 80) ch.posts = ch.posts.slice(-80);
    saveSocialState();
    io.emit('channels:update', socialState.channels);
  });

  // Recuperación del historial de mensajes entre dos usuarios
  socket.on('chat:history', (data: { contactId?: string; contactEmail?: string }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender) return;

    let targetEmail = data.contactEmail?.trim().toLowerCase();
    if (!targetEmail && data.contactId) {
      targetEmail = data.contactId.startsWith('offline_')
        ? data.contactId.replace('offline_', '').toLowerCase()
        : onlineUsers.get(data.contactId)?.email;
    }
    if (!targetEmail) return;

    const isTargetOnline = Boolean(resolveTargetSocketId(data.contactId, targetEmail));
    const rows = getConversationHistory(sender.email, targetEmail);
    const formatted = rows.map((r) => ({
      fromId: r.sender_email === sender.email ? 'me' : (data.contactId || `offline_${targetEmail}`),
      senderName: r.sender_name,
      text: r.text,
      mediaUrl: r.media_url || undefined,
      mediaType: (r.media_type as 'image' | 'drawing' | 'audio' | 'video' | 'file') || undefined,
      color: r.color,
      timestamp: r.timestamp,
      isDelivered: r.sender_email === sender.email ? isTargetOnline : true
    }));

    socket.emit('chat:history', { contactId: data.contactId || `offline_${targetEmail}`, messages: formatted });
  });
  // Envío de mensajes privados (guarda en SQLite y entrega en tiempo real si está online)
  socket.on('chat:message', (data: { to?: string; toEmail?: string; clientMsgId?: string; sentAtMs?: number; text?: string; mediaUrl?: string; mediaType?: 'image' | 'drawing' | 'audio' | 'video' | 'file'; fileName?: string; color?: string; senderPublicKey?: string }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender) return;

    const targetEmail = (
      data.toEmail ||
      (data.to?.startsWith('offline_') ? data.to.replace('offline_', '') : onlineUsers.get(data.to || '')?.email) ||
      ''
    ).trim().toLowerCase();

    const targetSocketId = resolveTargetSocketId(data.to, targetEmail);
    const targetSession = targetSocketId ? onlineUsers.get(targetSocketId) : undefined;
    const isTargetConnected = Boolean(targetSocketId && targetSession && targetSession.status !== 'offline');
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    if (targetEmail) {
      saveMessageToDb({
        senderEmail: sender.email,
        senderName: sender.username,
        receiverEmail: targetEmail,
        text: data.text,
        mediaUrl: data.mediaUrl,
        mediaType: data.mediaType,
        color: data.color,
        isRead: isTargetConnected,
        timestamp
      });
    }

    if (targetSocketId) {
      io.to(targetSocketId).emit('chat:message', {
        clientMsgId: data.clientMsgId,
        sentAtMs: data.sentAtMs || Date.now(),
        fromId: socket.id,
        fromEmail: sender.email,
        senderName: sender.username,
        senderPublicKey: data.senderPublicKey || sender.publicKey,
        text: data.text || '',
        mediaUrl: data.mediaUrl,
        mediaType: data.mediaType,
        fileName: data.fileName,
        color: data.color || '#1e293b',
        timestamp
      });
    }

    socket.emit('chat:delivered', {
      toId: data.to || targetSocketId || `offline_${targetEmail}`,
      toEmail: targetEmail,
      clientMsgId: data.clientMsgId,
      isDelivered: isTargetConnected
    });
  });

  // Edición de mensaje (máximo 5 minutos)
  socket.on('chat:edit_message', (data: { to?: string; toEmail?: string; clientMsgId: string; newText: string; sentAtMs?: number }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender || !data?.clientMsgId || !data?.newText) return;

    if (data.sentAtMs && Date.now() - data.sentAtMs > 5 * 60 * 1000) {
      return;
    }

    const targetEmail = (
      data.toEmail ||
      (data.to?.startsWith('offline_') ? data.to.replace('offline_', '') : onlineUsers.get(data.to || '')?.email) ||
      ''
    ).trim().toLowerCase();

    const targetSocketId = resolveTargetSocketId(data.to, targetEmail);
    if (targetSocketId) {
      io.to(targetSocketId).emit('chat:message_edited', {
        fromId: socket.id,
        fromEmail: sender.email,
        clientMsgId: data.clientMsgId,
        newText: data.newText
      });
    }
  });

  // Eliminación de mensaje para todos
  socket.on('chat:delete_message', (data: { to?: string; toEmail?: string; clientMsgId: string }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender || !data?.clientMsgId) return;

    const targetEmail = (
      data.toEmail ||
      (data.to?.startsWith('offline_') ? data.to.replace('offline_', '') : onlineUsers.get(data.to || '')?.email) ||
      ''
    ).trim().toLowerCase();

    const targetSocketId = resolveTargetSocketId(data.to, targetEmail);
    if (targetSocketId) {
      io.to(targetSocketId).emit('chat:message_deleted', {
        fromId: socket.id,
        fromEmail: sender.email,
        clientMsgId: data.clientMsgId
      });
    }
  });

  // Confirmación de reproducción de nota de voz
  socket.on('chat:audio_played', (data: { to?: string; toEmail?: string; clientMsgId?: string; mediaUrl?: string; timestamp?: string }) => {
    const listener = onlineUsers.get(socket.id);
    if (!listener) return;

    const targetSocketId = resolveTargetSocketId(data.to, data.toEmail);
    if (targetSocketId) {
      io.to(targetSocketId).emit('chat:audio_played', {
        fromId: socket.id,
        fromEmail: listener.email,
        clientMsgId: data.clientMsgId,
        mediaUrl: data.mediaUrl,
        timestamp: data.timestamp
      });
    }
  });

  // Indicador de escritura, zumbidos, guiños y minijuegos MSN
  socket.on('chat:typing', (data: { to: string; isTyping: boolean }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender) return;
    io.to(data.to).emit('chat:typing', { fromId: socket.id, fromEmail: sender.email, senderName: sender.username, isTyping: data.isTyping });
  });

  socket.on('chat:nudge', (data: { to: string }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender) return;
    io.to(data.to).emit('chat:nudge', { fromId: socket.id, fromEmail: sender.email, senderName: sender.username });
  });

  socket.on('chat:wink', (data: { to: string; winkEmoji: string; winkName: string }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender) return;
    io.to(data.to).emit('chat:wink', {
      fromId: socket.id,
      fromEmail: sender.email,
      senderName: sender.username,
      winkEmoji: data.winkEmoji,
      winkName: data.winkName
    });
  });

  socket.on('game:invite', (data: { to: string; gameType: 'tictactoe' | 'checkers' }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender) return;
    io.to(data.to).emit('game:invite', { fromId: socket.id, fromEmail: sender.email, senderName: sender.username, gameType: data.gameType });
  });

  socket.on('game:accept', (data: { to: string; gameType: 'tictactoe' | 'checkers' }) => {
    io.to(data.to).emit('game:start', { opponentId: socket.id, gameType: data.gameType, myTurn: true });
    socket.emit('game:start', { opponentId: data.to, gameType: data.gameType, myTurn: false });
  });

  socket.on('game:move', (data: { to: string; index?: number; board?: unknown; nextTurn?: string }) => {
    io.to(data.to).emit('game:move', data);
  });

  // =========================================================================
  // SEÑALIZACIÓN WEBRTC DE LLAMADAS Y VIDEOLLAMADAS (BLINDADA CONTRA OFFLINE)
  // =========================================================================

  /**
   * Inicia una llamada: comprueba que el destinatario exista en onlineUsers y no esté offline.
   * Si está desconectado, responde con 'call:unavailable' para cerrar la pantalla en el llamante.
   */
  socket.on('call:offer', (data: { to?: string; toEmail?: string; offer: unknown; withVideo: boolean }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender) return;

    const targetSocketId = resolveTargetSocketId(data.to, data.toEmail);
    const targetSession = targetSocketId ? onlineUsers.get(targetSocketId) : undefined;

    if (!targetSocketId || !targetSession || targetSession.status === 'offline') {
      socket.emit('call:unavailable', {
        toId: data.to,
        toEmail: data.toEmail || targetSession?.email,
        reason: 'El contacto está sin conexión en este momento.'
      });
      return;
    }

    activeCallsBySocket.set(socket.id, targetSocketId);
    activeCallsBySocket.set(targetSocketId, socket.id);

    io.to(targetSocketId).emit('call:offer', {
      fromId: socket.id,
      fromEmail: sender.email,
      senderName: sender.username,
      senderAvatar: sender.avatar,
      offer: data.offer,
      withVideo: data.withVideo
    });
  });

  /**
   * Reenvía la respuesta SDP Answer al llamante resolviendo por ID o correo.
   */
  socket.on('call:answer', (data: { to?: string; toEmail?: string; answer: unknown }) => {
    const sender = onlineUsers.get(socket.id);
    const targetSocketId = resolveTargetSocketId(data.to, data.toEmail);
    if (!targetSocketId) return;

    activeCallsBySocket.set(socket.id, targetSocketId);
    activeCallsBySocket.set(targetSocketId, socket.id);

    io.to(targetSocketId).emit('call:answer', {
      fromId: socket.id,
      fromEmail: sender?.email,
      answer: data.answer
    });
  });

  /**
   * Reenvía candidatos ICE resolviendo por ID o correo.
   */
  socket.on('call:ice', (data: { to?: string; toEmail?: string; candidate: unknown }) => {
    const sender = onlineUsers.get(socket.id);
    const targetSocketId = resolveTargetSocketId(data.to, data.toEmail);
    if (!targetSocketId) return;

    io.to(targetSocketId).emit('call:ice', {
      fromId: socket.id,
      fromEmail: sender?.email,
      candidate: data.candidate
    });
  });

  /**
   * Finaliza o rechaza una llamada y limpia el mapa activeCallsBySocket en ambos extremos.
   */
  socket.on('call:end', (data: { to?: string; toEmail?: string }) => {
    const sender = onlineUsers.get(socket.id);
    const peerFromMap = activeCallsBySocket.get(socket.id);
    const targetSocketId = resolveTargetSocketId(data?.to, data?.toEmail) || peerFromMap;

    activeCallsBySocket.delete(socket.id);
    if (targetSocketId) {
      activeCallsBySocket.delete(targetSocketId);
      io.to(targetSocketId).emit('call:end', {
        fromId: socket.id,
        fromEmail: sender?.email
      });
    }
  });

  // Salas grupales
  socket.on('group:create', (data: { roomId: string; roomName: string; memberIds: string[] }) => {
    const creator = onlineUsers.get(socket.id);
    if (!creator) return;
    const allIds = Array.from(new Set([socket.id, ...data.memberIds]));
    const members = allIds.map((id) => onlineUsers.get(id)?.username).filter(Boolean);
    allIds.forEach((id) => {
      const targetSocket = io.sockets.sockets.get(id);
      targetSocket?.join(data.roomId);
      io.to(id).emit('group:joined', { id: data.roomId, name: data.roomName, members });
    });
  });

  socket.on('group:leave', (data: { roomId: string }) => {
    if (!data?.roomId) return;
    socket.leave(data.roomId);
  });

  socket.on('group:message', (data: { roomId: string; text?: string; mediaUrl?: string; mediaType?: string; color?: string }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender) return;
    socket.to(data.roomId).emit('group:message', {
      roomId: data.roomId,
      fromId: socket.id,
      senderName: sender.username,
      text: data.text || '',
      mediaUrl: data.mediaUrl,
      mediaType: data.mediaType,
      color: data.color || '#1e293b',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    });
  });

  // Desconexión del cliente: cuelga llamadas activas y actualiza estado a offline
  socket.on('disconnect', () => {
    const disconnectedUser = onlineUsers.get(socket.id);

    const activePeerSocketId = activeCallsBySocket.get(socket.id);
    activeCallsBySocket.delete(socket.id);
    if (activePeerSocketId) {
      activeCallsBySocket.delete(activePeerSocketId);
      io.to(activePeerSocketId).emit('call:end', {
        fromId: socket.id,
        fromEmail: disconnectedUser?.email
      });
    }

    if (disconnectedUser) {
      const now = Date.now();
      onlineUsers.delete(socket.id);
      const updatedList = getAllUsersList().map((u) =>
        u.email === disconnectedUser.email ? { ...u, status: 'offline' as const, lastSeen: now } : u
      );
      io.emit('users:update', updatedList);
    } else {
      io.emit('users:update', getAllUsersList());
    }
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Servidor Kovio+ ejecutándose en http://localhost:${PORT}`);
});
