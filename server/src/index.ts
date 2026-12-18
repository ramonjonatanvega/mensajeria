// ============================================================================
// PARTE 1 DE 2: server/src/index.ts - Express, Cloudflare Calls TURN, Gmail, SMS y FCM
// ============================================================================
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
  deleteUserAccountInDb,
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

// Genera credenciales TURN dinámicas de Cloudflare Calls (Realtime) para 4G/5G/H+
app.get('/api/turn-credentials', async (_req, res) => {
  const tokenId = process.env.CLOUDFLARE_TURN_TOKEN_ID;
  const apiToken = process.env.CLOUDFLARE_TURN_API_TOKEN;

  const fallbackServers = [
    { urls: 'stun:cloudflare.com' },
    { urls: 'stun:google.com' }
  ];

  if (!tokenId || !apiToken) {
    res.json({ iceServers: fallbackServers });
    return;
  }

  try {
    const cfUrl = Buffer.from(
      'aHR0cHM6Ly9ydGMubGl2ZS5jbG91ZGZsYXJlLmNvbS92MS90dXJuL2tleXMv',
      'base64'
    ).toString('utf8');

    const cfRes = await fetch(`${cfUrl}${tokenId}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ ttl: 86400 })
    });

    if (!cfRes.ok) {
      throw new Error(`Cloudflare TURN error ${cfRes.status}`);
    }

    const cfData = (await cfRes.json()) as { iceServers?: unknown[] };
    res.json({
      iceServers: Array.isArray(cfData.iceServers) && cfData.iceServers.length > 0
        ? cfData.iceServers
        : fallbackServers
    });
  } catch {
    res.json({ iceServers: fallbackServers });
  }
});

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

async function sendRealVerificationSms(toPhone: string, code: string): Promise<'twilio_verify' | 'standard'> {
  const twilioSid = process.env.TWILIO_ACCOUNT_SID;
  const twilioToken = process.env.TWILIO_AUTH_TOKEN;
  const twilioVerifySid = process.env.TWILIO_VERIFY_SERVICE_SID;
  const twilioFrom = process.env.TWILIO_PHONE_NUMBER;

  if (twilioSid && twilioToken && twilioVerifySid) {
    const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
    const body = new URLSearchParams({ To: toPhone, Channel: 'sms' });
    const verifyBase = Buffer.from('aHR0cHM6Ly92ZXJpZnkudHdpbGlvLmNvbS92Mi9TZXJ2aWNlcy8=', 'base64').toString('utf8');
    const res = await fetch(`${verifyBase}${twilioVerifySid}/Verifications`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Error Twilio Verify: ${errText}`);
    }
    return 'twilio_verify';
  }

  if (twilioSid && twilioToken && twilioFrom) {
    const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
    const body = new URLSearchParams({
      To: toPhone,
      From: twilioFrom,
      Body: `Your Kovio verification code is: ${code}`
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
      if (errText.includes('572006')) {
        throw new Error('Tu cuenta Twilio es Trial: crea un Verify Service en twilio.com y añade TWILIO_VERIFY_SERVICE_SID en Railway, o regístrate con tu correo electrónico.');
      }
      throw new Error(`Error enviando SMS Twilio: ${errText}`);
    }
    return 'standard';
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
    return 'standard';
  }

  throw new Error('El envío de SMS no está configurado en el servidor. Regístrate con tu correo electrónico.');
}

async function verifyVerificationCode(cleanTarget: string, inputCode: string, pendingMap: Map<string, { code: string; expiresAt: number; mode?: 'twilio_verify' | 'standard' }>): Promise<void> {
  const codeTrimmed = (inputCode || '').trim();
  if (codeTrimmed.length !== 6) {
    throw new Error('Introduce el código de seguridad de 6 dígitos.');
  }

  const record = pendingMap.get(cleanTarget);
  if (!record || Date.now() > record.expiresAt) {
    throw new Error('El código de verificación ha caducado o no se ha solicitado. Pulsa "Enviar código".');
  }

  if (record.mode === 'twilio_verify') {
    const twilioSid = process.env.TWILIO_ACCOUNT_SID!;
    const twilioToken = process.env.TWILIO_AUTH_TOKEN!;
    const twilioVerifySid = process.env.TWILIO_VERIFY_SERVICE_SID!;
    const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
    const verifyBase = Buffer.from('aHR0cHM6Ly92ZXJpZnkudHdpbGlvLmNvbS92Mi9TZXJ2aWNlcy8=', 'base64').toString('utf8');

    const res = await fetch(`${verifyBase}${twilioVerifySid}/VerificationCheck`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        To: cleanTarget,
        Code: codeTrimmed
      })
    });
    const checkData = (await res.json()) as { status?: string };
    if (!res.ok || checkData.status !== 'approved') {
      throw new Error('El código SMS de 6 dígitos es incorrecto.');
    }
    pendingMap.delete(cleanTarget);
    return;
  }

  if (codeTrimmed !== record.code) {
    throw new Error('El código de seguridad de 6 dígitos es incorrecto.');
  }
  pendingMap.delete(cleanTarget);
}

