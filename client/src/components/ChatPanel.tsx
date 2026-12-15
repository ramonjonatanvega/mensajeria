import React, { useRef, useEffect, useState } from 'react';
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
import { Send, LogOut, ArrowLeft, Music, Camera, Search, UserPlus, ChevronDown, ChevronRight, MessageSquare, Phone, Video, Palette, List, Mail, Pencil, X } from 'lucide-react';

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
  fromId: string;
  senderName: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'drawing' | 'audio' | 'video' | 'file';
  fileName?: string;
  color?: string;
  timestamp: string;
  isSystem?: boolean;
}

export const STATUS_COLORS = {
  online: 'border-[#55c828] shadow-[0_0_8px_#55c828]',
  busy: 'border-[#e82e2e] shadow-[0_0_8px_#e82e2e]',
  away: 'border-[#f59e0b] shadow-[0_0_8px_#f59e0b]',
  offline: 'border-gray-400 grayscale'
};

export const STATUS_LABELS = { online: 'Disponible', busy: 'Ocupado', away: 'Ausente', offline: 'Sin conexión' };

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

function KovioBotAvatar({ name, className }: { name: string; className: string }) {
  const isGreen = name.length % 2 === 0;
  return (
    <div className={`${className} rounded-lg bg-gradient-to-b from-[#e0f4ff] to-[#bae6fd] flex items-center justify-center overflow-hidden border border-white shadow-inner`}>
      <svg viewBox="0 0 100 100" className="w-full h-full">
        <defs>
          <radialGradient id={isGreen ? 'botG' : 'botB'} cx="35%" cy="25%" r="75%">
            <stop offset="0%" stopColor={isGreen ? '#dcfce7' : '#e0f2fe'} />
            <stop offset="45%" stopColor={isGreen ? '#4ade80' : '#38bdf8'} />
            <stop offset="100%" stopColor={isGreen ? '#15803d' : '#0369a1'} />
          </radialGradient>
        </defs>
        <rect x="28" y="64" width="44" height="34" rx="15" fill={`url(#${isGreen ? 'botG' : 'botB'})`} stroke="#16324f" strokeWidth="2.5" />
        <rect x="38" y="72" width="24" height="12" rx="4" fill="#ffffff" opacity="0.85" />
        <circle cx="50" cy="42" r="28" fill={`url(#${isGreen ? 'botG' : 'botB'})`} stroke="#16324f" strokeWidth="2.5" />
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
  const { socket, currentUser, otherUsers, stories, onCreateStory, selectedContact, setSelectedContact, groups, selectedGroup, setSelectedGroup, onCreateGroup, onDeleteGroup, messages, inputText, setInputText, onUpdateProfile, onSendMessage, onSendNudge, onSendWink, onInviteGame, activeGame, onCloseGame, gameInvite, onAcceptGame, onDeclineGame, incomingCall, activeCall, onStartCall, onAcceptCall, onDeclineCall, onEndCall, onTyping, typingUser, isNudging, activeWink, toastUser } = props;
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

  const activeTargetId = selectedGroup ? selectedGroup.id : selectedContact?.id;

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, activeTargetId]);

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => onUpdateProfile({ avatar: reader.result as string });
    reader.readAsDataURL(file);
  };

  const renderAvatar = (user: { username: string; avatar: string }, sizeClass: string) =>
    user.avatar?.startsWith('data:image') ? (
      <img src={user.avatar} alt={user.username} className={`${sizeClass} rounded-md object-cover`} />
    ) : (
      <KovioBotAvatar name={user.username} className={sizeClass} />
    );

  const cycleTheme = () => {
    const order: Array<'msn-theme-sky' | 'msn-theme-emerald' | 'msn-theme-sunset' | 'msn-theme-night'> = ['msn-theme-sky', 'msn-theme-emerald', 'msn-theme-sunset', 'msn-theme-night'];
    setSceneTheme(order[(order.indexOf(sceneTheme) + 1) % order.length]);
  };
  const filteredUsers = otherUsers.filter((u) => u.username.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <div className={`w-full h-full min-h-0 flex-1 flex flex-col md:flex-row p-1 md:p-3 gap-2 md:gap-3 max-w-6xl mx-auto overflow-hidden ${isNudging ? 'animate-nudge' : ''}`}>
      <div className={`${activeTargetId ? 'hidden md:flex' : 'flex flex-1 h-full min-h-0 md:flex-none'} w-full md:w-80 bg-white/95 backdrop-blur-md rounded-2xl md:rounded-xl shadow-xl border border-white/80 flex-col overflow-hidden`}>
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
            <button type="button" onClick={() => { localStorage.removeItem('kovio_session_data'); window.location.reload(); }} title="Cerrar sesión" className="hover:bg-white/20 p-1 rounded cursor-pointer"><LogOut className="w-4 h-4" /></button>
          </div>
          <div className="flex items-center gap-3">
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
                  {currentUser.avatar?.startsWith('data:image') && (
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
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1">
                <span className="font-bold truncate drop-shadow">{currentUser.username}</span>
                <select value={currentUser.status} onChange={(e) => onUpdateProfile({ status: e.target.value as UserSession['status'] })} className="text-xs bg-black/30 text-white rounded px-1 border border-white/30">
                  <option value="online">Disponible</option>
                  <option value="busy">Ocupado</option>
                  <option value="away">Ausente</option>
                  <option value="offline">Sin conexión</option>
                </select>
              </div>
              <input type="text" value={currentUser.subnick} onChange={(e) => onUpdateProfile({ subnick: e.target.value })} placeholder="Mensaje personal..." className="w-full mt-1 text-xs bg-white/20 text-white placeholder-white/75 px-2 py-0.5 rounded focus:bg-white focus:text-gray-800" />
              <div className="flex items-center gap-1 mt-1 text-[11px] text-white/90">
                <Music className="w-3 h-3 shrink-0" />
                <input type="text" value={currentUser.nowPlaying} onChange={(e) => onUpdateProfile({ nowPlaying: e.target.value })} placeholder="Lo que estoy escuchando..." className="w-full bg-transparent border-b border-white/30 focus:outline-none text-white placeholder-white/75" />
              </div>
            </div>
          </div>
          <div className="mt-2.5 pt-1.5 border-t border-white/25 flex items-center gap-2">
            <button type="button" onClick={() => alert(`Bandeja de correo de ${currentUser.email}: 0 mensajes sin leer.`)} title="Correo Kovio+" className="p-1 hover:bg-white/20 rounded cursor-pointer"><Mail className="w-4 h-4" /></button>
            <button type="button" onClick={() => setShowGroupModal(true)} title="Crear Chat Grupal" className="p-1 hover:bg-white/20 rounded cursor-pointer"><UserPlus className="w-4 h-4" /></button>
            <button type="button" onClick={cycleTheme} title="Cambiar tema Kovio+" className="p-1 hover:bg-white/20 rounded cursor-pointer"><Palette className="w-4 h-4" /></button>
            <button type="button" onClick={() => setCompactView((v) => !v)} title="Vista compacta / con avatares" className="p-1 hover:bg-white/20 rounded cursor-pointer ml-auto"><List className="w-4 h-4" /></button>
          </div>
        </div>

        <MsnStoriesBar
          currentUser={currentUser}
          stories={stories}
          onCreateStory={onCreateStory}
        />

        <div className="p-2 bg-sky-50 border-b border-sky-200 flex items-center gap-1.5 shrink-0">
          <Search className="w-3.5 h-3.5 text-sky-600 ml-1" />
          <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Buscar un contacto..." className="w-full text-xs bg-white px-2 py-1 rounded border border-sky-200 focus:outline-none focus:border-sky-400" />
        </div>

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
              <span>Conectados ({filteredUsers.length})</span>
            </button>
            {openFolders.online && (
              filteredUsers.length === 0 ? (
                <p className="text-xs text-gray-500 italic p-2">No hay contactos conectados.</p>
              ) : (
                filteredUsers.map((c) => (
                  <button key={c.id} onClick={() => { setSelectedGroup(null); setSelectedContact(c); }} className={`w-full flex items-center gap-2 p-1.5 rounded-lg text-left mb-1 cursor-pointer ${selectedContact?.id === c.id ? 'bg-sky-100 border border-sky-300' : 'hover:bg-sky-50'}`}>
                    {!compactView && <div className={`p-0.5 rounded border-2 ${STATUS_COLORS[c.status]}`}>{renderAvatar(c, 'w-8 h-8')}</div>}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <MsnStatusGem status={c.status} />
                        <span className="text-xs font-semibold text-gray-800 truncate">{c.username}</span>
                      </div>
                      {!compactView && <div className="text-[11px] text-gray-500 truncate">{c.nowPlaying ? `🎵 ${c.nowPlaying}` : (c.subnick || STATUS_LABELS[c.status])}</div>}
                    </div>
                  </button>
                ))
              )
            )}
          </div>
        </div>
      </div>
      <div className={`${activeTargetId ? 'flex' : 'hidden md:flex'} flex-1 h-full min-h-0 bg-white/95 backdrop-blur-md rounded-2xl md:rounded-xl shadow-xl border border-white/80 flex-col overflow-hidden relative`}>
        {activeWink && (
          <MsnWinkOverlay
            emoji={activeWink.emoji}
            name={activeWink.name}
            sender={activeWink.sender}
          />
        )}

        {activeTargetId ? (
          <>
            <div className="p-2 md:p-2.5 bg-gradient-to-b from-sky-100 to-sky-50 border-b border-sky-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button type="button" onClick={() => { setSelectedContact(null); setSelectedGroup(null); }} className="md:hidden p-1.5 rounded-lg bg-white border border-sky-200 text-sky-900 shrink-0 cursor-pointer">
                  <ArrowLeft className="w-4 h-4" />
                </button>
                {selectedGroup ? (
                  <>
                    <div className="p-2 rounded-lg bg-gradient-to-br from-sky-500 to-emerald-500 text-white shadow shrink-0"><MessageSquare className="w-5 h-5 md:w-6 md:h-6" /></div>
                    <div className="min-w-0">
                      <h2 className="font-bold text-gray-800 text-sm truncate">{selectedGroup.name}</h2>
                      <p className="text-xs text-sky-700 truncate">Participantes: {selectedGroup.members.join(', ')}</p>
                    </div>
                  </>
                ) : selectedContact && (
                  <>
                    <div className={`p-0.5 rounded-lg border-2 msn-avatar-frame shrink-0 ${STATUS_COLORS[selectedContact.status]}`}>{renderAvatar(selectedContact, 'w-9 h-9 md:w-11 md:h-11')}</div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <MsnStatusGem status={selectedContact.status} />
                        <h2 className="font-bold text-gray-800 text-sm truncate">{selectedContact.username}</h2>
                      </div>
                      <p className="text-xs text-gray-500 truncate">{selectedContact.nowPlaying ? `🎵 ${selectedContact.nowPlaying}` : selectedContact.subnick}</p>
                    </div>
                  </>
                )}
              </div>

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

              {selectedContact && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button type="button" onClick={() => onStartCall(false)} title="Llamar" className="msn-btn-glossy px-2.5 py-1.5 rounded text-xs font-bold text-sky-950 flex items-center gap-1 cursor-pointer">
                    <Phone className="w-3.5 h-3.5 text-emerald-600" /> <span className="hidden sm:inline">Llamar</span>
                  </button>
                  <button type="button" onClick={() => onStartCall(true)} title="Videollamada" className="msn-btn-glossy px-2.5 py-1.5 rounded text-xs font-bold text-sky-950 flex items-center gap-1 cursor-pointer">
                    <Video className="w-3.5 h-3.5 text-sky-600" /> <span className="hidden sm:inline">Vídeo</span>
                  </button>
                </div>
              )}
            </div>

            {selectedContact && incomingCall && incomingCall.fromId === selectedContact.id && (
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

            {selectedContact && gameInvite && gameInvite.fromId === selectedContact.id && (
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
                  <div key={i} className="text-sm">
                    {msg.isSystem ? (
                      <div className="py-1 px-3 bg-amber-50 border border-amber-200 rounded text-amber-800 text-xs font-semibold text-center">{msg.text}</div>
                    ) : (
                      <div>
                        <span className={`font-bold text-xs ${msg.fromId === 'me' ? 'text-sky-700' : 'text-emerald-700'}`}>{msg.senderName} dice: </span>
                        <span className="text-[10px] text-gray-400">{msg.timestamp}</span>
                        {msg.text && <WhatsappEmojiText text={msg.text} color={msg.color} />}
                        {msg.mediaUrl && (msg.mediaType === 'image' || msg.mediaType === 'drawing') && (
                          <img src={msg.mediaUrl} alt="Adjunto" className="mt-1 ml-2 max-w-xs max-h-48 rounded-lg border border-sky-200 shadow-sm bg-white" />
                        )}
                        {msg.mediaUrl && msg.mediaType === 'audio' && (
                          <audio controls src={msg.mediaUrl} className="mt-1 ml-2 h-8 max-w-xs" />
                        )}
                        {msg.mediaUrl && msg.mediaType === 'video' && (
                          <video controls playsInline src={msg.mediaUrl} className="mt-1.5 ml-2 max-w-xs sm:max-w-sm max-h-64 rounded-xl border border-sky-200 shadow-md bg-black" />
                        )}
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
                {selectedContact && typingUser && <p className="text-xs text-gray-400 italic">{typingUser} está escribiendo...</p>}
                <div ref={messagesEndRef} />
              </div>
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

            {showDrawing && (
              <HandwritingPad onClose={() => setShowDrawing(false)} onSendDrawing={(dataUrl) => onSendMessage({ mediaUrl: dataUrl, mediaType: 'drawing' })} />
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

            <form onSubmit={(e) => { e.preventDefault(); if (inputText.trim()) { onSendMessage({ text: inputText, color: textColor }); setInputText(''); } }} className="p-2 md:p-3 bg-white border-t border-sky-200 flex items-center gap-1.5 md:gap-2 shrink-0">
              <input
                type="text"
                value={inputText}
                onChange={(e) => {
                  const val = e.target.value;
                  const trimmed = val.trim();
                  const isSingleEmoji = /^(\p{Emoji_Presentation}|\p{Extended_Pictographic})(\uFE0F|\u200D(\p{Emoji_Presentation}|\p{Extended_Pictographic}))*$/u.test(trimmed);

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
              <button type="submit" className="px-3.5 py-2 msn-btn-glossy text-sky-950 font-bold text-sm rounded-full md:rounded-lg flex items-center gap-1 shrink-0 cursor-pointer">
                <Send className="w-4 h-4" /> <span>Enviar</span>
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-gray-400 p-6">
            <KovioLogo isConnected={currentUser.status !== 'offline'} />
            <h2 className="text-2xl font-black tracking-tight bg-gradient-to-r from-[#0284c7] via-[#0ea5e9] to-[#22c55e] bg-clip-text text-transparent mt-3">
              Kovio<sup className="text-sm text-[#22c55e] font-black ml-0.5">+</sup>
            </h2>
            <p className="font-semibold text-sky-900 mt-1">Selecciona un contacto o crea una sala grupal</p>
            <p className="text-xs text-gray-500 mt-1 text-center max-w-xs">Usa el botón superior con el icono de usuario (+) para chatear con varios amigos a la vez.</p>
          </div>
        )}
      </div>

      {showGroupModal && (
        <CreateGroupModal
          contacts={otherUsers}
          onCreate={onCreateGroup}
          onClose={() => setShowGroupModal(false)}
        />
      )}

      {toastUser && (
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
