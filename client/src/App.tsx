// ============================================================================
// PARTE 1 DE 2: App.tsx - Importaciones, puente nativo (Tauri/Android/iOS) y lógica
// ============================================================================
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { io, Socket } from 'socket.io-client';
import { check } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
  ChatPanel,
  type UserSession,
  type ChatMessage,
  type GroupRoom,
  type CallLogEntry,
  type StoryPrivacySettings,
  type KovioChannel
} from './components/ChatPanel';
import { parseMsnEmoticons } from './utils/msnEmoticons';
import { type MsnStory } from './components/MsnStoriesBar';
import { KovioLogo, KovioLoadingAstronauts } from './components/KovioLogo';
import { getOrCreateE2EEKeys, encryptMessageE2EE, decryptMessageE2EE } from './utils/e2eeCrypto';
import { COUNTRY_DIAL_CODES } from './utils/countryCodes';
import { User, Lock, Eye, EyeOff, Smartphone } from 'lucide-react';

// Puente nativo para comunicarse con Android (Kotlin) / iOS (Swift) en Tauri
declare global {
  interface Window {
    KovioNative?: {
      updateBadge: (totalCount: number) => void;
      cancelCallNotification?: () => void;
      showNotification: (title: string, body: string, isCall: boolean, totalBadge: number) => void;
      getFcmToken?: () => string;
      setSpeakerphone?: (enabled: boolean) => void; // Control nativo de altavoz en llamadas
    };
  }
}

const APP_VERSION = '0.1.11';
const RAILWAY_URL = atob('aHR0cHM6Ly9tZW5zYWplcmlhLXByb2R1Y3Rpb24tZGE3ODM5MDYudXAucmFpbHdheS5hcHA=');

// Sincroniza el globo de notificaciones (badge) en el icono de la app (Android / iOS / Escritorio)
function syncAppIconBadge(totalCount: number) {
  const safeTotal = Math.max(0, totalCount);
  try {
    if (window.KovioNative && typeof window.KovioNative.updateBadge === 'function') {
      window.KovioNative.updateBadge(safeTotal);
    }
  } catch {
    // Ignorar fuera de móvil nativo
  }
  try {
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (safeTotal > 0 && typeof nav.setAppBadge === 'function') {
      nav.setAppBadge(safeTotal).catch(() => {});
    } else if (safeTotal === 0 && typeof nav.clearAppBadge === 'function') {
      nav.clearAppBadge().catch(() => {});
    }
  } catch {
    // Ignorar si no está soportado
  }
}

// Dispara notificación del sistema operativo (móvil o PC) para mensajes o llamadas entrantes
function triggerSystemNotification(title: string, body: string, isCall: boolean, totalBadge: number) {
  const safeTotal = Math.max(1, totalBadge);
  try {
    if (window.KovioNative && typeof window.KovioNative.showNotification === 'function') {
      window.KovioNative.showNotification(title, body, isCall, safeTotal);
      return;
    }
  } catch {
    // Continuar con Web Notification en escritorio
  }
  try {
    if ('Notification' in window) {
      if (Notification.permission === 'granted' && (isCall || document.visibilityState !== 'visible')) {
        new Notification(title, {
          body,
          icon: '/favicon.ico',
          tag: isCall ? 'kovio_incoming_call' : 'kovio_new_message',
          requireInteraction: isCall
        });
      } else if (Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    }
  } catch {
    // Ignorar
  }
}

// Sonido sintetizado de respaldo para el clásico zumbido MSN
function playSynthMsnNudge() {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  const now = ctx.currentTime;
  const pulses = [0, 0.09, 0.18, 0.30, 0.39, 0.48];

  pulses.forEach((offset, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(idx % 2 === 0 ? 135 : 165, now + offset);
    osc.frequency.exponentialRampToValueAtTime(95, now + offset + 0.07);

    gain.gain.setValueAtTime(0.01, now + offset);
    gain.gain.linearRampToValueAtTime(0.45, now + offset + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.075);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + offset);
    osc.stop(now + offset + 0.08);
  });
}

