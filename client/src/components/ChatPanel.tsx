import React, { useRef, useEffect, useState, useMemo } from 'react';
import { Socket } from 'socket.io-client';
import { HandwritingPad } from './HandwritingPad';
import { MsnToolbar } from './MsnToolbar';
import { MsnGamesPanel } from './MsnGamesPanel';
import { MsnStatusGem } from './MsnBuddiesLogo';
import { KovioLogo } from './KovioLogo';
import { CreateGroupModal } from './CreateGroupModal';
import { MsnCallPanel } from './MsnCallPanel';
import { MsnWinkOverlay } from './MsnWinkOverlay';
import { WhatsappEmojiText } from './WhatsappEmojiText';
import { MsnStoriesBar, type MsnStory } from './MsnStoriesBar';
import {
  Send, LogOut, ArrowLeft, Music, Camera, Search, UserPlus,
  ChevronDown, ChevronRight, MessageSquare, Phone, Video,
  Palette, List, Mail, Pencil, X, Ban, UserCheck, Mic, Check, CheckCheck
} from 'lucide-react';

// Puente nativo opcional para leer contactos del teléfono cuando se ejecuta en Android WebView
declare global {
  interface Window {
    KovioContacts?: {
      getPhoneNumbers: () => string;
    };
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
}

export interface GroupRoom {
  id: string;
  name: string;
  members: string[];
}

export interface ChatMessage {
  clientMsgId?: string;
  fromId: string;
  senderName: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'drawing' | 'audio' | 'video' | 'file';
  fileName?: string;
  color?: string;
  timestamp: string;
  isSystem?: boolean;
  isDelivered?: boolean;
  isPlayed?: boolean;
}

export const STATUS_COLORS = {
  online: 'border-[#55c828] shadow-[0_0_8px_#55c828]',
  busy: 'border-[#e82e2e] shadow-[0_0_8px_#e82e2e]',
  away: 'border-[#f59e0b] shadow-[0_0_8px_#f59e0b]',
  offline: 'border-gray-400 grayscale'
};

export const STATUS_LABELS = {
  online: 'Disponible',
  busy: 'Ocupado',
  away: 'Ausente',
  offline: 'Sin conexión'
};

interface ChatPanelProps {
  socket: Socket | null;
  currentUser: Omit<UserSession, 'id'>;
  otherUsers: UserSession[];
  stories: MsnStory[];
  onCreateStory: (data: { mediaUrl?: string; caption?: string; bgColor?: string }) => void;
  selectedContact: UserSession | null;
  setSelectedContact: (user: UserSession | null) => void;
  groups: GroupRoom[];
  selectedGroup: GroupRoom | null;
  setSelectedGroup: (group: GroupRoom | null) => void;
  onCreateGroup: (roomName: string, memberIds: string[]) => void;
  onDeleteGroup: (roomId: string) => void;
  messages: Record<string, ChatMessage[]>;
  inputText: string;
  setInputText: React.Dispatch<React.SetStateAction<string>>;
  onUpdateProfile: (data: Partial<UserSession>) => void;
  onSendMessage: (payload: { text?: string; mediaUrl?: string; mediaType?: 'image' | 'drawing' | 'audio' | 'video' | 'file'; fileName?: string; color?: string }) => void;
  onSendNudge: () => void;
  onSendWink: (emoji: string, name: string) => void;
  onInviteGame: (gameType: 'tictactoe' | 'checkers') => void;
  activeGame: { opponentId: string; gameType: 'tictactoe' | 'checkers'; myTurn: boolean } | null;
  onCloseGame: () => void;
  gameInvite: { fromId: string; senderName: string; gameType: 'tictactoe' | 'checkers' } | null;
  onAcceptGame: () => void;
  onDeclineGame: () => void;
  incomingCall: { fromId: string; senderName: string; offer: RTCSessionDescriptionInit; withVideo: boolean } | null;
  activeCall: { opponentId: string; opponentName: string; isCaller: boolean; withVideo: boolean; offer?: RTCSessionDescriptionInit | null } | null;
  onStartCall: (withVideo: boolean) => void;
  onAcceptCall: () => void;
  onDeclineCall: () => void;
  onEndCall: () => void;
  onTyping: (isTyping: boolean) => void;
  typingUser: string | null;
  isNudging: boolean;
  activeWink: { emoji: string; name: string; sender: string } | null;
  toastUser: UserSession | null;
}

/**
 * Burbuja de nota de voz estilo Kovio+ / WhatsApp:
 * - Fondo celeste uniforme sin recuadros grises.
 * - Impide la descarga del audio (controlsList="nodownload" + bloqueo de clic derecho).
 * - Incluye botón rápido de velocidad (1x -> 1.5x -> 2x) estilo WhatsApp.
 * - Muestra 1 check (Enviado si estaba desconectado), 2 checks grises (Entregado)
 *   y 2 checks azules (Reproducido) en tiempo real.
 */
function KovioAudioBubble({
  msg,
  socket,
  selectedContact
}: {
  msg: ChatMessage;
  socket: Socket | null;
  selectedContact: UserSession | null;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);

  const cyclePlaybackSpeed = () => {
    const nextSpeed: 1 | 1.5 | 2 = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(nextSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
  };

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="mt-1.5 ml-2 inline-flex flex-col gap-1 bg-gradient-to-r from-[#e0f2fe] to-[#bae6fd]/80 border border-sky-300/80 rounded-2xl px-3 py-2 shadow-xs max-w-full sm:max-w-sm select-none"
    >
      <div className="flex items-center gap-2">
        <div
          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors duration-300 ${
            msg.isPlayed ? 'bg-[#0284c7] text-white shadow-xs' : 'bg-white/90 text-sky-600 shadow-2xs'
          }`}
        >
          <Mic className="w-3.5 h-3.5" />
        </div>

        <audio
          ref={audioRef}
          controls
          controlsList="nodownload noplaybackrate"
          src={msg.mediaUrl}
          onLoadedMetadata={() => {
            if (audioRef.current) audioRef.current.playbackRate = speed;
          }}
          onPlay={(e) => {
            if (audioRef.current) audioRef.current.playbackRate = speed;
            // Notifica en tiempo real al emisor la primera vez que se escucha el audio
            if (msg.fromId !== 'me' && socket && selectedContact && !e.currentTarget.dataset.reportedPlayed) {
              e.currentTarget.dataset.reportedPlayed = 'true';
              socket.emit('chat:audio_played', {
                to: selectedContact.id,
                toEmail: selectedContact.email,
                clientMsgId: msg.clientMsgId,
                mediaUrl: msg.mediaUrl,
                timestamp: msg.timestamp
              });
            }
          }}
          className="kovio-audio-player h-8 w-44 sm:w-52 bg-transparent focus:outline-none"
        />

        {/* Botón píldora de velocidad estilo WhatsApp (1x / 1.5x / 2x) */}
        <button
          type="button"
          onClick={cyclePlaybackSpeed}
          title="Cambiar velocidad de reproducción"
          className="px-2 py-0.5 rounded-full bg-white/90 hover:bg-white text-[#0369a1] border border-sky-300 text-[11px] font-extrabold shadow-2xs shrink-0 cursor-pointer transition active:scale-95"
        >
          {speed}x
        </button>
      </div>

      {/* Estado de entrega y reproducción estilo WhatsApp para mis notas de voz */}
      {msg.fromId === 'me' && (
        <div className="flex items-center justify-end gap-1 text-[10px] font-bold pr-1 -mt-0.5">
          {msg.isPlayed ? (
            <span className="text-[#0284c7] flex items-center gap-0.5" title="Reproducido por tu contacto">
              <CheckCheck className="w-3.5 h-3.5 text-[#0284c7]" /> Reproducido
            </span>
          ) : msg.isDelivered ? (
            <span className="text-slate-500 flex items-center gap-0.5" title="Entregado en su dispositivo">
              <CheckCheck className="w-3.5 h-3.5 text-slate-400" /> Entregado
            </span>
          ) : (
            <span className="text-slate-400 flex items-center gap-0.5" title="Enviado al servidor (contacto desconectado)">
              <Check className="w-3.5 h-3.5 text-slate-400" /> Enviado
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Dibuja el avatar estilo robot/astronauta clásico de Kovio+
 * cuando el usuario no tiene una imagen personalizada cargada.
 */
function KovioBotAvatar({ name, className }: { name: string; className: string }) {
  const isGreen = name.length % 2 === 0;
  const gradId = `botGrad_${isGreen ? 'G' : 'B'}_${name.replace(/\W/g, '') || 'default'}`;

  return (
    <div className={`${className} rounded-lg bg-gradient-to-b from-[#e0f4ff] to-[#bae6fd] flex items-center justify-center overflow-hidden border border-white shadow-inner`}>
      <svg viewBox="0 0 100 100" className="w-full h-full">
        <defs>
          <radialGradient id={gradId} cx="35%" cy="25%" r="75%">
            <stop offset="0%" stopColor={isGreen ? '#dcfce7' : '#e0f2fe'} />
            <stop offset="45%" stopColor={isGreen ? '#4ade80' : '#38bdf8'} />
            <stop offset="100%" stopColor={isGreen ? '#15803d' : '#0369a1'} />
          </radialGradient>
        </defs>
        <rect x="28" y="64" width="44" height="34" rx="15" fill={`url(#${gradId})`} stroke="#16324f" strokeWidth="2.5" />
        <rect x="38" y="72" width="24" height="12" rx="4" fill="#ffffff" opacity="0.85" />
        <circle cx="50" cy="42" r="28" fill={`url(#${gradId})`} stroke="#16324f" strokeWidth="2.5" />
        <circle cx="21" cy="42" r="6" fill={isGreen ? '#86efac' : '#7dd3fc'} stroke="#16324f" strokeWidth="2" />
        <circle cx="79" cy="42" r="6" fill={isGreen ? '#86efac' : '#7dd3fc'} stroke="#16324f" strokeWidth="2" />
        <rect x="29" y="28" width="42" height="27" rx="13.5" fill="#071120" stroke="#16324f" strokeWidth="2" />
        <path d="M36 33 Q50 29 64 33" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
        <circle cx="42" cy="42" r="3.2" fill={isGreen ? '#86efac' : '#7dd3fc'} />
        <circle cx="58" cy="42" r="3.2" fill={isGreen ? '#86efac' : '#7dd3fc'} />
        <path d="M46 47 Q50 51 54 47" fill="none" stroke={isGreen ? '#86efac' : '#7dd3fc'} strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </div>
  );
}

export function ChatPanel(props: ChatPanelProps) {
  const {
    socket, currentUser, otherUsers, stories, onCreateStory,
    selectedContact, setSelectedContact, groups, selectedGroup, setSelectedGroup,
    onCreateGroup, onDeleteGroup, messages, inputText, setInputText,
    onUpdateProfile, onSendMessage, onSendNudge, onSendWink, onInviteGame,
    activeGame, onCloseGame, gameInvite, onAcceptGame, onDeclineGame,
    incomingCall, activeCall, onStartCall, onAcceptCall, onDeclineCall,
    onEndCall, onTyping, typingUser, isNudging, activeWink, toastUser
  } = props;

  // Estados de interfaz visual (paneles, temas, filtros y vista compacta)
  const [showDrawing, setShowDrawing] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [showAvatarMenu, setShowAvatarMenu] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [openFolders, setOpenFolders] = useState({ groups: true, online: true });
  const [compactView, setCompactView] = useState(false);
  const [sceneTheme, setSceneTheme] = useState<'msn-theme-sky' | 'msn-theme-emerald' | 'msn-theme-sunset' | 'msn-theme-night'>('msn-theme-sky');
  const [textColor, setTextColor] = useState('#1e293b');

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Estados persistentes de contactos guardados y usuarios bloqueados en localStorage
  const [phoneBookNumbers, setPhoneBookNumbers] = useState<string[]>([]);
  const [savedContacts, setSavedContacts] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('kovio_saved_contacts') || '[]');
    } catch {
      return [];
    }
  });
  const [blockedUsers, setBlockedUsers] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('kovio_blocked_users') || '[]');
    } catch {
      return [];
    }
  });

  /**
   * Lee los números de teléfono de la agenda nativa si la aplicación
   * corre dentro del contenedor Android WebView.
   */
  useEffect(() => {
    const loadPhoneContacts = () => {
      try {
        if (window.KovioContacts && typeof window.KovioContacts.getPhoneNumbers === 'function') {
          const raw = window.KovioContacts.getPhoneNumbers();
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setPhoneBookNumbers(
              parsed.map((n: string) => n.replace(/\D/g, '').slice(-9)).filter((n) => n.length >= 6)
            );
          }
        }
      } catch {
        // Ignorar en navegadores web estándar
      }
    };
    loadPhoneContacts();
    const timer = setTimeout(loadPhoneContacts, 2500);
    return () => clearTimeout(timer);
  }, []);

  /**
   * Guarda un contacto en la lista local tras iniciar conversación
   * para mantenerlo visible en "Mis Contactos".
   */
  const saveContactToBook = (identifier: string) => {
    if (!identifier) return;
    setSavedContacts((prev) => {
      if (prev.includes(identifier)) return prev;
      const updated = [...prev, identifier];
      localStorage.setItem('kovio_saved_contacts', JSON.stringify(updated));
      return updated;
    });
  };

  /**
   * Bloquea o desbloquea a un usuario y persiste el cambio en localStorage.
   */
  const toggleBlockContact = (identifier: string) => {
    if (!identifier) return;
    setBlockedUsers((prev) => {
      const exists = prev.includes(identifier);
      const updated = exists ? prev.filter((item) => item !== identifier) : [...prev, identifier];
      localStorage.setItem('kovio_blocked_users', JSON.stringify(updated));
      return updated;
    });
  };

  const activeTargetId = selectedGroup ? selectedGroup.id : selectedContact?.id;
  const isSelectedContactBlocked = selectedContact ? blockedUsers.includes(selectedContact.email) : false;

  /**
   * Desplaza automáticamente la vista hacia el último mensaje de la conversación.
   */
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activeTargetId]);

  /**
   * Lee la imagen seleccionada como DataURL y actualiza el avatar del usuario.
   */
  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => onUpdateProfile({ avatar: reader.result as string });
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  /**
   * Muestra la foto de perfil subida o el avatar robot por defecto.
   */
  const renderAvatar = (user: { username: string; avatar: string }, sizeClass: string) =>
    user.avatar?.startsWith('data:image') || user.avatar?.startsWith('http') ? (
      <img src={user.avatar} alt={user.username} className={`${sizeClass} rounded-md object-cover`} />
    ) : (
      <KovioBotAvatar name={user.username} className={sizeClass} />
    );

  /**
   * Cambia cíclicamente entre los temas de color de la cabecera.
   */
  const cycleTheme = () => {
    const order: Array<'msn-theme-sky' | 'msn-theme-emerald' | 'msn-theme-sunset' | 'msn-theme-night'> = [
      'msn-theme-sky', 'msn-theme-emerald', 'msn-theme-sunset', 'msn-theme-night'
    ];
    setSceneTheme(order[(order.indexOf(sceneTheme) + 1) % order.length]);
  };

  /**
   * Filtra los contactos que pertenecen a la agenda guardada, tienen historial
   * o coinciden con teléfonos del móvil.
   */
  const agendaUsers = useMemo(() => {
    return otherUsers.filter((u) => {
      if (savedContacts.includes(u.email)) return true;
      if ((messages[u.id] || []).length > 0) return true;
      const userDigits = u.email.replace(/\D/g, '').slice(-9);
      if (userDigits.length >= 6 && phoneBookNumbers.includes(userDigits)) return true;
      return false;
    });
  }, [otherUsers, savedContacts, phoneBookNumbers, messages]);

  /**
   * Devuelve los contactos filtrados por el cuadro de búsqueda o los de la agenda.
   */
  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return agendaUsers;
    return otherUsers.filter(
      (u) => u.username.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    );
  }, [searchQuery, agendaUsers, otherUsers]);
  return (
    <div className={`w-full h-full min-h-0 flex-1 flex flex-col md:flex-row p-1 md:p-3 gap-2 md:gap-3 max-w-6xl mx-auto overflow-hidden ${isNudging ? 'animate-nudge' : ''}`}>
      {/* Reglas CSS locales para eliminar el recuadro gris nativo del reproductor <audio> en Chrome/Edge/Safari */}
      <style>{`
        .kovio-audio-player::-webkit-media-controls-enclosure {
          background-color: transparent !important;
          border-radius: 0 !important;
        }
        .kovio-audio-player::-webkit-media-controls-panel {
          background-color: transparent !important;
          padding: 0 !important;
        }
      `}</style>

      {/* Columna Izquierda: Perfil del usuario, historias, buscador y lista de contactos */}
      <div className={`${activeTargetId ? 'hidden md:flex' : 'flex flex-1 h-full min-h-0 md:flex-none'} w-full md:w-80 bg-white/95 backdrop-blur-md rounded-2xl md:rounded-xl shadow-xl border border-white/80 flex-col overflow-hidden`}>
        {/* Cabecera superior con datos del usuario conectado */}
        <div className={`${sceneTheme} p-3 text-white border-b border-sky-700/40 transition-colors duration-300 shrink-0`}>
          <div className="flex justify-between items-center mb-2">
            <span className="font-black text-base flex items-center gap-2 drop-shadow tracking-tight">
              <div className="w-7 h-7 flex items-center justify-center overflow-hidden rounded-lg bg-white/90 p-0.5 shadow-sm">
                <div className="scale-[0.22] origin-center">
                  <KovioLogo isConnected={currentUser.status !== 'offline'} />
                </div>
              </div>
              <span>Kovio<sup className="text-xs text-emerald-200 font-black ml-0.5">+</sup></span>
            </span>
            <button
              type="button"
              onClick={() => {
                localStorage.removeItem('kovio_session_data');
                window.location.reload();
              }}
              title="Cerrar sesión"
              className="hover:bg-white/20 p-1 rounded cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-3">
            {/* Avatar con menú desplegable para cambiar o eliminar foto */}
            <div className="relative">
              <div
                onClick={() => setShowAvatarMenu((prev) => !prev)}
                title="Opciones de foto de perfil"
                className={`relative group p-0.5 rounded-lg border-2 msn-avatar-frame cursor-pointer ${STATUS_COLORS[currentUser.status]}`}
              >
                {renderAvatar(currentUser, 'w-14 h-14')}
                <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center rounded-md transition">
                  <Pencil className="w-4 h-4 text-white" />
                </div>
                <input ref={avatarInputRef} type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
              </div>

              <button
                type="button"
                onClick={() => setShowAvatarMenu((prev) => !prev)}
                title="Editar foto de perfil"
                className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-white/95 hover:bg-sky-50 text-sky-700 shadow-md border border-sky-200 flex items-center justify-center cursor-pointer transition z-10"
              >
                <Pencil className="w-3 h-3" />
              </button>

              {showAvatarMenu && (
                <div className="absolute left-0 top-16 w-40 bg-white/95 backdrop-blur-md rounded-xl shadow-xl border border-sky-200 py-1 z-30 text-xs text-slate-700 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAvatarMenu(false);
                      avatarInputRef.current?.click();
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-sky-50 flex items-center gap-2 font-medium cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-sky-600" /> Cambiar foto
                  </button>
                  {(currentUser.avatar?.startsWith('data:image') || currentUser.avatar?.startsWith('http')) && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowAvatarMenu(false);
                        onUpdateProfile({ avatar: currentUser.username });
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-red-50 text-red-600 flex items-center gap-2 font-medium cursor-pointer border-t border-slate-100"
                    >
                      <X className="w-3.5 h-3.5" /> Quitar foto
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Nick, estado de conexión, subnick y canción en reproducción */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1">
                <span className="font-bold truncate drop-shadow">{currentUser.username}</span>
                <select
                  value={currentUser.status}
                  onChange={(e) => onUpdateProfile({ status: e.target.value as UserSession['status'] })}
                  className="text-xs bg-black/30 text-white rounded px-1 border border-white/30"
                >
                  <option value="online">Disponible</option>
                  <option value="busy">Ocupado</option>
                  <option value="away">Ausente</option>
                  <option value="offline">Sin conexión</option>
                </select>
              </div>
              <input
                type="text"
                value={currentUser.subnick}
                onChange={(e) => onUpdateProfile({ subnick: e.target.value })}
                placeholder="Mensaje personal..."
                className="w-full mt-1 text-xs bg-white/20 text-white placeholder-white/75 px-2 py-0.5 rounded focus:bg-white focus:text-gray-800"
              />
              <div className="flex items-center gap-1 mt-1 text-[11px] text-white/90">
                <Music className="w-3 h-3 shrink-0" />
                <input
                  type="text"
                  value={currentUser.nowPlaying}
                  onChange={(e) => onUpdateProfile({ nowPlaying: e.target.value })}
                  placeholder="Lo que estoy escuchando..."
                  className="w-full bg-transparent border-b border-white/30 focus:outline-none text-white placeholder-white/75"
                />
              </div>
            </div>
          </div>

          {/* Barra de acciones rápidas (correo, nuevo grupo, tema y vista compacta) */}
          <div className="mt-2.5 pt-1.5 border-t border-white/25 flex items-center gap-2">
            <button type="button" onClick={() => alert(`Bandeja de correo de ${currentUser.email}: 0 mensajes sin leer.`)} title="Correo Kovio+" className="p-1 hover:bg-white/20 rounded cursor-pointer"><Mail className="w-4 h-4" /></button>
            <button type="button" onClick={() => setShowGroupModal(true)} title="Crear Chat Grupal" className="p-1 hover:bg-white/20 rounded cursor-pointer"><UserPlus className="w-4 h-4" /></button>
            <button type="button" onClick={cycleTheme} title="Cambiar tema Kovio+" className="p-1 hover:bg-white/20 rounded cursor-pointer"><Palette className="w-4 h-4" /></button>
            <button type="button" onClick={() => setCompactView((v) => !v)} title="Vista compacta / con avatares" className="p-1 hover:bg-white/20 rounded cursor-pointer ml-auto"><List className="w-4 h-4" /></button>
          </div>
        </div>

        {/* Barra de Historias (Estados 24h) */}
        <MsnStoriesBar
          currentUser={currentUser}
          stories={stories}
          onCreateStory={onCreateStory}
        />

        {/* Buscador de contactos */}
        <div className="p-2 bg-sky-50 border-b border-sky-200 flex items-center gap-1.5 shrink-0">
          <Search className="w-3.5 h-3.5 text-sky-600 ml-1" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar contacto por nombre, correo o teléfono..."
            className="w-full text-xs bg-white px-2 py-1 rounded border border-sky-200 focus:outline-none focus:border-sky-400"
          />
          {searchQuery && (
            <button type="button" onClick={() => setSearchQuery('')} className="text-gray-400 hover:text-gray-600 px-1 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Carpetas desplegables de Salas Grupales y Contactos */}
        <div className="p-2.5 flex-1 min-h-0 overflow-y-auto space-y-2">
          {groups.length > 0 && (
            <div>
              <button type="button" onClick={() => setOpenFolders((f) => ({ ...f, groups: !f.groups }))} className="flex items-center gap-1 text-xs font-bold text-sky-900 mb-1 cursor-pointer">
                {openFolders.groups ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                <span>Salas Grupales ({groups.length})</span>
              </button>
              {openFolders.groups && groups.map((g) => (
                <div
                  key={g.id}
                  onClick={() => { setSelectedContact(null); setSelectedGroup(g); }}
                  className={`group w-full flex items-center gap-2 p-2 rounded-lg text-left mb-1 cursor-pointer transition ${selectedGroup?.id === g.id ? 'bg-sky-100 border border-sky-300' : 'hover:bg-sky-50'}`}
                >
                  <div className="p-1.5 rounded-lg bg-gradient-to-br from-sky-500 to-emerald-500 text-white shadow-xs">
                    <MessageSquare className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-sky-950 truncate">{g.name}</div>
                    <div className="text-[11px] text-gray-500 truncate">{g.members.join(', ')}</div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (window.confirm(`¿Eliminar o salir de la sala "${g.name}"?`)) {
                        onDeleteGroup(g.id);
                      }
                    }}
                    title="Eliminar sala grupal"
                    className="opacity-0 group-hover:opacity-100 p-1 rounded-full hover:bg-red-100 text-slate-400 hover:text-red-600 transition cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div>
            <button type="button" onClick={() => setOpenFolders((f) => ({ ...f, online: !f.online }))} className="flex items-center gap-1 text-xs font-bold text-sky-900 mb-1 cursor-pointer">
              {openFolders.online ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              <span>
                {searchQuery.trim()
                  ? `Resultados de búsqueda (${filteredUsers.length})`
                  : `Mis Contactos (${filteredUsers.length})`}
              </span>
            </button>
            {openFolders.online && (
              filteredUsers.length === 0 ? (
                <div className="text-xs text-gray-500 italic p-3 text-center space-y-1">
                  {searchQuery.trim() ? (
                    <p>No se encontró ningún usuario con "{searchQuery}".</p>
                  ) : (
                    <>
                      <p className="font-semibold text-sky-900 not-italic">Tu lista de contactos está vacía</p>
                      <p>Aquí solo aparecen tus contactos agendados en el móvil. Usa el buscador superior para encontrar amigos por nombre, correo o teléfono.</p>
                    </>
                  )}
                </div>
              ) : (
                filteredUsers.map((c) => {
                  const isBlocked = blockedUsers.includes(c.email);
                  return (
                    <button
                      key={c.id}
                      onClick={() => {
                        saveContactToBook(c.email);
                        setSearchQuery('');
                        setSelectedGroup(null);
                        setSelectedContact(c);
                      }}
                      className={`w-full flex items-center gap-2 p-1.5 rounded-lg text-left mb-1 cursor-pointer ${selectedContact?.id === c.id ? 'bg-sky-100 border border-sky-300' : 'hover:bg-sky-50'}`}
                    >
                      {!compactView && <div className={`p-0.5 rounded border-2 ${STATUS_COLORS[c.status]}`}>{renderAvatar(c, 'w-8 h-8')}</div>}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <MsnStatusGem status={c.status} />
                          <span className="text-xs font-semibold text-gray-800 truncate">{c.username}</span>
                          {isBlocked && (
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-red-100 text-red-700">Bloqueado</span>
                          )}
                        </div>
                        {!compactView && (
                          <div className="text-[11px] text-gray-500 truncate">
                            {isBlocked ? 'Contacto bloqueado' : (c.nowPlaying ? `🎵 ${c.nowPlaying}` : (c.subnick || STATUS_LABELS[c.status]))}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })
              )
            )}
          </div>
        </div>
      </div>
      {/* Columna Derecha: Área de conversación, llamadas, juegos, multimedia y envío */}
      <div className={`${activeTargetId ? 'flex' : 'hidden md:flex'} flex-1 h-full min-h-0 bg-white/95 backdrop-blur-md rounded-2xl md:rounded-xl shadow-xl border border-white/80 flex-col overflow-hidden relative`}>
        {/* Superposición animada cuando se recibe o envía un guiño */}
        {activeWink && (
          <MsnWinkOverlay
            emoji={activeWink.emoji}
            name={activeWink.name}
            sender={activeWink.sender}
          />
        )}

        {activeTargetId ? (
          <>
            {/* Cabecera del chat activo (contacto individual o sala grupal) */}
            <div className="p-2 md:p-2.5 bg-gradient-to-b from-sky-100 to-sky-50 border-b border-sky-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => { setSelectedContact(null); setSelectedGroup(null); }}
                  className="md:hidden p-1.5 rounded-lg bg-white border border-sky-200 text-sky-900 shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                {selectedGroup ? (
                  <>
                    <div className="p-2 rounded-lg bg-gradient-to-br from-sky-500 to-emerald-500 text-white shadow shrink-0">
                      <MessageSquare className="w-5 h-5 md:w-6 md:h-6" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-bold text-gray-800 text-sm truncate">{selectedGroup.name}</h2>
                      <p className="text-xs text-sky-700 truncate">Participantes: {selectedGroup.members.join(', ')}</p>
                    </div>
                  </>
                ) : selectedContact && (
                  <>
                    <div className={`p-0.5 rounded-lg border-2 msn-avatar-frame shrink-0 ${STATUS_COLORS[selectedContact.status]}`}>
                      {renderAvatar(selectedContact, 'w-9 h-9 md:w-11 md:h-11')}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <MsnStatusGem status={selectedContact.status} />
                        <h2 className="font-bold text-gray-800 text-sm truncate">{selectedContact.username}</h2>
                      </div>
                      <p className="text-xs text-gray-500 truncate">
                        {selectedContact.nowPlaying ? `🎵 ${selectedContact.nowPlaying}` : selectedContact.subnick}
                      </p>
                    </div>
                  </>
                )}
              </div>

              {/* Botón para salir o eliminar sala grupal */}
              {selectedGroup && (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`¿Eliminar o salir de la sala "${selectedGroup.name}"?`)) {
                      onDeleteGroup(selectedGroup.id);
                    }
                  }}
                  title="Eliminar sala grupal"
                  className="px-2.5 py-1 rounded-full bg-white hover:bg-red-50 text-red-600 border border-red-200 text-xs font-bold flex items-center gap-1 shadow-2xs shrink-0 cursor-pointer transition"
                >
                  <X className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Eliminar sala</span>
                </button>
              )}

              {/* Botones de llamada, videollamada y bloqueo de contacto */}
              {selectedContact && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {!isSelectedContactBlocked && (
                    <>
                      <button type="button" onClick={() => onStartCall(false)} title="Llamar" className="msn-btn-glossy px-2.5 py-1.5 rounded text-xs font-bold text-sky-950 flex items-center gap-1 cursor-pointer">
                        <Phone className="w-3.5 h-3.5 text-emerald-600" /> <span className="hidden sm:inline">Llamar</span>
                      </button>
                      <button type="button" onClick={() => onStartCall(true)} title="Videollamada" className="msn-btn-glossy px-2.5 py-1.5 rounded text-xs font-bold text-sky-950 flex items-center gap-1 cursor-pointer">
                        <Video className="w-3.5 h-3.5 text-sky-600" /> <span className="hidden sm:inline">Vídeo</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const actionLabel = isSelectedContactBlocked ? 'desbloquear' : 'bloquear';
                      if (window.confirm(`¿Seguro que deseas ${actionLabel} a ${selectedContact.username}?`)) {
                        toggleBlockContact(selectedContact.email);
                      }
                    }}
                    title={isSelectedContactBlocked ? 'Desbloquear contacto' : 'Bloquear contacto'}
                    className={`px-2.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1 cursor-pointer border transition ${
                      isSelectedContactBlocked
                        ? 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700'
                        : 'bg-white/90 text-red-600 border-red-200 hover:bg-red-50'
                    }`}
                  >
                    {isSelectedContactBlocked ? (
                      <>
                        <UserCheck className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Desbloquear</span>
                      </>
                    ) : (
                      <>
                        <Ban className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Bloquear</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* Banner de llamada o videollamada entrante */}
            {selectedContact && !isSelectedContactBlocked && incomingCall && incomingCall.fromId === selectedContact.id && (
              <div className="bg-emerald-50 border-b border-emerald-300 px-3 py-2 flex items-center justify-between text-xs shrink-0">
                <span className="font-bold text-emerald-900 animate-pulse">
                  📞 {incomingCall.senderName} te está llamando ({incomingCall.withVideo ? 'Videollamada' : 'Voz'})...
                </span>
                <div className="flex gap-1.5">
                  <button type="button" onClick={onAcceptCall} className="px-2.5 py-1 bg-emerald-600 text-white rounded font-semibold cursor-pointer">Contestar</button>
                  <button type="button" onClick={onDeclineCall} className="px-2.5 py-1 bg-red-600 text-white rounded font-semibold cursor-pointer">Rechazar</button>
                </div>
              </div>
            )}

            {/* Panel activo de llamada WebRTC */}
            {selectedContact && activeCall && activeCall.opponentId === selectedContact.id && (
              <MsnCallPanel
                socket={socket}
                opponentId={selectedContact.id}
                opponentName={selectedContact.username}
                isCaller={activeCall.isCaller}
                withVideo={activeCall.withVideo}
                incomingOffer={activeCall.offer}
                onEndCall={onEndCall}
              />
            )}

            {/* Banner de invitación a minijuego */}
            {selectedContact && !isSelectedContactBlocked && gameInvite && gameInvite.fromId === selectedContact.id && (
              <div className="bg-teal-50 border-b border-teal-300 px-3 py-2 flex items-center justify-between text-xs shrink-0">
                <span className="font-semibold text-teal-900">
                  🎮 {gameInvite.senderName} te invita a jugar a {gameInvite.gameType === 'checkers' ? 'Damas' : '3 en Raya'}
                </span>
                <div className="flex gap-1.5">
                  <button type="button" onClick={onAcceptGame} className="px-2.5 py-1 bg-teal-600 text-white rounded font-semibold cursor-pointer">Aceptar</button>
                  <button type="button" onClick={onDeclineGame} className="px-2.5 py-1 bg-white border border-gray-300 rounded text-gray-700 cursor-pointer">Rechazar</button>
                </div>
              </div>
            )}

            {/* Panel activo de minijuegos (3 en Raya / Damas) */}
            {selectedContact && activeGame && activeGame.opponentId === selectedContact.id && (
              <MsnGamesPanel
                socket={socket}
                opponentId={selectedContact.id}
                opponentName={selectedContact.username}
                gameType={activeGame.gameType}
                initialTurn={activeGame.myTurn}
                onClose={onCloseGame}
              />
            )}

            {/* Historial de mensajes + columna lateral de avatares grandes */}
            <div className="flex-1 min-h-0 flex overflow-hidden bg-white">
              <div className="flex-1 min-h-0 p-3 md:p-4 overflow-y-auto space-y-3">
                {selectedContact && (
                  <div className="mx-auto max-w-md my-1 px-3.5 py-2 rounded-2xl bg-gradient-to-r from-[#fef9c3]/90 via-[#e0f2fe]/90 to-[#dcfce7]/90 border border-sky-200/80 shadow-xs text-center backdrop-blur-xs">
                    <p className="text-[11px] leading-snug text-slate-700 font-medium">
                      🔒 Los mensajes con <span className="font-bold text-sky-900">{selectedContact.username}</span> están cifrados de extremo a extremo. Nadie fuera de este chat, ni siquiera Kovio+, puede leerlos.
                    </p>
                  </div>
                )}

                {(messages[activeTargetId] || []).map((msg, i) => (
                  <div key={msg.clientMsgId || `${msg.timestamp}-${i}`} className="text-sm">
                    {msg.isSystem ? (
                      <div className="py-1 px-3 bg-amber-50 border border-amber-200 rounded text-amber-800 text-xs font-semibold text-center">
                        {msg.text}
                      </div>
                    ) : (
                      <div>
                        {/* Cabecera del mensaje con hora y estado de entrega (1 check / 2 checks) estilo WhatsApp */}
                        <div className="inline-flex items-center gap-1.5 flex-wrap">
                          <span className={`font-bold text-xs ${msg.fromId === 'me' ? 'text-sky-700' : 'text-emerald-700'}`}>
                            {msg.senderName} dice:
                          </span>
                          <span className="text-[10px] text-gray-400">{msg.timestamp}</span>

                          {msg.fromId === 'me' && !selectedGroup && msg.mediaType !== 'audio' && (
                            <span
                              className="inline-flex items-center"
                              title={msg.isDelivered ? 'Entregado (en línea)' : 'Enviado (contacto desconectado)'}
                            >
                              {msg.isDelivered ? (
                                <CheckCheck className="w-3.5 h-3.5 text-[#0284c7]" />
                              ) : (
                                <Check className="w-3.5 h-3.5 text-slate-400" />
                              )}
                            </span>
                          )}
                        </div>

                        {/* Texto con emojis estilo WhatsApp/MSN */}
                        {msg.text && <WhatsappEmojiText text={msg.text} color={msg.color} />}

                        {/* Imagen o dibujo a mano alzada */}
                        {msg.mediaUrl && (msg.mediaType === 'image' || msg.mediaType === 'drawing') && (
                          <img
                            src={msg.mediaUrl}
                            alt="Adjunto"
                            className="mt-1 ml-2 max-w-xs max-h-48 rounded-lg border border-sky-200 shadow-sm bg-white"
                          />
                        )}

                        {/* Nota de voz sin descarga, con velocidad 1x/1.5x/2x y checks en tiempo real */}
                        {msg.mediaUrl && msg.mediaType === 'audio' && (
                          <KovioAudioBubble
                            msg={msg}
                            socket={socket}
                            selectedContact={selectedContact}
                          />
                        )}

                        {/* Reproductor de vídeo */}
                        {msg.mediaUrl && msg.mediaType === 'video' && (
                          <video
                            controls
                            playsInline
                            src={msg.mediaUrl}
                            className="mt-1.5 ml-2 max-w-xs sm:max-w-sm max-h-64 rounded-xl border border-sky-200 shadow-md bg-black"
                          />
                        )}

                        {/* Archivo adjunto descargable */}
                        {msg.mediaUrl && msg.mediaType === 'file' && (
                          <a
                            href={msg.mediaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={msg.fileName || 'archivo'}
                            className="mt-1.5 ml-2 inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-xs font-bold text-sky-900 shadow-2xs transition"
                          >
                            📎 <span>{msg.fileName || 'Descargar archivo adjunto'}</span>
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                ))}

                {selectedContact && !isSelectedContactBlocked && typingUser && (
                  <p className="text-xs text-gray-400 italic">{typingUser} está escribiendo...</p>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Panel lateral derecho con avatares grandes estilo Windows Live Messenger */}
              {selectedContact && (
                <div className="hidden lg:flex w-32 bg-gradient-to-b from-sky-50/80 to-white border-l border-sky-100 p-3 flex-col justify-between items-center">
                  <div className="flex flex-col items-center gap-1">
                    <div className={`p-1 rounded-xl border-2 msn-avatar-frame ${STATUS_COLORS[selectedContact.status]}`}>
                      {renderAvatar(selectedContact, 'w-20 h-20')}
                    </div>
                    <span className="text-[11px] font-semibold text-gray-600 truncate max-w-[100px]">{selectedContact.username}</span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <div className={`p-1 rounded-xl border-2 msn-avatar-frame ${STATUS_COLORS[currentUser.status]}`}>
                      {renderAvatar(currentUser, 'w-20 h-20')}
                    </div>
                    <span className="text-[11px] font-semibold text-sky-800 truncate max-w-[100px]">{currentUser.username}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Zona inferior: Aviso de bloqueo o Barra de herramientas + Formulario de envío */}
            {isSelectedContactBlocked && selectedContact ? (
              <div className="p-3 bg-amber-50 border-t border-amber-200 text-center shrink-0">
                <button
                  type="button"
                  onClick={() => toggleBlockContact(selectedContact.email)}
                  className="text-xs font-bold text-amber-900 hover:underline cursor-pointer"
                >
                  🚫 Bloqueaste a {selectedContact.username}. Toca aquí para desbloquear y volver a enviar mensajes.
                </button>
              </div>
            ) : (
              <>
                {showDrawing && (
                  <HandwritingPad
                    onClose={() => setShowDrawing(false)}
                    onSendDrawing={(dataUrl) => onSendMessage({ mediaUrl: dataUrl, mediaType: 'drawing' })}
                  />
                )}

                <div className="shrink-0 overflow-x-auto border-t border-sky-100 bg-sky-50/60">
                  <MsnToolbar
                    onSendNudge={onSendNudge}
                    onSelectEmoticon={(emoji) => {
                      onSendMessage({ text: emoji, color: textColor });
                      if (selectedContact) onTyping(false);
                    }}
                    onSendWink={onSendWink}
                    onInviteGame={onInviteGame}
                    onToggleDrawing={() => setShowDrawing((s) => !s)}
                    onSendAudio={(dataUrl) => onSendMessage({ mediaUrl: dataUrl, mediaType: 'audio' })}
                    onSendMedia={(payload) => onSendMessage(payload)}
                    textColor={textColor}
                    onChangeColor={setTextColor}
                  />
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (inputText.trim()) {
                      onSendMessage({ text: inputText, color: textColor });
                      setInputText('');
                    }
                  }}
                  className="p-2 md:p-3 bg-white border-t border-sky-200 flex items-center gap-1.5 md:gap-2 shrink-0"
                >
                  <input
                    type="text"
                    value={inputText}
                    onChange={(e) => {
                      const val = e.target.value;
                      const trimmed = val.trim();
                      const isSingleEmoji = /^(\p{Emoji_Presentation}|\p{Extended_Pictographic})(\uFE0F|\u200D(\p{Emoji_Presentation}|\p{Extended_Pictographic}))*$/u.test(trimmed);

                      // Envío instantáneo si se escribe un único emoji con la caja vacía
                      if (inputText === '' && isSingleEmoji) {
                        onSendMessage({ text: trimmed, color: textColor });
                        setInputText('');
                        if (selectedContact) onTyping(false);
                        return;
                      }

                      setInputText(val);
                      if (selectedContact) onTyping(val.length > 0);
                    }}
                    style={{ color: textColor }}
                    placeholder="Escribe un mensaje..."
                    className="flex-1 min-w-0 px-3 py-2 text-sm border border-sky-300 rounded-full md:rounded-lg focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 msn-btn-glossy text-sky-950 font-bold text-sm rounded-full md:rounded-lg flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Send className="w-4 h-4" /> <span>Enviar</span>
                  </button>
                </form>
              </>
            )}
          </>
        ) : (
          /* Pantalla de bienvenida cuando no hay ningún chat seleccionado */
          <div className="flex-1 flex flex-col items-center justify-center text-gray-400 p-6">
            <KovioLogo isConnected={currentUser.status !== 'offline'} />
            <h2 className="text-2xl font-black tracking-tight bg-gradient-to-r from-[#0284c7] via-[#0ea5e9] to-[#22c55e] bg-clip-text text-transparent mt-3">
              Kovio<sup className="text-sm text-[#22c55e] font-black ml-0.5">+</sup>
            </h2>
            <p className="font-semibold text-sky-900 mt-1">Selecciona un contacto o busca uno nuevo</p>
            <p className="text-xs text-gray-500 mt-1 text-center max-w-xs">
              Usa el buscador superior para encontrar amigos por nombre, correo o teléfono, o crea una sala grupal.
            </p>
          </div>
        )}
      </div>

      {/* Modal para crear una nueva sala grupal */}
      {showGroupModal && (
        <CreateGroupModal
          contacts={agendaUsers}
          onCreate={onCreateGroup}
          onClose={() => setShowGroupModal(false)}
        />
      )}

      {/* Notificación emergente (Toast) estilo MSN cuando un contacto inicia sesión */}
      {toastUser && agendaUsers.some((u) => u.email === toastUser.email) && !blockedUsers.includes(toastUser.email) && (
        <div className="fixed bottom-4 right-4 bg-white/95 border-2 border-sky-400 shadow-2xl rounded-lg p-3 flex items-center gap-3 z-40">
          {renderAvatar(toastUser, 'w-10 h-10')}
          <div>
            <p className="text-xs font-bold text-sky-900">{toastUser.username}</p>
            <p className="text-[11px] text-gray-600">acaba de iniciar sesión</p>
          </div>
        </div>
      )}
    </div>
  );
}