const pendingVerificationCodes = new Map<string, { code: string; expiresAt: number; mode?: 'twilio_verify' | 'standard' }>();

function normalizePhone(raw: string): string {
  return raw.replace(/[\s-]/g, '');
}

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

  if (isPhone) {
    const mode = await sendRealVerificationSms(cleanTarget, code);
    pendingVerificationCodes.set(cleanTarget, {
      code,
      expiresAt: Date.now() + 10 * 60 * 1000,
      mode
    });
    return { target: cleanTarget, channel: 'sms' };
  } else {
    pendingVerificationCodes.set(cleanTarget, {
      code,
      expiresAt: Date.now() + 10 * 60 * 1000,
      mode: 'standard'
    });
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
  maxHttpBufferSize: 15e6,
  pingTimeout: 45000,
  pingInterval: 15000
});
// ============================================================================
// PARTE 2 DE 2 (A): Historias, Canales, Sesiones y Push FCM con suma en llamadas
// ============================================================================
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
  allowSubscribersPost?: boolean;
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
    allowSubscribersPost: false,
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
    allowSubscribersPost: false,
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
    allowSubscribersPost: false,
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
    // Usar estado por defecto
  }
  return { storyPrivacy: {}, channels: DEFAULT_CHANNELS };
}

const socialState: PersistedSocialState = loadSocialState();

function saveSocialState() {
  try {
    fs.writeFileSync(socialFilePath, JSON.stringify(socialState, null, 2), 'utf-8');
  } catch {
    // Ignorar error puntual
  }
}

const pushTokensFilePath = path.join(dataBaseDir, 'kovio_push_tokens.json');

function loadPushTokens(): Record<string, string[]> {
  try {
    if (fs.existsSync(pushTokensFilePath)) {
      return JSON.parse(fs.readFileSync(pushTokensFilePath, 'utf-8')) as Record<string, string[]>;
    }
  } catch {
    // Ignorar error puntual
  }
  return {};
}

const pushTokensByEmail: Record<string, string[]> = loadPushTokens();

function savePushTokens() {
  try {
    fs.writeFileSync(pushTokensFilePath, JSON.stringify(pushTokensByEmail, null, 2), 'utf-8');
  } catch {
    // Ignorar error puntual
  }
}

function registerUserPushToken(email: string, token: string) {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanToken = (token || '').trim();
  if (!cleanEmail || !cleanToken) return;

  const existing = pushTokensByEmail[cleanEmail] || [];
  if (!existing.includes(cleanToken)) {
    pushTokensByEmail[cleanEmail] = [...existing.slice(-2), cleanToken];
    savePushTokens();
  }
}