// Reproductor de efectos de sonido de Kovio+ (zumbido, mensaje, conexión, guiño, tono de llamada)
function playMsnSound(type: 'nudge' | 'message' | 'login' | 'wink' | 'call') {
  const soundFiles: Partial<Record<typeof type, string>> = {
    nudge: '/sounds/nudge.mp3',
    message: '/sounds/message.mp3',
    login: '/sounds/login.mp3'
  };

  if (soundFiles[type]) {
    const audio = new Audio(soundFiles[type]);
    audio.volume = 0.85;
    audio.play().catch(() => {
      if (type === 'nudge') playSynthMsnNudge();
    });
    return;
  }

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(type === 'call' ? 880 : 740, ctx.currentTime);
  gain.gain.setValueAtTime(0.22, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
  osc.start();
  osc.stop(ctx.currentTime + 0.42);
}

export default function App() {
  // Estados principales de sesión, contactos, grupos, historias y canales
  const [socket, setSocket] = useState<Socket | null>(null);
  const [currentUser, setCurrentUser] = useState<Omit<UserSession, 'id'> | null>(null);
  const [users, setUsers] = useState<UserSession[]>([]);
  const [stories, setStories] = useState<MsnStory[]>([]);
  const [channels, setChannels] = useState<KovioChannel[]>([]);
  const [selectedContact, setSelectedContact] = useState<UserSession | null>(null);
  const [groups, setGroups] = useState<GroupRoom[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<GroupRoom | null>(null);
  const [messages, setMessages] = useState<Record<string, ChatMessage[]>>({});
  const [inputText, setInputText] = useState('');

  // Contadores de mensajes sin leer y llamadas perdidas
  const [unreadByChat, setUnreadByChat] = useState<Record<string, number>>({});
  const [unseenMissedCalls, setUnseenMissedCalls] = useState<number>(0);

  // Privacidad de historias estilo WhatsApp
  const [storyPrivacy, setStoryPrivacy] = useState<StoryPrivacySettings>({
    mode: 'contacts',
    excludedEmails: [],
    includedEmails: [],
    closeFriendsEmails: []
  });

  // Estados de interacción MSN (zumbidos, guiños y mini-juegos)
  const [isNudging, setIsNudging] = useState(false);
  const [activeWink, setActiveWink] = useState<{ emoji: string; name: string; sender: string } | null>(null);
  const [gameInvite, setGameInvite] = useState<{ fromId: string; senderName: string; gameType: 'tictactoe' | 'checkers' } | null>(null);
  const [activeGame, setActiveGame] = useState<{ opponentId: string; gameType: 'tictactoe' | 'checkers'; myTurn: boolean } | null>(null);

  // Estados de llamadas 1 a 1 y llamadas grupales
  const [incomingCall, setIncomingCall] = useState<{
    fromId: string;
    fromEmail?: string;
    senderName: string;
    senderAvatar?: string;
    offer: RTCSessionDescriptionInit;
    withVideo: boolean;
  } | null>(null);

  const [activeCall, setActiveCall] = useState<{
    opponentId: string;
    opponentEmail?: string;
    opponentName: string;
    opponentAvatar?: string;
    isCaller: boolean;
    withVideo: boolean;
    offer?: RTCSessionDescriptionInit | null;
  } | null>(null);

  const [incomingGroupCall, setIncomingGroupCall] = useState<{
    callId: string;
    roomName: string;
    hostId: string;
    hostName: string;
    hostAvatar: string;
    withVideo: boolean;
    memberNames: string[];
  } | null>(null);

  const [activeGroupCall, setActiveGroupCall] = useState<{
    callId: string;
    roomName: string;
    withVideo: boolean;
  } | null>(null);

  const [callHistory, setCallHistory] = useState<CallLogEntry[]>([]);
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [toastUser, setToastUser] = useState<UserSession | null>(null);
  const [androidUpdate, setAndroidUpdate] = useState<{ version: string; url: string } | null>(null);

  // Estados del formulario de Login / Registro / Recuperación de contraseña
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [dialCode, setDialCode] = useState('+34');
  const [password, setPassword] = useState('');
  const [smsCode, setSmsCode] = useState('');
  const [codeSentInfo, setCodeSentInfo] = useState<{ target: string; channel: 'email' | 'sms' } | null>(null);
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [isRecoveryMode, setIsRecoveryMode] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [status, setStatus] = useState<UserSession['status']>('online');

  // Referencias mutables para evitar cierres obsoletos (stale closures) dentro de listeners de Socket.IO
  const e2eeKeysRef = useRef<{ privateKey: CryptoKey; publicKeyJwk: string } | null>(null);
  const peerKeysRef = useRef<Record<string, string>>({});
  const usersRef = useRef<UserSession[]>([]);
  const incomingCallRef = useRef<typeof incomingCall>(null);
  const activeCallRef = useRef<typeof activeCall>(null);
  const activeTargetIdRef = useRef<string | undefined>(undefined);
  const totalBadgeRef = useRef<number>(0);

  useEffect(() => { incomingCallRef.current = incomingCall; }, [incomingCall]);
  useEffect(() => { activeCallRef.current = activeCall; }, [activeCall]);
  useEffect(() => { activeTargetIdRef.current = selectedGroup ? selectedGroup.id : selectedContact?.id; }, [selectedGroup, selectedContact]);

  // Cálculo del total de notificaciones pendientes
  const totalUnreadMessages = useMemo(
    () => Object.values(unreadByChat).reduce((acc, n) => acc + n, 0),
    [unreadByChat]
  );
  const totalBadgeCount = totalUnreadMessages + unseenMissedCalls + (incomingCall ? 1 : 0) + (incomingGroupCall ? 1 : 0);

  useEffect(() => {
    totalBadgeRef.current = totalBadgeCount;
    syncAppIconBadge(totalBadgeCount);
  }, [totalBadgeCount]);

  // Timbre y vibración mientras entra una llamada 1 a 1 o grupal
  useEffect(() => {
    if (!incomingCall && !incomingGroupCall) {
      try {
        window.KovioNative?.cancelCallNotification?.();
      } catch {
        // Ignorar
      }
      return;
    }

    const ringInterval = window.setInterval(() => {
      playMsnSound('call');
      if (navigator.vibrate) {
        navigator.vibrate([450, 250, 450]);
      }
    }, 2400);

    return () => {
      window.clearInterval(ringInterval);
      if (navigator.vibrate) {
        navigator.vibrate(0);
      }
    };
  }, [incomingCall, incomingGroupCall]);

  // Carga historial local de llamadas, no leídos y privacidad de historias al iniciar sesión
  useEffect(() => {
    if (!currentUser?.email) {
      setCallHistory([]);
      setUnreadByChat({});
      setUnseenMissedCalls(0);
      return;
    }
    try {
      const savedCalls = localStorage.getItem(`kovio_call_history_${currentUser.email}`);
      setCallHistory(savedCalls ? JSON.parse(savedCalls) : []);

      const savedUnread = localStorage.getItem(`kovio_unread_chats_${currentUser.email}`);
      setUnreadByChat(savedUnread ? JSON.parse(savedUnread) : {});

      const savedMissed = Number(localStorage.getItem(`kovio_unseen_missed_${currentUser.email}`) || '0');
      setUnseenMissedCalls(Number.isFinite(savedMissed) ? savedMissed : 0);

      const savedPrivacy = localStorage.getItem(`kovio_story_privacy_${currentUser.email}`);
      if (savedPrivacy) {
        const parsedPrivacy = JSON.parse(savedPrivacy) as StoryPrivacySettings;
        setStoryPrivacy(parsedPrivacy);
        socket?.emit('story:privacy_update', parsedPrivacy);
      }
    } catch {
      setCallHistory([]);
    }
  }, [currentUser?.email, socket]);

  const incrementUnreadChat = (chatKey: string) => {
    if (!chatKey) return;
    setUnreadByChat((prev) => {
      const updated = { ...prev, [chatKey]: (prev[chatKey] || 0) + 1 };
      if (currentUser?.email) {
        localStorage.setItem(`kovio_unread_chats_${currentUser.email}`, JSON.stringify(updated));
      }
      return updated;
    });
  };

  const clearUnreadChat = (chatKey: string) => {
    if (!chatKey) return;
    setUnreadByChat((prev) => {
      if (!prev[chatKey]) return prev;
      const updated = { ...prev };
      delete updated[chatKey];
      if (currentUser?.email) {
        localStorage.setItem(`kovio_unread_chats_${currentUser.email}`, JSON.stringify(updated));
      }
      return updated;
    });
  };

  const appendCallLog = (entry: Omit<CallLogEntry, 'id' | 'timestamp'>) => {
    const ownerEmail = currentUser?.email || (() => {
      try {
        return JSON.parse(localStorage.getItem('kovio_session_data') || '{}').email || '';
      } catch {
        return '';
      }
    })();

    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = now.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

    const newItem: CallLogEntry = {
      ...entry,
      id: `call_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: `Hoy, ${timeStr} · ${dateStr}`
    };

    if (entry.direction === 'missed') {
      setUnseenMissedCalls((prev) => {
        const nextVal = prev + 1;
        if (ownerEmail) {
          localStorage.setItem(`kovio_unseen_missed_${ownerEmail}`, String(nextVal));
        }
        return nextVal;
      });
    }

    setCallHistory((prev) => {
      const updated = [newItem, ...prev].slice(0, 60);
      if (ownerEmail) {
        localStorage.setItem(`kovio_call_history_${ownerEmail}`, JSON.stringify(updated));
      }
      return updated;
    });
  };

  const isContactBlocked = (senderId: string, senderEmail?: string) => {
    try {
      const blocked: string[] = JSON.parse(localStorage.getItem('kovio_blocked_users') || '[]');
      if (senderEmail && blocked.includes(senderEmail)) return true;
      const sender = usersRef.current.find((u) => u.id === senderId);
      return sender ? blocked.includes(sender.email) : false;
    } catch {
      return false;
    }
  };

  // Comprobación automática de actualizaciones para Android (APK) y Escritorio (.exe / Tauri)
  useEffect(() => {
    const verificarActualizacion = async () => {
      const esAndroid = /Android/i.test(navigator.userAgent);

      if (esAndroid) {
        try {
          const apiUrl = atob('aHR0cHM6Ly9hcGkuZ2l0aHViLmNvbS9yZXBvcy9yYW1vbmpvbmF0YW52ZWdhL21lbnNhamVyaWEvcmVsZWFzZXMvbGF0ZXN0');
          const res = await fetch(apiUrl);
          if (!res.ok) return;

          const release = await res.json();
          const ultimaVersion = (release.tag_name || '').replace(/^v/, '');
          if (ultimaVersion && ultimaVersion !== APP_VERSION) {
            const apkAsset = release.assets?.find((a: { name: string }) => a.name.endsWith('.apk'));
            if (apkAsset) {
              setAndroidUpdate({
                version: ultimaVersion,
                url: apkAsset.browser_download_url
              });
            }
          }
        } catch (e) {
          console.log('Error comprobando actualización en Android:', e);
        }
        return;
      }

      if ('__TAURI_INTERNALS__' in window) {
        try {
          const update = await check();
          if (update) {
            await update.downloadAndInstall();
            await relaunch();
          }
        } catch (e) {
          console.log('Sin actualizaciones en escritorio:', e);
        }
      }
    };

    verificarActualizacion();
  }, []);
// ============================================================================
// PARTE 2 DE 3: App.tsx - Conexión Socket.IO y listeners en tiempo real
// ============================================================================
  useEffect(() => {
    const serverUrl = import.meta.env.VITE_SERVER_URL || RAILWAY_URL;
    const newSocket = io(serverUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 4000
    });
    setSocket(newSocket);

    // Autentica automáticamente usando el token guardado en localStorage
    const authenticateFromStorage = (isReconnect = false) => {
      const saved = localStorage.getItem('kovio_session_data');
      localStorage.removeItem('msn_remembered_user');
      if (!saved) return;

      try {
        const parsed = JSON.parse(saved);
        if (parsed.username) setUsername(parsed.username);
        if (parsed.email) setEmail(parsed.email);
        if (parsed.status) setStatus(parsed.status);

        if (parsed.sessionToken) {
          newSocket.emit('user:login', {
            username: parsed.username || '',
            email: parsed.email || '',
            sessionToken: parsed.sessionToken,
            status: parsed.status || 'online',
            publicKey: e2eeKeysRef.current?.publicKeyJwk,
            isReconnect
          });
        }
      } catch {
        localStorage.removeItem('kovio_session_data');
      }
    };

    getOrCreateE2EEKeys().then((keys) => {
      e2eeKeysRef.current = keys;
      if (newSocket.connected) {
        authenticateFromStorage(false);
      }
    });

    newSocket.on('connect', () => {
      if (e2eeKeysRef.current) {
        authenticateFromStorage(Boolean(localStorage.getItem('kovio_session_data')));
      }
    });

    // Reconecta el socket cuando el usuario vuelve a abrir la app desde segundo plano
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (!newSocket.connected) {
          newSocket.connect();
        } else {
          authenticateFromStorage(true);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    newSocket.on('auth:token_expired', () => {
      localStorage.removeItem('kovio_session_data');
      setIsLoggingIn(false);
      setCurrentUser(null);
    });

    newSocket.on('auth:code_sent', (info: { target: string; channel: 'email' | 'sms' }) => {
      setIsSendingCode(false);
      setLoginError(null);
      setCodeSentInfo(info);
    });

    newSocket.on('user:login_success', (user: UserSession & { sessionToken?: string; isReconnect?: boolean }) => {
      setLoginError(null);
      setCodeSentInfo(null);
      setIsRecoveryMode(false);
      setIsRegisterMode(false);

      if (user.sessionToken) {
        localStorage.setItem(
          'kovio_session_data',
          JSON.stringify({
            username: user.username,
            email: user.email,
            status: user.status,
            sessionToken: user.sessionToken
          })
        );
      }

      if (e2eeKeysRef.current) {
        newSocket.emit('user:update', { publicKey: e2eeKeysRef.current.publicKeyJwk });
      }

      // Registra el token Push (FCM) de Android/iOS para notificaciones con la app cerrada
      try {
        const fcmToken = window.KovioNative?.getFcmToken?.() || '';
        if (fcmToken) {
          newSocket.emit('push:register_token', { token: fcmToken });
        }
      } catch {
        // Ignorar en escritorio
      }

      if (user.isReconnect) {
        setIsLoggingIn(false);
        setCurrentUser(user);
        return;
      }

      setIsLoggingIn(true);
      if (user.status !== 'offline') playMsnSound('login');
      setTimeout(() => {
        setIsLoggingIn(false);
        setCurrentUser(user);
      }, 3000);
    });

    newSocket.on('user:login_error', (msg: string) => {
      setIsLoggingIn(false);
      setIsSendingCode(false);
      setLoginError(msg);
    });

    // Actualiza la lista de contactos conectados y migra chats si cambió su socket.id
    newSocket.on('users:update', (u: UserSession[]) => {
      const prevUsers = usersRef.current;
      usersRef.current = u;

      u.forEach((item) => {
        const maybeKey = (item as UserSession & { publicKey?: string }).publicKey;
        if (maybeKey) peerKeysRef.current[item.id] = maybeKey;

        const prevMatch = prevUsers.find((p) => p.email === item.email);
        if (item.status !== 'offline' && prevMatch && (prevMatch.status === 'offline' || prevMatch.id !== item.id)) {
          setMessages((prevMsgs) => {
            const oldKey = prevMatch.id;
            const targetKey = item.id;
            const list = prevMsgs[oldKey] || prevMsgs[targetKey];
            if (!list) return prevMsgs;

            const updatedList = list.map((m) =>
              m.fromId === 'me' && !m.isDelivered ? { ...m, isDelivered: true } : m
            );
            const nextMsgs = { ...prevMsgs, [targetKey]: updatedList };
            if (oldKey !== targetKey) delete nextMsgs[oldKey];
            return nextMsgs;
          });
        }
      });

      setUsers(u);

      setCurrentUser((me) => {
        if (!me) return null;
        const freshMe = u.find((item) => item.email === me.email);
        if (!freshMe) return me;
        return {
          ...me,
          username: freshMe.username,
          subnick: freshMe.subnick,
          nowPlaying: freshMe.nowPlaying,
          avatar: freshMe.avatar
        };
      });

      setActiveCall((currCall) => {
        if (!currCall) return null;
        const matched = currCall.opponentEmail
          ? u.find((item) => item.email === currCall.opponentEmail)
          : u.find((item) => item.id === currCall.opponentId);

        if (matched && matched.id !== currCall.opponentId) {
          return {
            ...currCall,
            opponentId: matched.id,
            opponentName: matched.username,
            opponentAvatar: matched.avatar
          };
        }
        return currCall;
      });

      // Solo pedimos historial si realmente cambió el ID del contacto activo (evita bucles de red)
      setSelectedContact((curr) => {
        if (!curr) return null;
        const updated = u.find((item) => item.email === curr.email || item.id === curr.id);
        if (updated) {
          if (updated.id !== curr.id) {
            setMessages((prev) => {
              if (!prev[curr.id]) return prev;
              const migrated = { ...prev, [updated.id]: prev[curr.id] };
              delete migrated[curr.id];
              return migrated;
            });
            newSocket.emit('chat:history', { contactId: updated.id, contactEmail: updated.email });
          }
          return updated;
        }
        return curr;
      });
    });

    newSocket.on('stories:update', (list: MsnStory[]) => setStories(list));

    newSocket.on('story:privacy_state', (serverRule: StoryPrivacySettings | null) => {
      if (serverRule) setStoryPrivacy(serverRule);
    });

    newSocket.on('channels:update', (list: KovioChannel[]) => setChannels(list));

    newSocket.on('user:signin_toast', (u: UserSession) => {
      if (isContactBlocked(u.id, u.email)) return;
      playMsnSound('login');
      setToastUser(u);
      setTimeout(() => setToastUser(null), 4000);
    });

    // Descifra y sincroniza el historial de conversación con el contacto
    newSocket.on('chat:history', async (data: { contactId: string; messages: ChatMessage[] }) => {
      const peerPub = peerKeysRef.current[data.contactId];
      const privKey = e2eeKeysRef.current?.privateKey || null;
      const decryptedList = await Promise.all(
        data.messages.map(async (m) => ({
          ...m,
          text: m.text ? await decryptMessageE2EE(m.text, privKey, peerPub) : m.text
        }))
      );

      setMessages((p) => {
        const existing = p[data.contactId] || [];
        const playedUrls = new Set(existing.filter((m) => m.isPlayed && m.mediaUrl).map((m) => m.mediaUrl));
        const deliveredUrls = new Set(existing.filter((m) => m.isDelivered && m.mediaUrl).map((m) => m.mediaUrl));

        const merged = decryptedList.map((m, idx) => {
          const prevItem = existing[idx];
          const keepDecryptedText =
            m.text?.startsWith('🔒 [Mensaje cifrado') && prevItem && !prevItem.text?.startsWith('🔒 [Mensaje cifrado')
              ? prevItem.text
              : m.text;

          return {
            ...m,
            clientMsgId: prevItem?.clientMsgId || m.clientMsgId,
            sentAtMs: prevItem?.sentAtMs || m.sentAtMs,
            isEdited: prevItem?.isEdited || m.isEdited,
            isDeletedForAll: prevItem?.isDeletedForAll || m.isDeletedForAll,
            text: prevItem?.isDeletedForAll ? '🚫 Se eliminó este mensaje' : (prevItem?.isEdited ? prevItem.text : keepDecryptedText),
            isDelivered: m.isDelivered || Boolean(m.mediaUrl && deliveredUrls.has(m.mediaUrl)) || Boolean(prevItem?.isDelivered),
            isPlayed: m.isPlayed || Boolean(m.mediaUrl && playedUrls.has(m.mediaUrl)) || Boolean(prevItem?.isPlayed)
          };
        });

        return { ...p, [data.contactId]: merged };
      });
    });

    newSocket.on('chat:unread_sync', (rows: Array<{ sender_email: string; sender_name: string; cnt: number }>) => {
      if (!Array.isArray(rows) || rows.length === 0) return;
      let addedTotal = 0;
      setUnreadByChat((prev) => {
        const next = { ...prev };
        for (const r of rows) {
          const count = Number(r.cnt) || 0;
          if (count > 0) {
            next[r.sender_email] = (next[r.sender_email] || 0) + count;
            addedTotal += count;
          }
        }
        try {
          const saved = JSON.parse(localStorage.getItem('kovio_session_data') || '{}');
          if (saved.email) {
            localStorage.setItem(`kovio_unread_chats_${saved.email}`, JSON.stringify(next));
          }
        } catch {
          // Ignorar
        }
        return next;
      });
      if (addedTotal > 0) {
        const lastSender = rows[rows.length - 1]?.sender_name || 'Kovio+';
        triggerSystemNotification(
          lastSender,
          `Tienes ${addedTotal} mensaje(s) nuevo(s) sin leer`,
          false,
          totalBadgeRef.current + addedTotal
        );
      }
    });

    newSocket.on('chat:message', async (msg: ChatMessage & { senderPublicKey?: string; fromEmail?: string }) => {
      if (isContactBlocked(msg.fromId, msg.fromEmail)) return;
      playMsnSound('message');
      if (msg.senderPublicKey) {
        peerKeysRef.current[msg.fromId] = msg.senderPublicKey;
      }
      const peerPub = peerKeysRef.current[msg.fromId];
      const privKey = e2eeKeysRef.current?.privateKey || null;
      const plainText = msg.text ? await decryptMessageE2EE(msg.text, privKey, peerPub) : msg.text;
      setMessages((p) => ({ ...p, [msg.fromId]: [...(p[msg.fromId] || []), { ...msg, text: plainText }] }));

      const senderObj = usersRef.current.find((u) => u.id === msg.fromId || (msg.fromEmail && u.email === msg.fromEmail));
      const chatKey = senderObj?.email || msg.fromEmail || msg.fromId;
      const isViewingThisChat =
        document.visibilityState === 'visible' && activeTargetIdRef.current === msg.fromId;

      if (!isViewingThisChat) {
        incrementUnreadChat(chatKey);
        const previewBody =
          msg.mediaType === 'audio'
            ? '🎤 Nota de voz'
            : msg.mediaType === 'image'
            ? '📷 Foto'
            : msg.mediaType === 'video'
            ? '🎥 Vídeo'
            : msg.mediaType === 'drawing'
            ? '🎨 Dibujo a mano'
            : msg.mediaType === 'file'
            ? `📎 ${msg.fileName || 'Archivo adjunto'}`
            : plainText || 'Nuevo mensaje';
        triggerSystemNotification(msg.senderName, previewBody, false, totalBadgeRef.current + 1);
      }
    });

    newSocket.on('chat:message_edited', async (d: { fromId: string; fromEmail?: string; clientMsgId: string; newText: string }) => {
      const targetContact = d.fromEmail
        ? usersRef.current.find((u) => u.email === d.fromEmail)
        : undefined;
      const chatKey = targetContact?.id || d.fromId;
      const peerPub = peerKeysRef.current[chatKey] || peerKeysRef.current[d.fromId];
      const privKey = e2eeKeysRef.current?.privateKey || null;
      const decryptedEdited = d.newText ? await decryptMessageE2EE(d.newText, privKey, peerPub) : d.newText;

      setMessages((prev) => {
        const activeKey = prev[chatKey] ? chatKey : d.fromId;
        const list = prev[activeKey];
        if (!list) return prev;
        return {
          ...prev,
          [activeKey]: list.map((m) =>
            m.clientMsgId === d.clientMsgId
              ? { ...m, text: decryptedEdited, isEdited: true }
              : m
          )
        };
      });
    });

    newSocket.on('chat:message_deleted', (d: { fromId: string; fromEmail?: string; clientMsgId: string }) => {
      const targetContact = d.fromEmail
        ? usersRef.current.find((u) => u.email === d.fromEmail)
        : undefined;
      const chatKey = targetContact?.id || d.fromId;

      setMessages((prev) => {
        const activeKey = prev[chatKey] ? chatKey : d.fromId;
        const list = prev[activeKey];
        if (!list) return prev;
        return {
          ...prev,
          [activeKey]: list.map((m) =>
            m.clientMsgId === d.clientMsgId
              ? { ...m, text: '🚫 Se eliminó este mensaje', mediaUrl: undefined, mediaType: undefined, isDeletedForAll: true }
              : m
          )
        };
      });
    });

    newSocket.on('chat:delivered', (d: { toId: string; toEmail?: string; clientMsgId?: string; isDelivered: boolean }) => {
      if (!d.isDelivered) return;
      setMessages((prev) => {
        const targetContact = d.toEmail
          ? usersRef.current.find((u) => u.email === d.toEmail)
          : undefined;
        const chatKey = targetContact?.id && prev[targetContact.id] ? targetContact.id : d.toId;
        const list = prev[chatKey];
        if (!list) return prev;

        const nextList = list.map((m) => {
          if (m.fromId === 'me' && (!d.clientMsgId || m.clientMsgId === d.clientMsgId)) {
            return { ...m, isDelivered: true };
          }
          return m;
        });

        return { ...prev, [chatKey]: nextList };
      });
    });

    newSocket.on('chat:audio_played', (d: { fromId: string; fromEmail?: string; clientMsgId?: string; mediaUrl?: string; timestamp?: string }) => {
      setMessages((prev) => {
        const targetContact = d.fromEmail
          ? usersRef.current.find((u) => u.email === d.fromEmail)
          : undefined;
        const chatKey = targetContact?.id && prev[targetContact.id] ? targetContact.id : d.fromId;
        const list = prev[chatKey];
        if (!list) return prev;

        let updatedFlag = false;
        const nextList = list.map((m) => {
          const isExactAudio = d.clientMsgId
            ? m.clientMsgId === d.clientMsgId
            : d.mediaUrl
            ? m.mediaUrl === d.mediaUrl
            : (!d.timestamp || m.timestamp === d.timestamp);
          if (!updatedFlag && m.fromId === 'me' && m.mediaType === 'audio' && !m.isPlayed && isExactAudio) {
            updatedFlag = true;
            return { ...m, isDelivered: true, isPlayed: true };
          }
          return m;
        });

        return { ...prev, [chatKey]: nextList };
      });
    });

    newSocket.on('chat:typing', (d: { fromId?: string; fromEmail?: string; senderName: string; isTyping: boolean }) => {
      if (d.fromId && isContactBlocked(d.fromId, d.fromEmail)) return;
      setTypingUser(d.isTyping ? d.senderName : null);
    });

    newSocket.on('chat:nudge', (d: { fromId: string; fromEmail?: string; senderName: string }) => {
      if (isContactBlocked(d.fromId, d.fromEmail)) return;
      playMsnSound('nudge');
      setIsNudging(true);
      setTimeout(() => setIsNudging(false), 650);
      setMessages((p) => ({
        ...p,
        [d.fromId]: [...(p[d.fromId] || []), { fromId: d.fromId, senderName: d.senderName, text: `⚡ ¡${d.senderName} acaba de enviar un zumbido!`, timestamp: '', isSystem: true }]
      }));

      const senderObj = usersRef.current.find((u) => u.id === d.fromId || (d.fromEmail && u.email === d.fromEmail));
      const chatKey = senderObj?.email || d.fromEmail || d.fromId;
      const isViewingThisChat =
        document.visibilityState === 'visible' && activeTargetIdRef.current === d.fromId;
      if (!isViewingThisChat) {
        incrementUnreadChat(chatKey);
        triggerSystemNotification(d.senderName, '⚡ ¡Te acaba de enviar un zumbido!', false, totalBadgeRef.current + 1);
      }
    });

    newSocket.on('chat:wink', (d: { fromId: string; fromEmail?: string; senderName: string; winkEmoji: string; winkName: string }) => {
      if (isContactBlocked(d.fromId, d.fromEmail)) return;
      playMsnSound('wink');
      setActiveWink({ emoji: d.winkEmoji, name: d.winkName, sender: d.senderName });
      setTimeout(() => setActiveWink(null), 2600);
      setMessages((p) => ({
        ...p,
        [d.fromId]: [...(p[d.fromId] || []), { fromId: d.fromId, senderName: d.senderName, text: `${d.winkEmoji} ${d.senderName} envió un guiño: ${d.winkName}`, timestamp: '', isSystem: true }]
      }));
    });

    // Invitación a mini-juego sin efectos secundarios dentro de setUsers
    newSocket.on('game:invite', (d: { fromId: string; fromEmail?: string; senderName: string; gameType: 'tictactoe' | 'checkers' }) => {
      if (isContactBlocked(d.fromId, d.fromEmail)) return;
      playMsnSound('wink');
      setGameInvite(d);
      const inviter = usersRef.current.find((u) => u.id === d.fromId || (d.fromEmail && u.email === d.fromEmail));
      if (inviter) handleSelectContact(inviter, newSocket);
    });

    newSocket.on('game:start', (d: { opponentId: string; gameType: 'tictactoe' | 'checkers'; myTurn: boolean }) => {
      setGameInvite(null);
      setActiveGame(d);
    });

    newSocket.on('call:offer', (d: { fromId: string; fromEmail?: string; senderName: string; senderAvatar?: string; offer: RTCSessionDescriptionInit; withVideo: boolean }) => {
      if (isContactBlocked(d.fromId, d.fromEmail)) return;
      playMsnSound('call');
      const callerObj = usersRef.current.find((u) => u.id === d.fromId || (d.fromEmail && u.email === d.fromEmail));
      setIncomingCall({
        ...d,
        fromEmail: d.fromEmail || callerObj?.email,
        senderAvatar: d.senderAvatar || callerObj?.avatar || d.senderName
      });
      triggerSystemNotification(
        d.senderName,
        d.withVideo ? '📹 Videollamada entrante en Kovio+...' : '📞 Llamada de voz entrante en Kovio+...',
        true,
        totalBadgeRef.current + 1
      );
    });

    newSocket.on('call:end', (d: { fromId?: string; fromEmail?: string }) => {
      const pending = incomingCallRef.current;
      const matchesPending =
        pending &&
        ((d?.fromEmail && pending.fromEmail && d.fromEmail.toLowerCase() === pending.fromEmail.toLowerCase()) ||
          !d?.fromId ||
          d.fromId === pending.fromId);

      if (pending && matchesPending) {
        const callerInfo = usersRef.current.find((u) => u.email === pending.fromEmail || u.id === pending.fromId);
        appendCallLog({
          contactEmail: callerInfo?.email || pending.fromEmail || pending.fromId,
          contactName: callerInfo?.username || pending.senderName,
          contactAvatar: callerInfo?.avatar || pending.senderAvatar || pending.senderName,
          direction: 'missed',
          withVideo: pending.withVideo
        });
        triggerSystemNotification(
          callerInfo?.username || pending.senderName,
          pending.withVideo ? '📹 Videollamada perdida' : '📞 Llamada perdida',
          false,
          totalBadgeRef.current + 1
        );
        setIncomingCall(null);
      }

      setActiveCall((curr) => {
        if (!curr) return null;
        const matchesActive =
          (d?.fromEmail && curr.opponentEmail && d.fromEmail.toLowerCase() === curr.opponentEmail.toLowerCase()) ||
          !d?.fromId ||
          d.fromId === curr.opponentId;
        return matchesActive ? null : curr;
      });
    });

    newSocket.on('group_call:invite', (d: { callId: string; roomName: string; hostId: string; hostName: string; hostAvatar: string; withVideo: boolean; memberNames: string[] }) => {
      if (isContactBlocked(d.hostId)) return;
      playMsnSound('call');
      setIncomingGroupCall(d);
      triggerSystemNotification(
        d.roomName,
        d.withVideo ? `📹 ${d.hostName} te invita a una videollamada grupal` : `📞 ${d.hostName} te invita a una llamada grupal`,
        true,
        totalBadgeRef.current + 1
      );
    });

    newSocket.on('group:joined', (group: GroupRoom) => {
      playMsnSound('login');
      setGroups((prev) => (prev.some((g) => g.id === group.id) ? prev : [...prev, group]));
      setSelectedContact(null);
      setSelectedGroup(group);
    });

    newSocket.on('group:message', (msg: ChatMessage & { roomId: string }) => {
      playMsnSound('message');
      setMessages((p) => ({ ...p, [msg.roomId]: [...(p[msg.roomId] || []), msg] }));
      const isViewingRoom =
        document.visibilityState === 'visible' && activeTargetIdRef.current === msg.roomId;
      if (!isViewingRoom) {
        incrementUnreadChat(msg.roomId);
        triggerSystemNotification(msg.senderName, msg.text || 'Nuevo mensaje en sala grupal', false, totalBadgeRef.current + 1);
      }
    });

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      newSocket.disconnect();
    };
  }, []);
// ============================================================================
// PARTE 3 DE 3: App.tsx - Acciones de usuario, Login/Recuperación limpio y ChatPanel
// ============================================================================
  const handleSelectContact = (contact: UserSession | null, activeSock: Socket | null = socket) => {
    setSelectedContact(contact);
    if (contact) {
      clearUnreadChat(contact.email);
      clearUnreadChat(contact.id);
      if (activeSock) {
        activeSock.emit('chat:history', { contactId: contact.id, contactEmail: contact.email });
      }
    }
  };

  // Detecta si el usuario escribió un número de teléfono en lugar de un correo
  const isPhoneInput = /^\+?\d[\d\s-]{2,18}$/.test(email.trim());

  const getFullPhoneOrEmail = () => {
    const raw = email.trim();
    if (!isPhoneInput) return raw;
    const digits = raw.replace(/[^\d+]/g, '');
    return digits.startsWith('+') ? digits : `${dialCode}${digits}`;
  };

  // Envía el código de verificación de 6 dígitos por correo (Gmail) o SMS (Twilio)
  const handleSendVerificationCode = async () => {
    if (!email.trim()) {
      setLoginError('Escribe primero tu correo electrónico o teléfono.');
      return;
    }
    setLoginError(null);
    setCodeSentInfo(null);
    setIsSendingCode(true);

    const targetValue = getFullPhoneOrEmail();

    if (socket && socket.connected) {
      socket.emit('auth:send_verification_code', { target: targetValue });
      setTimeout(() => setIsSendingCode(false), 8000);
      return;
    }

    try {
      const serverUrl = import.meta.env.VITE_SERVER_URL || RAILWAY_URL;
      const res = await fetch(`${serverUrl}/api/send-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: targetValue })
      });
      const data = await res.json();
      setIsSendingCode(false);
      if (!res.ok || !data.ok) {
        setLoginError(data.error || 'No se pudo enviar el código de verificación.');
      } else {
        setCodeSentInfo({ target: data.target, channel: data.channel });
      }
    } catch {
      setIsSendingCode(false);
      setLoginError('No se pudo conectar con el servidor de Kovio+.');
    }
  };

  // Maneja el envío del formulario: Iniciar sesión, Registrarse o Restablecer contraseña
  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!socket) return;

    const cleanNick = username.trim() || (email.includes('@') ? email.split('@')[0] : 'Usuario');
    const finalIdentifier = getFullPhoneOrEmail();
    const finalPassword = password.trim();

    if (!finalIdentifier) {
      setLoginError('Introduce tu correo electrónico o número de teléfono.');
      return;
    }

    if (isRecoveryMode) {
      const strongRegex = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
      if (smsCode.trim().length !== 6) {
        setLoginError('Pulsa "Enviar código" e introduce el código de recuperación de 6 dígitos recibido.');
        return;
      }
      if (!strongRegex.test(finalPassword)) {
        setLoginError('La nueva contraseña debe tener mínimo 8 caracteres, una mayúscula, un número y un símbolo.');
        return;
      }
      setLoginError(null);
      socket.emit('auth:reset_password', {
        email: finalIdentifier,
        smsCode: smsCode.trim(),
        newPassword: finalPassword,
        status,
        publicKey: e2eeKeysRef.current?.publicKeyJwk
      });
      return;
    }

    if (isRegisterMode) {
      const strongRegex = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
      if (!strongRegex.test(finalPassword)) {
        setLoginError('La contraseña debe tener mínimo 8 caracteres, una mayúscula, un número y un símbolo.');
        return;
      }
      if (smsCode.trim().length !== 6) {
        setLoginError('Pulsa "Enviar código" e introduce el código de seguridad de 6 dígitos recibido.');
        return;
      }
    }

    if (!rememberMe) {
      localStorage.removeItem('kovio_session_data');
    }

    socket.emit('user:login', {
      username: cleanNick,
      email: finalIdentifier,
      password: finalPassword,
      smsCode: smsCode.trim(),
      isRegister: isRegisterMode,
      status,
      avatar: cleanNick,
      publicKey: e2eeKeysRef.current?.publicKeyJwk
    });
  };

  // Envío de mensajes cifrados E2EE (texto, notas de voz, fotos, vídeos, dibujos y archivos)
  const handleSendMessage = async (payload: { text?: string; mediaUrl?: string; mediaType?: 'image' | 'drawing' | 'audio' | 'video' | 'file'; fileName?: string; color?: string }) => {
    const targetId = selectedGroup ? selectedGroup.id : selectedContact?.id;
    if (!targetId || !socket || !currentUser) return;
    const formattedText = payload.text ? parseMsnEmoticons(payload.text) : '';
    const clientMsgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const sentAtMs = Date.now();

    if (selectedGroup) {
      socket.emit('group:message', { roomId: selectedGroup.id, clientMsgId, sentAtMs, ...payload, text: formattedText });
    } else if (selectedContact) {
      let wireText = formattedText;
      const peerPub = peerKeysRef.current[selectedContact.id];
      const myKeys = e2eeKeysRef.current;

      if (formattedText && myKeys && peerPub) {
        wireText = await encryptMessageE2EE(formattedText, myKeys.privateKey, peerPub);
      }

      socket.emit('chat:message', {
        to: selectedContact.id,
        toEmail: selectedContact.email,
        clientMsgId,
        sentAtMs,
        ...payload,
        text: wireText,
        senderPublicKey: myKeys?.publicKeyJwk
      });
      socket.emit('chat:typing', { to: selectedContact.id, isTyping: false });
    }

    const myMsg: ChatMessage = {
      clientMsgId,
      sentAtMs,
      fromId: 'me',
      senderName: currentUser.username,
      text: formattedText,
      mediaUrl: payload.mediaUrl,
      mediaType: payload.mediaType,
      fileName: payload.fileName,
      color: payload.color,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      isDelivered: Boolean(selectedContact && selectedContact.status !== 'offline')
    };
    setMessages((p) => ({ ...p, [targetId]: [...(p[targetId] || []), myMsg] }));
  };

  const handleEditMessage = async (chatId: string, clientMsgId: string, newPlainText: string, sentAtMs?: number) => {
    const formatted = parseMsnEmoticons(newPlainText.trim());
    if (!formatted) return;

    setMessages((prev) => ({
      ...prev,
      [chatId]: (prev[chatId] || []).map((m) =>
        m.clientMsgId === clientMsgId ? { ...m, text: formatted, isEdited: true } : m
      )
    }));

    if (selectedContact && socket && selectedContact.id === chatId) {
      let wireText = formatted;
      const peerPub = peerKeysRef.current[selectedContact.id];
      const myKeys = e2eeKeysRef.current;
      if (myKeys && peerPub) {
        wireText = await encryptMessageE2EE(formatted, myKeys.privateKey, peerPub);
      }
      socket.emit('chat:edit_message', {
        to: selectedContact.id,
        toEmail: selectedContact.email,
        clientMsgId,
        newText: wireText,
        sentAtMs
      });
    }
  };

  const handleDeleteMessage = (chatId: string, msgIndex: number, clientMsgId: string | undefined, scope: 'me' | 'everyone') => {
    if (scope === 'me') {
      setMessages((prev) => ({
        ...prev,
        [chatId]: (prev[chatId] || []).filter((_, idx) => idx !== msgIndex)
      }));
      return;
    }

    setMessages((prev) => ({
      ...prev,
      [chatId]: (prev[chatId] || []).map((m, idx) =>
        (clientMsgId ? m.clientMsgId === clientMsgId : idx === msgIndex)
          ? { ...m, text: '🚫 Eliminaste este mensaje', mediaUrl: undefined, mediaType: undefined, isDeletedForAll: true }
          : m
      )
    }));

    if (selectedContact && socket && selectedContact.id === chatId && clientMsgId) {
      socket.emit('chat:delete_message', {
        to: selectedContact.id,
        toEmail: selectedContact.email,
        clientMsgId
      });
    }
  };

  const handleSendNudge = () => {
    if (!selectedContact || !socket || !currentUser) return;
    socket.emit('chat:nudge', { to: selectedContact.id });
    playMsnSound('nudge');
    setIsNudging(true);
    setTimeout(() => setIsNudging(false), 650);
    setMessages((p) => ({
      ...p,
      [selectedContact.id]: [...(p[selectedContact.id] || []), { fromId: 'me', senderName: currentUser.username, text: '⚡ Acabas de enviar un zumbido.', timestamp: '', isSystem: true }]
    }));
  };

  const handleSendWink = (winkEmoji: string, winkName: string) => {
    if (!selectedContact || !socket || !currentUser) return;
    socket.emit('chat:wink', { to: selectedContact.id, winkEmoji, winkName });
    playMsnSound('wink');
    setActiveWink({ emoji: winkEmoji, name: winkName, sender: 'Tú' });
    setTimeout(() => setActiveWink(null), 2600);
    setMessages((p) => ({
      ...p,
      [selectedContact.id]: [...(p[selectedContact.id] || []), { fromId: 'me', senderName: currentUser.username, text: `${winkEmoji} Enviaste un guiño: ${winkName}`, timestamp: '', isSystem: true }]
    }));
  };

  // Modal único de nueva versión APK disponible (reutilizado sin duplicar código)
  const renderAndroidUpdateModal = () => {
    if (!androidUpdate) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
        <div className="w-full max-w-xs bg-white/95 border-2 border-white rounded-3xl p-5 shadow-2xl text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-full bg-sky-100 flex items-center justify-center text-2xl">
            🚀
          </div>
          <h3 className="text-base font-black text-slate-800">
            ¡Nueva versión {androidUpdate.version}!
          </h3>
          <p className="text-xs text-slate-600">
            Hay mejoras disponibles para Kovio+. Descarga el nuevo APK para actualizar al instante.
          </p>
          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAndroidUpdate(null)}
              className="flex-1 py-2 rounded-full text-xs font-bold text-slate-500 bg-slate-100 hover:bg-slate-200 cursor-pointer"
            >
              Más tarde
            </button>
            <button
              type="button"
              onClick={() => openUrl(androidUpdate.url)}
              className="flex-1 py-2 rounded-full text-xs font-bold text-white bg-gradient-to-r from-[#0284c7] to-[#22c55e] shadow-md cursor-pointer"
            >
              Actualizar ahora
            </button>
          </div>
        </div>
      </div>
    );
  };

  // ==========================================================================
  // VISTA 1: Pantalla de Login, Registro y Recuperación de contraseña
  // ==========================================================================
  if (!currentUser) {
    const isConnected = status !== 'offline';
    return (
      <div className="h-full min-h-0 w-full overflow-y-auto flex items-center justify-center p-4 relative bg-gradient-to-b from-[#cdeeff] via-[#e2f5ff] to-[#bfe6fb]">
        <div className="absolute top-10 left-14 w-32 h-32 rounded-full bg-white/45 border border-white/90 shadow-[inset_0_6px_16px_rgba(255,255,255,0.95),0_8px_20px_rgba(14,165,233,0.1)] pointer-events-none" />
        <div className="absolute top-28 left-44 w-10 h-10 rounded-full bg-sky-200/40 border border-white pointer-events-none" />
        <div className="absolute bottom-12 right-16 w-40 h-40 rounded-full bg-white/45 border border-white/90 shadow-[inset_0_6px_18px_rgba(255,255,255,0.95),0_8px_24px_rgba(14,165,233,0.12)] pointer-events-none" />
        <div className="absolute bottom-36 right-52 w-12 h-12 rounded-full bg-emerald-200/35 border border-white pointer-events-none" />
        <div className="absolute top-1/3 right-1/4 w-16 h-16 rounded-full bg-white/55 border border-white shadow-[inset_0_3px_8px_rgba(255,255,255,0.9)] pointer-events-none" />
        <div className="absolute bottom-1/4 left-1/4 w-20 h-20 rounded-full bg-white/45 border border-white/85 pointer-events-none" />

        <form
          onSubmit={handleLogin}
          className="relative my-auto w-full max-w-[355px] overflow-hidden bg-gradient-to-b from-white via-[#f5fbff] to-[#d9f0fc] backdrop-blur-xl rounded-[38px] shadow-[0_24px_55px_rgba(2,132,199,0.24),inset_0_2px_4px_rgba(255,255,255,1)] border-[2.5px] border-white px-6 py-7 flex flex-col items-center"
        >
          <svg
            viewBox="0 0 400 140"
            className="absolute bottom-0 inset-x-0 w-full h-36 pointer-events-none opacity-75"
            preserveAspectRatio="none"
          >
            <path
              d="M0,45 C110,95 260,5 400,55 L400,140 L0,140 Z"
              fill="url(#cardWaveGrad)"
            />
            <defs>
              <linearGradient id="cardWaveGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#bae6fd" stopOpacity="0.65" />
                <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0.45" />
              </linearGradient>
            </defs>
          </svg>

          <div className="absolute top-8 left-7 w-7 h-7 rounded-full bg-gradient-to-br from-white/90 to-sky-200/50 border border-white shadow-xs pointer-events-none" />
          <div className="absolute top-20 left-5 w-3.5 h-3.5 rounded-full bg-white/80 border border-sky-200 pointer-events-none" />
          <div className="absolute top-10 right-6 w-14 h-14 rounded-full bg-gradient-to-br from-white/80 to-sky-200/40 border border-white/90 shadow-xs pointer-events-none" />
          <div className="absolute top-28 right-8 w-5 h-5 rounded-full bg-emerald-200/50 border border-white pointer-events-none" />
          <div className="absolute bottom-24 left-4 w-9 h-9 rounded-full bg-sky-200/40 border border-white/90 pointer-events-none" />
          <div className="absolute bottom-14 right-5 w-11 h-11 rounded-full bg-white/60 border border-white pointer-events-none" />

          <svg viewBox="0 0 24 24" className="w-4 h-4 text-white drop-shadow-[0_0_4px_#38bdf8] absolute top-12 left-16 pointer-events-none animate-pulse">
            <path fill="currentColor" d="M12 1 L14.5 9.5 L23 12 L14.5 14.5 L12 23 L9.5 14.5 L1 12 L9.5 9.5 Z" />
          </svg>
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-sky-300 drop-shadow-[0_0_3px_#ffffff] absolute top-24 right-14 pointer-events-none">
            <path fill="currentColor" d="M12 1 L14.5 9.5 L23 12 L14.5 14.5 L12 23 L9.5 14.5 L1 12 L9.5 9.5 Z" />
          </svg>
          <svg viewBox="0 0 24 24" className="w-3 h-3 text-emerald-300 drop-shadow-[0_0_3px_#ffffff] absolute top-40 left-10 pointer-events-none">
            <path fill="currentColor" d="M12 1 L14.5 9.5 L23 12 L14.5 14.5 L12 23 L9.5 14.5 L1 12 L9.5 9.5 Z" />
          </svg>
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 text-white drop-shadow-[0_0_4px_#22c55e] absolute bottom-20 right-12 pointer-events-none animate-pulse">
            <path fill="currentColor" d="M12 1 L14.5 9.5 L23 12 L14.5 14.5 L12 23 L9.5 14.5 L1 12 L9.5 9.5 Z" />
          </svg>

          {isLoggingIn ? (
            <div className="relative z-10 w-full">
              <KovioLoadingAstronauts />
            </div>
          ) : (
            <div className="relative z-10 w-full flex flex-col items-center">
              <KovioLogo isConnected={isConnected} />
              <div className="mt-3 text-center relative">
                <h1 className="text-[44px] leading-none font-black tracking-tight bg-gradient-to-r from-[#0284c7] via-[#0ea5e9] to-[#22c55e] bg-clip-text text-transparent drop-shadow-[0_2px_3px_rgba(14,165,233,0.18)]">
                  Kovio<sup className="text-2xl text-[#22c55e] font-black ml-0.5">+</sup>
                </h1>
                <p className="text-xs font-semibold text-[#3b6e8c] mt-1">
                  {isRecoveryMode ? 'Recuperar acceso a tu cuenta' : 'Conecta con tu mundo'}
                </p>
              </div>

              {loginError && (
                <div className="w-full mt-3 text-xs text-red-700 bg-red-50 border border-red-300 rounded-xl px-3 py-2 font-medium text-center">
                  ⚠️ {loginError}
                </div>
              )}

              {codeSentInfo && (
                <div className="w-full mt-3 text-[11px] text-sky-900 bg-sky-50 border border-sky-300 rounded-xl px-3 py-2 font-medium text-center">
                  {codeSentInfo.channel === 'email' ? (
                    <>📧 Código de seguridad enviado al correo <b>{codeSentInfo.target}</b>. Revisa tu bandeja de entrada o spam.</>
                  ) : (
                    <>📱 Código SMS enviado al teléfono <b>{codeSentInfo.target}</b>.</>
                  )}
                </div>
              )}

              <div className="w-full mt-4 bg-white/80 backdrop-blur-md rounded-[26px] p-4 border border-white shadow-[0_4px_16px_rgba(14,116,144,0.06),inset_0_1px_3px_rgba(255,255,255,1)] space-y-2.5">
                {isRegisterMode && !isRecoveryMode && (
                  <div className="relative flex items-center bg-white border border-[#bae6fd] rounded-xl shadow-[inset_0_1px_2px_rgba(2,132,199,0.06)] focus-within:border-[#38bdf8]">
                    <User className="w-4 h-4 text-[#7dd3fc] ml-3.5 shrink-0" />
                    <input
                      type="text"
                      required
                      placeholder="Tu Nick (Ej. Jonatan)"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full px-3 py-2.5 text-xs font-medium text-slate-700 bg-transparent focus:outline-none"
                    />
                  </div>
                )}

                <div className="relative flex items-center bg-white border border-[#bae6fd] rounded-xl shadow-[inset_0_1px_2px_rgba(2,132,199,0.06)] focus-within:border-[#38bdf8] pr-1.5">
                  {isPhoneInput ? (
                    <select
                      value={dialCode}
                      onChange={(e) => setDialCode(e.target.value)}
                      aria-label="Código de país"
                      className="ml-1.5 pl-1.5 pr-1 py-1.5 text-[11px] font-bold text-[#0369a1] bg-sky-50 border border-sky-200 rounded-lg focus:outline-none cursor-pointer shrink-0 max-w-[94px]"
                    >
                      {COUNTRY_DIAL_CODES.map((c) => (
                        <option key={`${c.iso}-${c.dial}`} value={c.dial}>
                          {c.flag} {c.dial} ({c.name})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <User className="w-4 h-4 text-[#7dd3fc] ml-3.5 shrink-0" />
                  )}
                  <input
                    type="text"
                    required
                    placeholder="Correo o teléfono"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setCodeSentInfo(null);
                      if (!isRegisterMode && !isRecoveryMode && e.target.value.includes('@')) {
                        setUsername(e.target.value.split('@')[0]);
                      }
                    }}
                    className="w-full px-2.5 py-2.5 text-xs font-medium text-slate-700 bg-transparent focus:outline-none min-w-0"
                  />
                  {(isRegisterMode || isRecoveryMode) && (
                    <button
                      type="button"
                      disabled={isSendingCode}
                      onClick={handleSendVerificationCode}
                      className="shrink-0 px-2.5 py-1.5 rounded-lg bg-sky-100 hover:bg-sky-200 disabled:opacity-60 text-[#0369a1] font-bold text-[10px] cursor-pointer transition"
                    >
                      {isSendingCode ? 'Enviando...' : 'Enviar código'}
                    </button>
                  )}
                </div>

                {(isRegisterMode || isRecoveryMode) && (
                  <div className="relative flex items-center bg-white border border-emerald-300 rounded-xl shadow-[inset_0_1px_2px_rgba(34,197,94,0.08)] focus-within:border-emerald-500 px-3.5 py-2">
                    <Smartphone className="w-4 h-4 text-emerald-500 mr-2.5 shrink-0" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      placeholder="Código de seguridad (6 dígitos)"
                      value={smsCode}
                      onChange={(e) => setSmsCode(e.target.value.replace(/\D/g, ''))}
                      className="w-full text-xs font-bold tracking-[0.25em] text-slate-700 bg-transparent focus:outline-none"
                    />
                  </div>
                )}

                <div className="relative flex items-center bg-white border border-[#bae6fd] rounded-xl shadow-[inset_0_1px_2px_rgba(2,132,199,0.06)] focus-within:border-[#38bdf8] px-3.5 py-1.5">
                  <Lock className="w-4 h-4 text-[#7dd3fc] mr-2.5 shrink-0" />
                  <div className="flex-1 flex flex-col">
                    <span className="text-[9px] font-semibold text-slate-400 leading-tight">
                      {isRecoveryMode ? 'Nueva contraseña' : 'Contraseña'}
                    </span>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      placeholder="••••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full text-xs font-bold text-slate-700 bg-transparent focus:outline-none leading-tight tracking-wider"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="text-slate-400 hover:text-[#0284c7] cursor-pointer ml-2"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {(isRegisterMode || isRecoveryMode) && (
                  <div className="px-2.5 py-1.5 rounded-xl bg-sky-50/90 border border-sky-200/80 text-[10px] space-y-0.5">
                    <p className="font-bold text-sky-900">
                      {isRecoveryMode ? 'Requisitos de la nueva contraseña:' : 'Requisitos de contraseña segura:'}
                    </p>
                    <div className="grid grid-cols-2 gap-x-2 text-slate-500">
                      <span className={password.length >= 8 ? 'text-emerald-600 font-bold' : ''}>
                        {password.length >= 8 ? '✓' : '•'} Mínimo 8 caracteres
                      </span>
                      <span className={/[A-Z]/.test(password) ? 'text-emerald-600 font-bold' : ''}>
                        {/[A-Z]/.test(password) ? '✓' : '•'} Una mayúscula (A-Z)
                      </span>
                      <span className={/\d/.test(password) ? 'text-emerald-600 font-bold' : ''}>
                        {/\d/.test(password) ? '✓' : '•'} Un número (0-9)
                      </span>
                      <span className={/[^A-Za-z0-9]/.test(password) ? 'text-emerald-600 font-bold' : ''}>
                        {/[^A-Za-z0-9]/.test(password) ? '✓' : '•'} Un símbolo (!@#$...)
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between bg-white border border-[#bae6fd] rounded-xl px-3.5 py-2 text-xs shadow-[inset_0_1px_2px_rgba(2,132,199,0.06)]">
                  <span className="text-slate-500 font-medium flex items-center gap-2">
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        status === 'online'
                          ? 'bg-[#22c55e] shadow-[0_0_6px_#22c55e]'
                          : status === 'busy'
                          ? 'bg-red-500 shadow-[0_0_6px_#ef4444]'
                          : status === 'away'
                          ? 'bg-amber-400 shadow-[0_0_6px_#fbbf24]'
                          : 'bg-slate-400'
                      }`}
                    />
                    Estado inicial:
                  </span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as UserSession['status'])}
                    className="font-bold text-slate-700 bg-transparent focus:outline-none cursor-pointer"
                  >
                    <option value="online">Conectado</option>
                    <option value="busy">Ocupado</option>
                    <option value="away">Ausente</option>
                    <option value="offline">Desconectado</option>
                  </select>
                </div>

                {!isRecoveryMode && (
                  <div className="flex items-center justify-between text-[11px] px-0.5 pt-0.5">
                    <label className="flex items-center gap-1.5 text-slate-500 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="rounded border-sky-300 text-sky-600 focus:ring-0 cursor-pointer"
                      />
                      Recordar sesión
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setIsRecoveryMode(true);
                        setIsRegisterMode(false);
                        setLoginError(null);
                        setCodeSentInfo(null);
                        setSmsCode('');
                        setPassword('');
                      }}
                      className="font-bold text-[#0369a1] hover:underline cursor-pointer"
                    >
                      Olvidé mi contraseña
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full py-2.5 mt-1 rounded-full font-bold text-sm text-white relative overflow-hidden shadow-[0_8px_18px_rgba(14,165,233,0.35),inset_0_1px_1px_rgba(255,255,255,0.95)] bg-gradient-to-r from-[#0284c7] via-[#0ea5e9] to-[#22c55e] hover:brightness-105 active:scale-[0.99] transition cursor-pointer"
                >
                  <span className="absolute inset-x-3 top-0.5 h-1/2 bg-gradient-to-b from-white/50 to-white/10 rounded-full pointer-events-none" />
                  <span className="relative drop-shadow-xs">
                    {isRecoveryMode
                      ? 'Restablecer contraseña y entrar'
                      : isRegisterMode
                      ? 'Registrarse'
                      : 'Iniciar sesión'}
                  </span>
                </button>
              </div>

              <div className="mt-4 text-center space-y-1">
                {isRecoveryMode ? (
                  <p className="text-[11px] text-slate-600">
                    ¿Recordaste tu contraseña?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setIsRecoveryMode(false);
                        setLoginError(null);
                        setCodeSentInfo(null);
                        setSmsCode('');
                      }}
                      className="font-bold text-[#0369a1] hover:underline cursor-pointer"
                    >
                      Volver a iniciar sesión
                    </button>
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-600">
                    {isRegisterMode ? '¿Ya tienes cuenta?' : '¿No tienes cuenta?'}{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setIsRegisterMode((prev) => !prev);
                        setLoginError(null);
                        setCodeSentInfo(null);
                      }}
                      className="font-bold text-[#0369a1] hover:underline cursor-pointer"
                    >
                      {isRegisterMode ? 'Iniciar sesión' : 'Regístrate'}
                    </button>
                  </p>
                )}
                <div>
                  <button
                    type="button"
                    onClick={() =>
                      alert(`Kovio+ Messenger v${APP_VERSION}\n• Inicia sesión, regístrate o recupera tu contraseña con tu correo o teléfono.`)
                    }
                    className="text-[11px] font-bold text-[#0369a1] hover:underline cursor-pointer"
                  >
                    Ayuda
                  </button>
                </div>
                <p className="text-[10px] text-slate-400 font-medium pt-0.5">Kovio Messenger v{APP_VERSION}</p>
              </div>
            </div>
          )}
        </form>

        {renderAndroidUpdateModal()}
      </div>
    );
  }

  // ==========================================================================
  // VISTA 2: Panel principal de Kovio+ (Chats, Grupos, Historias, Canales, Llamadas)
  // ==========================================================================
  const visibleUsers = users.filter((u) => u.email !== currentUser.email && u.id !== socket?.id);

  return (
    <div className="kovio-chat-wrapper h-dvh flex flex-col relative overflow-hidden bg-gradient-to-br from-[#bce6ff] via-[#dff3ff] to-[#a9defc]">
      <style>{`
        @keyframes kovioFloatBubble {
          0%, 100% { transform: translateY(0px) scale(1); }
          50% { transform: translateY(-16px) scale(1.04); }
        }
        @keyframes kovioSparkle {
          0%, 100% { opacity: 0.35; transform: scale(0.85) rotate(0deg); }
          50% { opacity: 1; transform: scale(1.15) rotate(15deg); }
        }
        .kovio-chat-wrapper > div:last-child {
          position: relative;
          z-index: 10;
        }
        .kovio-chat-wrapper .bg-white {
          background-color: rgba(255, 255, 255, 0.84) !important;
          backdrop-filter: blur(14px);
          border-color: rgba(255, 255, 255, 0.95) !important;
          box-shadow: 0 18px 45px rgba(2, 132, 199, 0.16), inset 0 1px 2px rgba(255, 255, 255, 1) !important;
        }
        .kovio-chat-wrapper .msn-theme-sky {
          background: linear-gradient(135deg, #0284c7 0%, #0ea5e9 55%, #22c55e 100%) !important;
          position: relative;
          overflow: hidden;
        }
        .kovio-chat-wrapper .msn-theme-sky::after {
          content: '';
          position: absolute;
          top: -40%;
          left: -10%;
          width: 120%;
          height: 85%;
          background: linear-gradient(to bottom, rgba(255,255,255,0.45), rgba(255,255,255,0.05));
          border-radius: 50%;
          pointer-events: none;
        }
        .kovio-chat-wrapper .msn-btn-glossy,
        .kovio-chat-wrapper button[type="submit"] {
          background: linear-gradient(90deg, #0284c7 0%, #0ea5e9 55%, #22c55e 100%) !important;
          color: #ffffff !important;
          border: 1px solid rgba(255, 255, 255, 0.85) !important;
          box-shadow: 0 4px 12px rgba(14, 165, 233, 0.28), inset 0 1px 1px rgba(255, 255, 255, 0.9) !important;
          border-radius: 9999px !important;
          transition: transform 0.15s ease, filter 0.15s ease !important;
        }
        .kovio-chat-wrapper .msn-btn-glossy:hover,
        .kovio-chat-wrapper button[type="submit"]:hover {
          filter: brightness(1.07);
          transform: translateY(-1px);
        }
      `}</style>

      <div
        className="absolute top-8 left-8 w-36 h-36 rounded-full bg-white/45 border border-white shadow-[inset_0_6px_18px_rgba(255,255,255,0.95)] pointer-events-none"
        style={{ animation: 'kovioFloatBubble 7s ease-in-out infinite' }}
      />
      <div
        className="absolute bottom-10 right-10 w-44 h-44 rounded-full bg-white/40 border border-white shadow-[inset_0_6px_20px_rgba(255,255,255,0.95)] pointer-events-none"
        style={{ animation: 'kovioFloatBubble 9s ease-in-out infinite 1.5s' }}
      />
      <div
        className="absolute top-1/4 right-16 w-16 h-16 rounded-full bg-emerald-200/35 border border-white/90 pointer-events-none"
        style={{ animation: 'kovioFloatBubble 6s ease-in-out infinite 0.8s' }}
      />
      <div
        className="absolute bottom-1/3 left-12 w-20 h-20 rounded-full bg-sky-200/40 border border-white/90 pointer-events-none"
        style={{ animation: 'kovioFloatBubble 8s ease-in-out infinite 2s' }}
      />

      <svg
        viewBox="0 0 24 24"
        className="w-5 h-5 text-white drop-shadow-[0_0_6px_#0ea5e9] absolute top-14 left-1/3 pointer-events-none"
        style={{ animation: 'kovioSparkle 3.5s ease-in-out infinite' }}
      >
        <path fill="currentColor" d="M12 1 L14.5 9.5 L23 12 L14.5 14.5 L12 23 L9.5 14.5 L1 12 L9.5 9.5 Z" />
      </svg>
      <svg
        viewBox="0 0 24 24"
        className="w-4 h-4 text-emerald-200 drop-shadow-[0_0_6px_#22c55e] absolute bottom-16 right-1/3 pointer-events-none"
        style={{ animation: 'kovioSparkle 4.2s ease-in-out infinite 1s' }}
      >
        <path fill="currentColor" d="M12 1 L14.5 9.5 L23 12 L14.5 14.5 L12 23 L9.5 14.5 L1 12 L9.5 9.5 Z" />
      </svg>

      <svg
        viewBox="0 0 1440 220"
        className="absolute bottom-0 inset-x-0 w-full h-44 pointer-events-none opacity-65"
        preserveAspectRatio="none"
      >
        <path
          d="M0,90 C360,180 720,10 1080,100 C1260,145 1380,115 1440,95 L1440,220 L0,220 Z"
          fill="rgba(255, 255, 255, 0.45)"
        />
      </svg>

      <ChatPanel
        socket={socket}
        currentUser={currentUser}
        otherUsers={visibleUsers}
        unreadByChat={unreadByChat}
        unseenMissedCallsCount={unseenMissedCalls}
        onClearUnseenMissedCalls={() => {
          setUnseenMissedCalls(0);
          if (currentUser?.email) {
            localStorage.setItem(`kovio_unseen_missed_${currentUser.email}`, '0');
          }
        }}
        stories={stories}
        storyPrivacy={storyPrivacy}
        onUpdateStoryPrivacy={(nextRule) => {
          setStoryPrivacy(nextRule);
          localStorage.setItem(`kovio_story_privacy_${currentUser.email}`, JSON.stringify(nextRule));
          socket?.emit('story:privacy_update', nextRule);
        }}
        onCreateStory={(data) => socket?.emit('story:create', { ...data, privacy: storyPrivacy })}
        onDeleteStory={(storyId) => socket?.emit('story:delete', { storyId })}
        channels={channels}
        onCreateChannel={(name, description, allowSubscribersPost) =>
          socket?.emit('channel:create', { name, description, allowSubscribersPost })
        }
        onToggleChannelPosting={(channelId, allowSubscribersPost) =>
          socket?.emit('channel:toggle_posting', { channelId, allowSubscribersPost })
        }
        onFollowChannel={(channelId) => socket?.emit('channel:follow', { channelId })}
        onPostChannel={(channelId, text, mediaUrl) => socket?.emit('channel:post', { channelId, text, mediaUrl })}
        selectedContact={selectedContact}
        setSelectedContact={(c) => handleSelectContact(c)}
        groups={groups}
        selectedGroup={selectedGroup}
        setSelectedGroup={(g) => {
          setSelectedGroup(g);
          if (g) clearUnreadChat(g.id);
        }}
        onCreateGroup={(roomName, memberIds) => {
          const roomId = `room_${Date.now()}`;
          socket?.emit('group:create', { roomId, roomName, memberIds });
        }}
        onDeleteGroup={(roomId) => {
          setGroups((prev) => prev.filter((g) => g.id !== roomId));
          clearUnreadChat(roomId);
          if (selectedGroup?.id === roomId) setSelectedGroup(null);
          socket?.emit('group:leave', { roomId });
        }}
        messages={messages}
        inputText={inputText}
        setInputText={setInputText}
        onUpdateProfile={(data) => {
          setCurrentUser({ ...currentUser, ...data });
          socket?.emit('user:update', data);
        }}
        onSendMessage={handleSendMessage}
        onEditMessage={handleEditMessage}
        onDeleteMessage={handleDeleteMessage}
        onSendNudge={handleSendNudge}
        onSendWink={handleSendWink}
        onInviteGame={(gameType) => {
          if (!selectedContact || !socket || !currentUser) return;
          socket.emit('game:invite', { to: selectedContact.id, gameType });
          setMessages((p) => ({
            ...p,
            [selectedContact.id]: [...(p[selectedContact.id] || []), { fromId: 'me', senderName: currentUser.username, text: `🎮 Invitaste a ${selectedContact.username} a jugar a ${gameType === 'checkers' ? 'Damas' : '3 en Raya'}.`, timestamp: '', isSystem: true }]
          }));
        }}
        activeGame={activeGame}
        onCloseGame={() => setActiveGame(null)}
        gameInvite={gameInvite}
        onAcceptGame={() => gameInvite && socket?.emit('game:accept', { to: gameInvite.fromId, gameType: gameInvite.gameType })}
        onDeclineGame={() => setGameInvite(null)}
        incomingCall={incomingCall}
        activeCall={activeCall}
        incomingGroupCall={incomingGroupCall}
        activeGroupCall={activeGroupCall}
        onStartGroupCall={(roomName, memberEmails, withVideo) => {
          const callId = `gcall_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          socket?.emit('group_call:start', { callId, roomName, memberEmails, withVideo });
          setActiveGroupCall({ callId, roomName, withVideo });
        }}
        onAcceptGroupCall={() => {
          if (!incomingGroupCall) return;
          setActiveGroupCall({
            callId: incomingGroupCall.callId,
            roomName: incomingGroupCall.roomName,
            withVideo: incomingGroupCall.withVideo
          });
          setIncomingGroupCall(null);
        }}
        onDeclineGroupCall={() => setIncomingGroupCall(null)}
        onEndGroupCall={() => setActiveGroupCall(null)}
        callHistory={callHistory}
        onClearCallHistory={() => {
          setCallHistory([]);
          setUnseenMissedCalls(0);
          if (currentUser?.email) {
            localStorage.removeItem(`kovio_call_history_${currentUser.email}`);
            localStorage.setItem(`kovio_unseen_missed_${currentUser.email}`, '0');
          }
        }}
        onCallFromHistory={(entry) => {
          const target = users.find((u) => u.email === entry.contactEmail);
          if (!target) {
            alert(`El usuario ${entry.contactName} no está disponible en este momento.`);
            return;
          }
          setSelectedGroup(null);
          handleSelectContact(target);
          appendCallLog({
            contactEmail: target.email,
            contactName: target.username,
            contactAvatar: target.avatar,
            direction: 'outgoing',
            withVideo: entry.withVideo
          });
          setActiveCall({
            opponentId: target.id,
            opponentEmail: target.email,
            opponentName: target.username,
            opponentAvatar: target.avatar,
            isCaller: true,
            withVideo: entry.withVideo
          });
        }}
        onStartCall={(withVideo) => {
          if (!selectedContact) return;
          appendCallLog({
            contactEmail: selectedContact.email,
            contactName: selectedContact.username,
            contactAvatar: selectedContact.avatar,
            direction: 'outgoing',
            withVideo
          });
          setActiveCall({
            opponentId: selectedContact.id,
            opponentEmail: selectedContact.email,
            opponentName: selectedContact.username,
            opponentAvatar: selectedContact.avatar,
            isCaller: true,
            withVideo
          });
        }}
        onAcceptCall={() => {
          if (!incomingCall) return;
          const callerInfo = users.find((u) => u.email === incomingCall.fromEmail || u.id === incomingCall.fromId);
          appendCallLog({
            contactEmail: callerInfo?.email || incomingCall.fromEmail || incomingCall.fromId,
            contactName: callerInfo?.username || incomingCall.senderName,
            contactAvatar: callerInfo?.avatar || incomingCall.senderAvatar || incomingCall.senderName,
            direction: 'incoming',
            withVideo: incomingCall.withVideo
          });
          setActiveCall({
            opponentId: callerInfo?.id || incomingCall.fromId,
            opponentEmail: callerInfo?.email || incomingCall.fromEmail,
            opponentName: callerInfo?.username || incomingCall.senderName,
            opponentAvatar: callerInfo?.avatar || incomingCall.senderAvatar,
            isCaller: false,
            withVideo: incomingCall.withVideo,
            offer: incomingCall.offer
          });
          setIncomingCall(null);
        }}
        onDeclineCall={() => {
          if (incomingCall) {
            const callerInfo = users.find((u) => u.email === incomingCall.fromEmail || u.id === incomingCall.fromId);
            appendCallLog({
              contactEmail: callerInfo?.email || incomingCall.fromEmail || incomingCall.fromId,
              contactName: callerInfo?.username || incomingCall.senderName,
              contactAvatar: callerInfo?.avatar || incomingCall.senderAvatar || incomingCall.senderName,
              direction: 'missed',
              withVideo: incomingCall.withVideo
            });
            socket?.emit('call:end', {
              to: incomingCall.fromId,
              toEmail: incomingCall.fromEmail
            });
          }
          setIncomingCall(null);
        }}
        onEndCall={() => setActiveCall(null)}
        onTyping={(isTyping) => selectedContact && socket?.emit('chat:typing', { to: selectedContact.id, isTyping })}
        typingUser={typingUser}
        isNudging={isNudging}
        activeWink={activeWink}
        toastUser={toastUser}
      />

      {renderAndroidUpdateModal()}
    </div>
  );
}