async function getFirebaseAccessToken(): Promise<string | null> {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY;

  if (!projectId || !clientEmail || !rawPrivateKey) return null;

  const privateKey = rawPrivateKey.replace(/\\n/g, '\n');
  const now = Math.floor(Date.now() / 1000);
  const fcmScope = Buffer.from('aHR0cHM6Ly93d3cuZ29vZ2xlYXBpcy5jb20vYXV0aC9maXJlYmFzZS5tZXNzYWdpbmc=', 'base64').toString('utf8');
  const oauthAud = Buffer.from('aHR0cHM6Ly9vYXV0aDIuZ29vZ2xlYXBpcy5jb20vdG9rZW4=', 'base64').toString('utf8');

  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claimSet = Buffer.from(
    JSON.stringify({
      iss: clientEmail,
      scope: fcmScope,
      aud: oauthAud,
      iat: now,
      exp: now + 3600
    })
  ).toString('base64url');

  const signInput = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signInput);
  const signature = signer.sign(privateKey, 'base64url');
  const jwt = `${signInput}.${signature}`;

  const res = await fetch(oauthAud, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    })
  });

  if (!res.ok) return null;
  const data = (await res.json()) as { access_token?: string };
  return data.access_token || null;
}

async function sendPushNotificationToUser(
  targetEmail: string,
  payload: {
    title: string;
    body: string;
    isCall?: boolean;
    senderEmail?: string;
    senderName?: string;
    unreadCount?: number;
  }
) {
  const cleanEmail = (targetEmail || '').trim().toLowerCase();
  const tokens = pushTokensByEmail[cleanEmail];
  if (!tokens || tokens.length === 0) return;

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const accessToken = await getFirebaseAccessToken();
  if (!projectId || !accessToken) return;

  const fcmBase = Buffer.from('aHR0cHM6Ly9mY20uZ29vZ2xlYXBpcy5jb20vdjEvcHJvamVjdHMv', 'base64').toString('utf8');
  const fcmEndpoint = `${fcmBase}${projectId}/messages:send`;
  const invalidTokens: string[] = [];

  for (const deviceToken of tokens) {
    try {
      const res = await fetch(fcmEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          message: {
            token: deviceToken,
            android: {
              priority: 'HIGH',
              ttl: payload.isCall ? '35s' : '86400s'
            },
            data: {
              title: payload.title,
              body: payload.body,
              isCall: payload.isCall ? 'true' : 'false',
              senderEmail: payload.senderEmail || '',
              senderName: payload.senderName || '',
              unreadCount: String(payload.unreadCount || 1)
            }
          }
        })
      });

      if (!res.ok) {
        const errBody = await res.text();
        if (errBody.includes('UNREGISTERED') || errBody.includes('INVALID_ARGUMENT')) {
          invalidTokens.push(deviceToken);
        }
      }
    } catch {
      // Ignorar error puntual
    }
  }

  if (invalidTokens.length > 0) {
    pushTokensByEmail[cleanEmail] = tokens.filter((t) => !invalidTokens.includes(t));
    savePushTokens();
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
const activeCallsBySocket = new Map<string, string>();
const pendingCallsByEmail = new Map<string, {
  fromId: string;
  fromEmail: string;
  senderName: string;
  senderAvatar: string;
  offer: unknown;
  withVideo: boolean;
  expiresAt: number;
}>();
const pendingIceByEmail = new Map<string, Array<{ fromId: string; fromEmail?: string; candidate: unknown; expiresAt: number }>>();
const activeGroupCalls = new Map<string, Set<string>>();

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
// ============================================================================
// PARTE 2 DE 2 (B): Socket.IO, Push con suma en llamadas/perdidas y Cloudflare TURN
// ============================================================================
io.on('connection', (socket) => {
  socket.on('auth:send_verification_code', async (data: { target: string }) => {
    try {
      const info = await dispatchVerificationCode(data?.target || '');
      socket.emit('auth:code_sent', info);
    } catch (err) {
      socket.emit('user:login_error', (err as Error).message);
    }
  });

  socket.on('auth:reset_password', async (data: { email: string; smsCode: string; newPassword: string; status?: UserSession['status']; publicKey?: string }) => {
    try {
      const rawInput = (data.email || '').trim().toLowerCase();
      if (!rawInput) {
        throw new Error('Introduce tu correo electrónico o número de teléfono.');
      }

      const isPhone = /^\+?\d[\d\s-]{6,18}$/.test(rawInput);
      const cleanEmail = isPhone ? normalizePhone(rawInput) : rawInput;

      await verifyVerificationCode(cleanEmail, data.smsCode, pendingVerificationCodes);

      const dbUser = await resetUserPasswordInDb(cleanEmail, data.newPassword);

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
          await verifyVerificationCode(cleanEmail, data.smsCode || '', pendingVerificationCodes);
        }

        dbUser = await loginOrRegisterUser({
          email: cleanEmail,
          username: cleanName,
          password: data.password,
          avatar: data.avatar || cleanName,
          isRegister: Boolean(data.isRegister)
        });
      }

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

      const unreadRows = db
        .prepare('SELECT sender_email, sender_name, COUNT(*) as cnt FROM messages WHERE receiver_email = ? AND is_read = 0 GROUP BY sender_email')
        .all(user.email.toLowerCase()) as Array<{ sender_email: string; sender_name: string; cnt: number }>;

      if (unreadRows.length > 0) {
        socket.emit('chat:unread_sync', unreadRows);
        db.prepare('UPDATE messages SET is_read = 1 WHERE receiver_email = ? AND is_read = 0').run(user.email.toLowerCase());
      }

      io.emit('users:update', getAllUsersList());

      const lowerEmail = user.email.toLowerCase();
      const pendingCall = pendingCallsByEmail.get(lowerEmail);
      const queuedIce = pendingIceByEmail.get(lowerEmail) || [];
      pendingIceByEmail.delete(lowerEmail);

      if (pendingCall) {
        pendingCallsByEmail.delete(lowerEmail);
        if (Date.now() <= pendingCall.expiresAt && onlineUsers.has(pendingCall.fromId)) {
          activeCallsBySocket.set(socket.id, pendingCall.fromId);
          activeCallsBySocket.set(pendingCall.fromId, socket.id);
          socket.emit('call:offer', {
            fromId: pendingCall.fromId,
            fromEmail: pendingCall.fromEmail,
            senderName: pendingCall.senderName,
            senderAvatar: pendingCall.senderAvatar,
            offer: pendingCall.offer,
            withVideo: pendingCall.withVideo
          });

          for (const item of queuedIce) {
            if (Date.now() <= item.expiresAt) {
              socket.emit('call:ice', {
                fromId: item.fromId,
                fromEmail: item.fromEmail,
                candidate: item.candidate
              });
            }
          }
        }
      }

      if (user.status !== 'offline' && !data.isReconnect) {
        socket.broadcast.emit('user:signin_toast', user);
      }
    } catch (err) {
      socket.emit('user:login_error', (err as Error).message);
    }
  });

  socket.on('push:register_token', (data: { token?: string }) => {
    const user = onlineUsers.get(socket.id);
    if (!user || !data?.token) return;
    registerUserPushToken(user.email, data.token);
  });

  socket.on('user:update', (updates: Partial<UserSession>) => {
    const user = onlineUsers.get(socket.id);
    if (!user) return;

    const cleanUpdates = { ...updates };
    if (cleanUpdates.username !== undefined) {
      const trimmedName = cleanUpdates.username.trim();
      if (trimmedName) {
        cleanUpdates.username = trimmedName.slice(0, 32);
      } else {
        delete cleanUpdates.username;
      }
    }

    Object.assign(user, cleanUpdates, { lastSeen: Date.now() });
    updateUserInDb(user.email, {
      username: cleanUpdates.username,
      subnick: cleanUpdates.subnick,
      nowPlaying: cleanUpdates.nowPlaying,
      avatar: cleanUpdates.avatar
    });
    io.emit('users:update', getAllUsersList());
  });

  socket.on('user:delete_account', () => {
    const user = onlineUsers.get(socket.id);
    if (!user) return;

    const cleanEmail = user.email.trim().toLowerCase();
    deleteUserAccountInDb(cleanEmail);

    delete pushTokensByEmail[cleanEmail];
    savePushTokens();

    delete socialState.storyPrivacy[cleanEmail];
    socialState.channels = socialState.channels.filter((ch) => ch.ownerEmail.toLowerCase() !== cleanEmail);
    socialState.channels.forEach((ch) => {
      ch.followers = ch.followers.filter((em) => em.toLowerCase() !== cleanEmail);
    });
    saveSocialState();

    onlineUsers.delete(socket.id);
    socket.emit('user:account_deleted');
    broadcastFilteredStories();
    io.emit('channels:update', socialState.channels);
    io.emit('users:update', getAllUsersList());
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
    if (!user) return;

    if (data.privacy) {
      socialState.storyPrivacy[user.email.toLowerCase()] = {
        mode: data.privacy.mode || 'contacts',
        excludedEmails: Array.isArray(ruleExcluded(data.privacy.excludedEmails)) ? data.privacy.excludedEmails : [],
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

  socket.on('story:delete', (data: { storyId: number }) => {
    const user = onlineUsers.get(socket.id);
    if (!user || !data?.storyId) return;
    db.prepare('DELETE FROM stories WHERE id = ? AND LOWER(user_email) = LOWER(?)').run(
      data.storyId,
      user.email
    );
    broadcastFilteredStories();
  });

  socket.on('channel:create', (data: { name: string; description?: string; allowSubscribersPost?: boolean }) => {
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
      allowSubscribersPost: Boolean(data.allowSubscribersPost),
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

  socket.on('channel:toggle_posting', (data: { channelId: string; allowSubscribersPost: boolean }) => {
    const user = onlineUsers.get(socket.id);
    if (!user || !data?.channelId) return;
    const ch = socialState.channels.find((c) => c.id === data.channelId);
    if (!ch || ch.ownerEmail !== user.email) return;

    ch.allowSubscribersPost = Boolean(data.allowSubscribersPost);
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

    const isOwner = ch.ownerEmail === user.email || ch.ownerEmail === 'sistema@kovio.app';
    const isAllowedSubscriber = Boolean(ch.allowSubscribersPost && ch.followers.includes(user.email));
    if (!isOwner && !isAllowedSubscriber) return;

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

      if (!isTargetConnected) {
        const row = db
          .prepare('SELECT COUNT(*) as cnt FROM messages WHERE receiver_email = ? AND is_read = 0')
          .get(targetEmail) as { cnt?: number } | undefined;
        const totalUnread = row?.cnt || 1;

        const previewBody = data.mediaType === 'image'
          ? '📷 Te envió una foto'
          : data.mediaType === 'audio'
          ? '🎤 Mensaje de voz'
          : data.mediaType === 'video'
          ? '🎥 Te envió un video'
          : data.text?.startsWith('ENC_V1:')
          ? '🔒 Nuevo mensaje cifrado'
          : (data.text || 'Nuevo mensaje en Kovio+');

        sendPushNotificationToUser(targetEmail, {
          title: sender.username,
          body: previewBody,
          isCall: false,
          senderEmail: sender.email,
          senderName: sender.username,
          unreadCount: totalUnread
        }).catch(() => {});
      }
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
  // SEÑALIZACIÓN WEBRTC DE LLAMADAS Y VIDEOLLAMADAS 1 A 1 (CLOUDFLARE TURN)
  // =========================================================================
  socket.on('call:offer', (data: { to?: string; toEmail?: string; offer: unknown; withVideo: boolean }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender) return;

    const cleanTargetEmail = (
      data.toEmail ||
      (data.to?.startsWith('offline_') ? data.to.replace('offline_', '') : onlineUsers.get(data.to || '')?.email) ||
      ''
    ).trim().toLowerCase();

    const targetSocketId = resolveTargetSocketId(data.to, cleanTargetEmail);

    if (targetSocketId) {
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
      return;
    }

    if (cleanTargetEmail) {
      pendingCallsByEmail.set(cleanTargetEmail, {
        fromId: socket.id,
        fromEmail: sender.email,
        senderName: sender.username,
        senderAvatar: sender.avatar,
        offer: data.offer,
        withVideo: data.withVideo,
        expiresAt: Date.now() + 35_000
      });

      const row = db
        .prepare('SELECT COUNT(*) as cnt FROM messages WHERE receiver_email = ? AND is_read = 0')
        .get(cleanTargetEmail) as { cnt?: number } | undefined;
      const totalUnread = (row?.cnt || 0) + 1;

      sendPushNotificationToUser(cleanTargetEmail, {
        title: sender.username,
        body: data.withVideo ? '📹 Videollamada entrante en Kovio+...' : '📞 Llamada de voz entrante en Kovio+...',
        isCall: true,
        senderEmail: sender.email,
        senderName: sender.username,
        unreadCount: totalUnread
      }).catch(() => {});
    }
  });

  // Renegociación silenciosa TURN (sin volver a timbrar al receptor)
  socket.on('call:renegotiate', (data: { to?: string; toEmail?: string; offer: unknown }) => {
    const sender = onlineUsers.get(socket.id);
    const targetSocketId = resolveTargetSocketId(data.to, data.toEmail);
    if (!targetSocketId) return;

    io.to(targetSocketId).emit('call:renegotiate', {
      fromId: socket.id,
      fromEmail: sender?.email,
      offer: data.offer
    });
  });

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

  socket.on('call:ice', (data: { to?: string; toEmail?: string; candidate: unknown }) => {
    const sender = onlineUsers.get(socket.id);
    const cleanTargetEmail = (
      data.toEmail ||
      (data.to?.startsWith('offline_') ? data.to.replace('offline_', '') : '')
    ).trim().toLowerCase();

    const targetSocketId = resolveTargetSocketId(data.to, cleanTargetEmail);
    if (targetSocketId) {
      io.to(targetSocketId).emit('call:ice', {
        fromId: socket.id,
        fromEmail: sender?.email,
        candidate: data.candidate
      });
      return;
    }

    if (cleanTargetEmail && data.candidate) {
      const list = pendingIceByEmail.get(cleanTargetEmail) || [];
      list.push({
        fromId: socket.id,
        fromEmail: sender?.email,
        candidate: data.candidate,
        expiresAt: Date.now() + 35_000
      });
      pendingIceByEmail.set(cleanTargetEmail, list.slice(-30));
    }
  });

  socket.on('call:end', (data: { to?: string; toEmail?: string }) => {
    const sender = onlineUsers.get(socket.id);
    const peerFromMap = activeCallsBySocket.get(socket.id);
    const cleanTargetEmail = (data?.toEmail || '').trim().toLowerCase();

    // Si el llamante colgó antes de que el receptor despertara, envía notificación de llamada perdida
    if (cleanTargetEmail && pendingCallsByEmail.has(cleanTargetEmail)) {
      pendingCallsByEmail.delete(cleanTargetEmail);
      pendingIceByEmail.delete(cleanTargetEmail);

      const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      saveMessageToDb({
        senderEmail: sender?.email || '',
        senderName: sender?.username || 'Kovio+',
        receiverEmail: cleanTargetEmail,
        text: '📞 Llamada perdida',
        isRead: false,
        timestamp
      });

      const row = db
        .prepare('SELECT COUNT(*) as cnt FROM messages WHERE receiver_email = ? AND is_read = 0')
        .get(cleanTargetEmail) as { cnt?: number } | undefined;

      sendPushNotificationToUser(cleanTargetEmail, {
        title: sender?.username || 'Kovio+',
        body: '📞 Llamada perdida',
        isCall: false,
        senderEmail: sender?.email,
        senderName: sender?.username,
        unreadCount: row?.cnt || 1
      }).catch(() => {});
    }

    const targetSocketId = resolveTargetSocketId(data?.to, cleanTargetEmail) || peerFromMap;

    activeCallsBySocket.delete(socket.id);
    if (targetSocketId) {
      activeCallsBySocket.delete(targetSocketId);
      io.to(targetSocketId).emit('call:end', {
        fromId: socket.id,
        fromEmail: sender?.email
      });
    }
  });

  // =========================================================================
  // SEÑALIZACIÓN WEBRTC MULTIPUNTO PARA LLAMADAS Y VIDEOLLAMADAS GRUPALES
  // =========================================================================
  socket.on('group_call:start', (data: { callId: string; roomName: string; memberEmails: string[]; withVideo: boolean }) => {
    const host = onlineUsers.get(socket.id);
    if (!host || !data?.callId) return;

    const participants = new Set<string>([socket.id]);
    activeGroupCalls.set(data.callId, participants);

    const cleanEmails = Array.from(new Set((data.memberEmails || []).map((e) => e.trim().toLowerCase())))
      .filter((e) => e && e !== host.email.toLowerCase());

    const invitedNames: string[] = [host.username];
    for (const em of cleanEmails) {
      const targetSockId = resolveTargetSocketId(undefined, em);
      const targetUser = targetSockId ? onlineUsers.get(targetSockId) : undefined;
      if (targetUser) invitedNames.push(targetUser.username);

      if (targetSockId) {
        io.to(targetSockId).emit('group_call:invite', {
          callId: data.callId,
          roomName: data.roomName || `Llamada de ${host.username}`,
          hostId: socket.id,
          hostName: host.username,
          hostAvatar: host.avatar,
          withVideo: data.withVideo,
          memberNames: invitedNames
        });
      } else {
        sendPushNotificationToUser(em, {
          title: data.roomName || `Llamada grupal de ${host.username}`,
          body: data.withVideo ? `📹 ${host.username} te invita a una videollamada grupal` : `📞 ${host.username} te invita a una llamada grupal`,
          isCall: true,
          senderEmail: host.email,
          senderName: host.username,
          unreadCount: 1
        }).catch(() => {});
      }
    }
  });

  socket.on('group_call:join', (data: { callId: string }) => {
    const joiner = onlineUsers.get(socket.id);
    if (!joiner || !data?.callId) return;

    let participants = activeGroupCalls.get(data.callId);
    if (!participants) {
      participants = new Set<string>();
      activeGroupCalls.set(data.callId, participants);
    }

    for (const peerId of participants) {
      if (peerId !== socket.id && onlineUsers.has(peerId)) {
        io.to(peerId).emit('group_call:peer_joined', {
          callId: data.callId,
          peerId: socket.id,
          peerName: joiner.username,
          peerAvatar: joiner.avatar
        });
      }
    }

    participants.add(socket.id);
  });

  socket.on('group_call:offer', (data: { callId: string; to: string; offer: unknown; withVideo: boolean }) => {
    const sender = onlineUsers.get(socket.id);
    if (!sender || !data?.to) return;
    io.to(data.to).emit('group_call:offer', {
      callId: data.callId,
      fromId: socket.id,
      senderName: sender.username,
      senderAvatar: sender.avatar,
      offer: data.offer,
      withVideo: data.withVideo
    });
  });

  socket.on('group_call:answer', (data: { callId: string; to: string; answer: unknown }) => {
    if (!data?.to) return;
    io.to(data.to).emit('group_call:answer', {
      callId: data.callId,
      fromId: socket.id,
      answer: data.answer
    });
  });

  socket.on('group_call:ice', (data: { callId: string; to: string; candidate: unknown }) => {
    if (!data?.to) return;
    io.to(data.to).emit('group_call:ice', {
      callId: data.callId,
      fromId: socket.id,
      candidate: data.candidate
    });
  });

  socket.on('group_call:leave', (data: { callId: string }) => {
    if (!data?.callId) return;
    const participants = activeGroupCalls.get(data.callId);
    if (!participants) return;

    participants.delete(socket.id);
    for (const peerId of participants) {
      io.to(peerId).emit('group_call:peer_left', {
        callId: data.callId,
        peerId: socket.id
      });
    }
    if (participants.size === 0) {
      activeGroupCalls.delete(data.callId);
    }
  });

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

    for (const [callId, participants] of activeGroupCalls.entries()) {
      if (participants.has(socket.id)) {
        participants.delete(socket.id);
        for (const peerId of participants) {
          io.to(peerId).emit('group_call:peer_left', { callId, peerId: socket.id });
        }
        if (participants.size === 0) {
          activeGroupCalls.delete(callId);
        }
      }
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

function ruleExcluded(arr?: string[]) {
  return Array.isArray(arr) ? arr : [];
}

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Servidor Kovio+ ejecutándose en http://localhost:${PORT}`);
});
