import React, { useRef, useEffect, useState, useMemo } from 'react';
import { Socket } from 'socket.io-client';
import { HandwritingPad } from './HandwritingPad';
import { MsnToolbar } from './MsnToolbar';
import { MsnGamesPanel } from './MsnGamesPanel';
import { MsnStatusGem } from './MsnBuddiesLogo';
import { KovioLogo } from './KovioLogo';
import { CreateGroupModal } from './CreateGroupModal';
import { MsnCallPanel } from './MsnCallPanel';
import { GroupCallPanel } from './GroupCallPanel';
import { MsnWinkOverlay } from './MsnWinkOverlay';
import { WhatsappEmojiText } from './WhatsappEmojiText';
import { MsnStoriesBar, SegmentedStoryRing, type MsnStory } from './MsnStoriesBar';
import {
  Send, LogOut, ArrowLeft, Music, Camera, Search, UserPlus,
  ChevronDown, ChevronRight, MessageSquare, Phone, Video,
  Palette, List, Mail, Pencil, X, Ban, UserCheck, Mic, Check, CheckCheck,
  PhoneIncoming, PhoneOutgoing, PhoneMissed, Trash2, Lock, Sparkles,
  Plus, Users, UserX, Heart, Radio, Image as ImageIcon, MoreVertical,
  PhoneCall, PhoneOff, ShieldCheck, ChevronsRight, ChevronsLeft, Settings, AlertTriangle
} from 'lucide-react';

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
  lastSeen?: number;
}

export interface GroupRoom {
  id: string;
  name: string;
  members: string[];
}

export interface CallLogEntry {
  id: string;
  contactEmail: string;
  contactName: string;
  contactAvatar: string;
  direction: 'incoming' | 'outgoing' | 'missed';
  withVideo: boolean;
  timestamp: string;
}

export interface StoryPrivacySettings {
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
  allowSubscribersPost?: boolean;
}

export interface ChatMessage {
  clientMsgId?: string;
  sentAtMs?: number;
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
  isEdited?: boolean;
  isDeletedForAll?: boolean;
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

function formatPresenceHeader(contact: UserSession): { label: string; isOnline: boolean } {
  if (contact.status !== 'offline') {
    return {
      label: contact.status === 'online' ? 'En línea' : STATUS_LABELS[contact.status],
      isOnline: true
    };
  }
  if (!contact.lastSeen) {
    return { label: 'Sin conexión', isOnline: false };
  }
  const seenDate = new Date(contact.lastSeen);
  const now = new Date();
  const timePart = seenDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const isToday =
    seenDate.getDate() === now.getDate() &&
    seenDate.getMonth() === now.getMonth() &&
    seenDate.getFullYear() === now.getFullYear();

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    seenDate.getDate() === yesterday.getDate() &&
    seenDate.getMonth() === yesterday.getMonth() &&
    seenDate.getFullYear() === yesterday.getFullYear();

  if (isToday) return { label: `últ. vez hoy a las ${timePart}`, isOnline: false };
  if (isYesterday) return { label: `últ. vez ayer a las ${timePart}`, isOnline: false };

  const datePart = seenDate.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  return { label: `últ. vez ${datePart} a las ${timePart}`, isOnline: false };
}

interface ChatPanelProps {
  socket: Socket | null;
  currentUser: Omit<UserSession, 'id'>;
  otherUsers: UserSession[];
  unreadByChat?: Record<string, number>;
  unseenMissedCallsCount?: number;
  onClearUnseenMissedCalls?: () => void;
  stories: MsnStory[];
  storyPrivacy: StoryPrivacySettings;
  onUpdateStoryPrivacy: (rule: StoryPrivacySettings) => void;
  onCreateStory: (data: { mediaUrl?: string; caption?: string; bgColor?: string }) => void;
  onDeleteStory: (storyId: number) => void;
  channels: KovioChannel[];
  onCreateChannel: (name: string, description: string, allowSubscribersPost: boolean) => void;
  onToggleChannelPosting: (channelId: string, allowSubscribersPost: boolean) => void;
  onFollowChannel: (channelId: string) => void;
  onPostChannel: (channelId: string, text?: string, mediaUrl?: string) => void;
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
  onEditMessage: (chatId: string, clientMsgId: string, newPlainText: string, sentAtMs?: number) => void;
  onDeleteMessage: (chatId: string, msgIndex: number, clientMsgId: string | undefined, scope: 'me' | 'everyone') => void;
  onSendNudge: () => void;
  onSendWink: (emoji: string, name: string) => void;
  onInviteGame: (gameType: 'tictactoe' | 'checkers') => void;
  activeGame: { opponentId: string; gameType: 'tictactoe' | 'checkers'; myTurn: boolean } | null;
  onCloseGame: () => void;
  gameInvite: { fromId: string; senderName: string; gameType: 'tictactoe' | 'checkers' } | null;
  onAcceptGame: () => void;
  onDeclineGame: () => void;
  incomingCall: {
    fromId: string;
    fromEmail?: string;
    senderName: string;
    senderAvatar?: string;
    offer: RTCSessionDescriptionInit;
    withVideo: boolean;
  } | null;
  activeCall: {
    opponentId: string;
    opponentEmail?: string;
    opponentName: string;
    opponentAvatar?: string;
    isCaller: boolean;
    withVideo: boolean;
    offer?: RTCSessionDescriptionInit | null;
  } | null;
  incomingGroupCall: {
    callId: string;
    roomName: string;
    hostId: string;
    hostName: string;
    hostAvatar: string;
    withVideo: boolean;
    memberNames: string[];
  } | null;
  activeGroupCall: {
    callId: string;
    roomName: string;
    withVideo: boolean;
  } | null;
  onStartGroupCall: (roomName: string, memberEmails: string[], withVideo: boolean) => void;
  onAcceptGroupCall: () => void;
  onDeclineGroupCall: () => void;
  onEndGroupCall: () => void;
  callHistory: CallLogEntry[];
  onClearCallHistory: () => void;
  onCallFromHistory: (entry: CallLogEntry) => void;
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

function IncomingCallSlideAction({
  variant,
  withVideo,
  onTrigger
}: {
  variant: 'accept' | 'decline';
  withVideo: boolean;
  onTrigger: () => void;
}) {
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef(0);
  const triggeredRef = useRef(false);

  const isAccept = variant === 'accept';
  const maxTravel = 155;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    startXRef.current = e.clientX;
    triggeredRef.current = false;
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || triggeredRef.current) return;
    const rawDelta = e.clientX - startXRef.current;

    if (isAccept) {
      const clamped = Math.max(0, Math.min(maxTravel, rawDelta));
      setDragX(clamped);
      if (clamped >= maxTravel * 0.78) {
        triggeredRef.current = true;
        setDragging(false);
        onTrigger();
      }
    } else {
      const clamped = Math.min(0, Math.max(-maxTravel, rawDelta));
      setDragX(clamped);
      if (Math.abs(clamped) >= maxTravel * 0.78) {
        triggeredRef.current = true;
        setDragging(false);
        onTrigger();
      }
    }
  };

  const handlePointerUp = () => {
    if (!dragging) return;
    setDragging(false);
    if (!triggeredRef.current) {
      setDragX(0);
    }
  };

  return (
    <div
      className={`relative w-64 sm:w-72 h-16 rounded-full border backdrop-blur-xl flex items-center px-1.5 select-none touch-none shadow-xl overflow-hidden ${
        isAccept
          ? 'bg-emerald-950/55 border-emerald-400/40'
          : 'bg-red-950/55 border-red-400/40'
      }`}
    >
      <div
        className={`w-full flex items-center justify-center gap-1.5 text-xs font-extrabold tracking-wide pointer-events-none transition-opacity ${
          isAccept ? 'pl-10 text-emerald-200' : 'pr-10 text-red-200'
        }`}
        style={{ opacity: Math.max(0.15, 1 - Math.abs(dragX) / (maxTravel * 0.75)) }}
      >
        {!isAccept && <ChevronsLeft className="w-4 h-4 animate-pulse text-red-400" />}
        <span>{isAccept ? 'Desliza para contestar' : 'Desliza para rechazar'}</span>
        {isAccept && <ChevronsRight className="w-4 h-4 animate-pulse text-emerald-400" />}
      </div>

      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          transform: `translateX(${dragX}px)`,
          transition: dragging ? 'none' : 'transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)'
        }}
        className={`absolute top-1.5 ${isAccept ? 'left-1.5' : 'right-1.5'} w-13 h-13 rounded-full flex items-center justify-center text-white cursor-grab active:cursor-grabbing shadow-lg ${
          isAccept
            ? 'bg-[#22c55e] shadow-[0_0_20px_rgba(34,197,94,0.8)]'
            : 'bg-red-600 shadow-[0_0_20px_rgba(239,68,68,0.8)]'
        }`}
      >
        {isAccept ? (
          withVideo ? <Video className="w-6 h-6" /> : <PhoneCall className="w-6 h-6" />
        ) : (
          <PhoneOff className="w-6 h-6" />
        )}
      </div>
    </div>
  );
}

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

        <button
          type="button"
          onClick={cyclePlaybackSpeed}
          title="Cambiar velocidad de reproducción"
          className="px-2 py-0.5 rounded-full bg-white/90 hover:bg-white text-[#0369a1] border border-sky-300 text-[11px] font-extrabold shadow-2xs shrink-0 cursor-pointer transition active:scale-95"
        >
          {speed}x
        </button>
      </div>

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

function KovioBotAvatar({ name, className }: { name: string; className: string }) {
  const isGreen = name.length % 2 === 0;
  const gradId = `botGrad_${isGreen ? 'G' : 'B'}_${name.replace(/\W/g, '') || 'default'}`;

  return (
    <div className={`${className} rounded-full bg-gradient-to-b from-[#e0f4ff] to-[#bae6fd] flex items-center justify-center overflow-hidden border border-white shadow-inner`}>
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
    socket, currentUser, otherUsers,
    unreadByChat = {}, unseenMissedCallsCount = 0, onClearUnseenMissedCalls,
    stories, storyPrivacy, onUpdateStoryPrivacy, onCreateStory, onDeleteStory,
    channels, onCreateChannel, onToggleChannelPosting, onFollowChannel, onPostChannel,
    selectedContact, setSelectedContact, groups, selectedGroup, setSelectedGroup,
    onCreateGroup, onDeleteGroup, messages, inputText, setInputText,
    onUpdateProfile, onSendMessage, onEditMessage, onDeleteMessage, onSendNudge, onSendWink, onInviteGame,
    activeGame, onCloseGame, gameInvite, onAcceptGame, onDeclineGame,
    incomingCall, activeCall,
    incomingGroupCall, activeGroupCall, onStartGroupCall, onAcceptGroupCall, onDeclineGroupCall, onEndGroupCall,
    callHistory, onClearCallHistory, onCallFromHistory,
    onStartCall, onAcceptCall, onDeclineCall,
    onEndCall, onTyping, typingUser, isNudging, activeWink, toastUser
  } = props;

  const [sidebarTab, setSidebarTab] = useState<'chats' | 'updates' | 'calls'>('chats');

  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(currentUser.username);
  const [isEditingBubbleNote, setIsEditingBubbleNote] = useState(false);

  // Modal de Cuenta, Privacidad y Eliminación Permanente de Cuenta
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  const [showGroupCallModal, setShowGroupCallModal] = useState(false);
  const [groupCallTitle, setGroupCallTitle] = useState('');
  const [groupCallWithVideo, setGroupCallWithVideo] = useState(false);
  const [selectedCallEmails, setSelectedCallEmails] = useState<string[]>([]);

  const [externalCreatorMode, setExternalCreatorMode] = useState<'text' | 'image' | null>(null);
  const [externalViewEmail, setExternalViewEmail] = useState<string | null>(null);

  const [showStoryPrivacyModal, setShowStoryPrivacyModal] = useState(false);
  const [editingPrivacyList, setEditingPrivacyList] = useState<'except' | 'only' | 'close_friends' | null>(null);
  const [privacySearch, setPrivacySearch] = useState('');

  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [showCreateChannelModal, setShowCreateChannelModal] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelDesc, setNewChannelDesc] = useState('');
  const [newChannelAllowPosts, setNewChannelAllowPosts] = useState(false);
  const [channelPostText, setChannelPostText] = useState('');
  const channelPhotoInputRef = useRef<HTMLInputElement>(null);

  const [openMsgMenuIdx, setOpenMsgMenuIdx] = useState<number | null>(null);
  const [editingMessage, setEditingMessage] = useState<{
    clientMsgId: string;
    text: string;
    sentAtMs?: number;
  } | null>(null);

  useEffect(() => {
    setNameDraft(currentUser.username);
  }, [currentUser.username]);

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) || null,
    [channels, selectedChannelId]
  );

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

  const totalUnreadChats = useMemo(
    () => Object.values(unreadByChat).reduce((acc, n) => acc + n, 0),
    [unreadByChat]
  );

  useEffect(() => {
    if (sidebarTab === 'calls') {
      onClearUnseenMissedCalls?.();
    }
  }, [sidebarTab, onClearUnseenMissedCalls]);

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
        // Ignorar fuera de Android WebView
      }
    };
    loadPhoneContacts();
    const timer = setTimeout(loadPhoneContacts, 2500);
    return () => clearTimeout(timer);
  }, []);

  const saveContactToBook = (identifier: string) => {
    if (!identifier) return;
    setSavedContacts((prev) => {
      if (prev.includes(identifier)) return prev;
      const updated = [...prev, identifier];
      localStorage.setItem('kovio_saved_contacts', JSON.stringify(updated));
      return updated;
    });
  };

  const toggleBlockContact = (identifier: string) => {
    if (!identifier) return;
    setBlockedUsers((prev) => {
      const exists = prev.includes(identifier);
      const updated = exists ? prev.filter((item) => item !== identifier) : [...prev, identifier];
      localStorage.setItem('kovio_blocked_users', JSON.stringify(updated));
      return updated;
    });
  };

  const activeTargetId = selectedChannel ? selectedChannel.id : selectedGroup ? selectedGroup.id : selectedContact?.id;
  const isSelectedContactBlocked = selectedContact ? blockedUsers.includes(selectedContact.email) : false;

  useEffect(() => {
    setOpenMsgMenuIdx(null);
    setEditingMessage(null);
  }, [activeTargetId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activeTargetId, selectedChannel?.posts.length]);

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => onUpdateProfile({ avatar: reader.result as string });
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const renderAvatar = (user: { username: string; avatar: string }, sizeClass: string) =>
    user.avatar?.startsWith('data:image') || user.avatar?.startsWith('http') ? (
      <img src={user.avatar} alt={user.username} className={`${sizeClass} rounded-full object-cover`} />
    ) : (
      <KovioBotAvatar name={user.username} className={sizeClass} />
    );

  const cycleTheme = () => {
    const order: Array<'msn-theme-sky' | 'msn-theme-emerald' | 'msn-theme-sunset' | 'msn-theme-night'> = [
      'msn-theme-sky', 'msn-theme-emerald', 'msn-theme-sunset', 'msn-theme-night'
    ];
    setSceneTheme(order[(order.indexOf(sceneTheme) + 1) % order.length]);
  };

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
   * Búsqueda estricta de contactos por privacidad:
   * 1) Si el usuario YA está en tu agenda (móvil/PC o historial guardado), lo encuentra por nombre, correo o teléfono.
   * 2) Si NO está en tu agenda, SOLO aparece si introduces su correo electrónico exacto o su teléfono exacto.
   */
  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return agendaUsers;

    const queryDigits = q.replace(/\D/g, '');
    const agendaEmails = new Set(agendaUsers.map((u) => u.email.toLowerCase()));

    return otherUsers.filter((u) => {
      const userEmail = u.email.toLowerCase();
      const isInAgenda = agendaEmails.has(userEmail);

      if (isInAgenda) {
        return (
          u.username.toLowerCase().includes(q) ||
          userEmail.includes(q) ||
          (queryDigits.length >= 4 && userEmail.replace(/\D/g, '').includes(queryDigits))
        );
      }

      // Contacto externo: solo permitir encontrarlo por correo electrónico exacto o teléfono exacto
      const exactEmailMatch = q.includes('@') && userEmail === q;
      const userDigits = userEmail.replace(/\D/g, '');
      const exactPhoneMatch =
        queryDigits.length >= 7 &&
        userDigits.length >= 7 &&
        (userDigits === queryDigits || userDigits.slice(-9) === queryDigits.slice(-9));

      return exactEmailMatch || exactPhoneMatch;
    });
  }, [searchQuery, agendaUsers, otherUsers]);

  const filteredCalls = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return callHistory;
    return callHistory.filter(
      (c) => c.contactName.toLowerCase().includes(q) || c.contactEmail.toLowerCase().includes(q)
    );
  }, [searchQuery, callHistory]);

  const recentContactStories = useMemo(() => {
    const myEmail = currentUser.email.trim().toLowerCase();
    const myNick = currentUser.username.trim().toLowerCase();
    const map = new Map<string, MsnStory[]>();

    stories.forEach((s) => {
      const em = (s.user_email || '').trim().toLowerCase();
      const nick = (s.username || '').trim().toLowerCase();
      if (em === myEmail || nick === myNick) return;
      if (blockedUsers.includes(s.user_email)) return;
      if (!map.has(em)) map.set(em, []);
      map.get(em)!.push(s);
    });

    const list = Array.from(map.values());
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((arr) => arr[0].username.toLowerCase().includes(q));
  }, [stories, currentUser.email, currentUser.username, blockedUsers, searchQuery]);

  const myOwnStories = useMemo(() => {
    const myEmail = currentUser.email.trim().toLowerCase();
    return stories.filter((s) => (s.user_email || '').trim().toLowerCase() === myEmail);
  }, [stories, currentUser.email]);

  const isIncomingBlocked = incomingCall
    ? blockedUsers.includes(incomingCall.fromEmail || '') ||
      otherUsers.some((u) => u.id === incomingCall.fromId && blockedUsers.includes(u.email))
    : false;

  const commitNameChange = () => {
    const clean = nameDraft.trim();
    if (clean && clean !== currentUser.username) {
      onUpdateProfile({ username: clean });
    } else {
      setNameDraft(currentUser.username);
    }
    setIsEditingName(false);
  };

  return (
    <div className={`w-full h-full min-h-0 flex-1 flex flex-col md:flex-row p-1 md:p-3 gap-2 md:gap-3 max-w-6xl mx-auto overflow-hidden ${isNudging ? 'animate-nudge' : ''}`}>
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

      {/* PANTALLA COMPLETA DE LLAMADA ENTRANTE 1 A 1 CON DESLIZADOR TÁCTIL */}
      {incomingCall && !isIncomingBlocked && (
        <div className="fixed inset-0 z-50 flex flex-col justify-between bg-gradient-to-b from-[#06182c] via-[#0b3354] to-[#08243b] text-white p-6 select-none">
          <div className="flex flex-col items-center pt-6 text-center">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white/12 border border-white/20 text-xs font-bold text-sky-200 mb-4 backdrop-blur-md">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>{incomingCall.withVideo ? 'Videollamada entrante · Kovio+' : 'Llamada de voz entrante · Kovio+'}</span>
            </div>

            <h2 className="text-3xl font-black tracking-tight drop-shadow-md">
              {incomingCall.senderName}
            </h2>
            <p className="mt-1.5 text-sm font-bold text-emerald-300 animate-pulse">
              {incomingCall.withVideo ? '📹 Te invita a una videollamada...' : '📞 Llamando...'}
            </p>
          </div>

          <div className="my-auto flex flex-col items-center justify-center">
            <div className="relative flex items-center justify-center">
              <span className="absolute w-48 h-48 rounded-full bg-emerald-400/20 animate-ping" />
              <span className="absolute w-40 h-40 rounded-full bg-sky-400/25 animate-pulse" />
              <div className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-full p-1 bg-gradient-to-tr from-[#22c55e] via-white to-[#0ea5e9] shadow-[0_0_40px_rgba(34,197,94,0.5)] overflow-hidden">
                {renderAvatar(
                  { username: incomingCall.senderName, avatar: incomingCall.senderAvatar || incomingCall.senderName },
                  'w-full h-full rounded-full'
                )}
              </div>
            </div>
          </div>

          <div className="pb-6 flex flex-col items-center gap-3.5">
            <IncomingCallSlideAction
              variant="accept"
              withVideo={incomingCall.withVideo}
              onTrigger={() => {
                if (incomingCall.fromEmail) saveContactToBook(incomingCall.fromEmail);
                onAcceptCall();
              }}
            />
            <IncomingCallSlideAction
              variant="decline"
              withVideo={incomingCall.withVideo}
              onTrigger={onDeclineCall}
            />
          </div>
        </div>
      )}

      {/* PANTALLA COMPLETA DE INVITACIÓN A LLAMADA GRUPAL CON DESLIZADOR */}
      {incomingGroupCall && (
        <div className="fixed inset-0 z-50 flex flex-col justify-between bg-gradient-to-b from-[#06182c] via-[#0b3354] to-[#08243b] text-white p-6 select-none">
          <div className="flex flex-col items-center pt-6 text-center">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white/12 border border-white/20 text-xs font-bold text-sky-200 mb-4 backdrop-blur-md">
              <Users className="w-4 h-4 text-emerald-400" />
              <span>{incomingGroupCall.withVideo ? 'Videollamada grupal entrante' : 'Llamada grupal entrante'}</span>
            </div>

            <h2 className="text-2xl sm:text-3xl font-black tracking-tight drop-shadow-md">
              {incomingGroupCall.roomName}
            </h2>
            <p className="mt-1.5 text-sm font-bold text-emerald-300 animate-pulse">
              {incomingGroupCall.hostName} te invita a unirte ({incomingGroupCall.memberNames.join(', ')})
            </p>
          </div>

          <div className="my-auto flex flex-col items-center justify-center">
            <div className="relative flex items-center justify-center">
              <span className="absolute w-48 h-48 rounded-full bg-emerald-400/20 animate-ping" />
              <div className="relative w-32 h-32 rounded-full p-1 bg-gradient-to-tr from-[#22c55e] via-white to-[#0ea5e9] shadow-[0_0_40px_rgba(34,197,94,0.5)] overflow-hidden">
                {renderAvatar(
                  { username: incomingGroupCall.hostName, avatar: incomingGroupCall.hostAvatar },
                  'w-full h-full rounded-full'
                )}
              </div>
            </div>
          </div>

          <div className="pb-6 flex flex-col items-center gap-3.5">
            <IncomingCallSlideAction
              variant="accept"
              withVideo={incomingGroupCall.withVideo}
              onTrigger={onAcceptGroupCall}
            />
            <IncomingCallSlideAction
              variant="decline"
              withVideo={incomingGroupCall.withVideo}
              onTrigger={onDeclineGroupCall}
            />
          </div>
        </div>
      )}

      {/* LLAMADA 1 A 1 ACTIVA */}
      {activeCall && (
        <MsnCallPanel
          socket={socket}
          opponentId={activeCall.opponentId}
          opponentEmail={activeCall.opponentEmail}
          opponentName={activeCall.opponentName}
          opponentAvatar={activeCall.opponentAvatar}
          isCaller={activeCall.isCaller}
          withVideo={activeCall.withVideo}
          incomingOffer={activeCall.offer}
          onEndCall={onEndCall}
        />
      )}

      {/* LLAMADA GRUPAL ACTIVA */}
      {activeGroupCall && (
        <GroupCallPanel
          socket={socket}
          callId={activeGroupCall.callId}
          roomName={activeGroupCall.roomName}
          myName={currentUser.username}
          myAvatar={currentUser.avatar}
          withVideo={activeGroupCall.withVideo}
          onEndGroupCall={onEndGroupCall}
        />
      )}

      {/* Columna Izquierda */}
      <div className={`${activeTargetId ? 'hidden md:flex' : 'flex flex-1 h-full min-h-0 md:flex-none'} w-full md:w-80 bg-white/95 backdrop-blur-md rounded-2xl md:rounded-xl shadow-xl border border-white/80 flex-col overflow-hidden`}>
        <div className={`${sceneTheme} pt-2.5 pb-2.5 px-3 text-white border-b border-sky-700/40 transition-colors duration-300 shrink-0`}>
          {/* Fila superior con Ajustes de Cuenta (⚙️) y Cerrar sesión */}
          <div className="flex justify-between items-center mb-0.5">
            <button
              type="button"
              onClick={() => {
                setDeleteConfirmText('');
                setIsDeletingAccount(false);
                setShowAccountModal(true);
              }}
              title="Ajustes de cuenta y seguridad"
              className="hover:bg-white/20 px-2 py-1 rounded-full cursor-pointer transition inline-flex items-center gap-1 text-[11px] font-bold"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Cuenta</span>
            </button>

            <button
              type="button"
              onClick={() => {
                localStorage.removeItem('kovio_session_data');
                window.location.reload();
              }}
              title="Cerrar sesión"
              className="hover:bg-white/20 p-1 rounded-full cursor-pointer transition"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          {/* Perfil central con GLOBO FLOTANTE DE MENSAJE PERSONAL ENCIMA DE LA FOTO */}
          <div className="flex flex-col items-center text-center">
            <div className="relative mb-2 max-w-[240px] z-20">
              {isEditingBubbleNote ? (
                <div className="flex items-center gap-1 bg-slate-900/90 text-white px-3 py-1 rounded-full border border-white/30 shadow-lg">
                  <input
                    type="text"
                    autoFocus
                    maxLength={65}
                    value={currentUser.subnick}
                    onChange={(e) => onUpdateProfile({ subnick: e.target.value })}
                    onBlur={() => setIsEditingBubbleNote(false)}
                    onKeyDown={(e) => e.key === 'Enter' && setIsEditingBubbleNote(false)}
                    placeholder="Escribe un mensaje personal..."
                    className="bg-transparent text-xs text-white placeholder-white/60 focus:outline-none w-44 text-center"
                  />
                  <button
                    type="button"
                    onClick={() => setIsEditingBubbleNote(false)}
                    className="text-emerald-300 hover:text-white cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsEditingBubbleNote(true)}
                  title="Toca para cambiar tu mensaje personal"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-slate-900/65 hover:bg-slate-900/80 backdrop-blur-md border border-white/25 text-[11px] font-semibold text-white shadow-md cursor-pointer transition max-w-full"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                  <span className="truncate">
                    {currentUser.subnick?.trim() || 'Dejar un mensaje personal...'}
                  </span>
                </button>
              )}
              <div className="flex flex-col items-center -mt-0.5 pointer-events-none">
                <span className="w-2 h-2 rounded-full bg-slate-900/65 border border-white/20" />
                <span className="w-1.5 h-1.5 rounded-full bg-slate-900/55 mt-0.5" />
              </div>
            </div>

            <div className="relative">
              <div
                onClick={() => setShowAvatarMenu((prev) => !prev)}
                title="Opciones de foto de perfil"
                className={`relative group p-0.5 rounded-full border-2 cursor-pointer ${STATUS_COLORS[currentUser.status]}`}
              >
                {renderAvatar(currentUser, 'w-16 h-16')}
                <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center rounded-full transition">
                  <Pencil className="w-4 h-4 text-white" />
                </div>
                <input ref={avatarInputRef} type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
              </div>

              <button
                type="button"
                onClick={() => setShowAvatarMenu((prev) => !prev)}
                title="Editar foto de perfil"
                className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-white/95 hover:bg-sky-50 text-sky-700 shadow-md border border-sky-200 flex items-center justify-center cursor-pointer transition z-10"
              >
                <Pencil className="w-3 h-3" />
              </button>

              {showAvatarMenu && (
                <div className="absolute left-1/2 -translate-x-1/2 top-18 w-40 bg-white/95 backdrop-blur-md rounded-xl shadow-xl border border-sky-200 py-1 z-30 text-xs text-slate-700 overflow-hidden text-left">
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

            <div className="mt-2 flex items-center justify-center gap-1.5 flex-wrap max-w-full px-1">
              {isEditingName ? (
                <div className="inline-flex items-center gap-1 bg-white/25 backdrop-blur-xs rounded-full px-2.5 py-0.5 border border-white/50">
                  <input
                    type="text"
                    autoFocus
                    maxLength={32}
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    onBlur={commitNameChange}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitNameChange();
                      if (e.key === 'Escape') {
                        setNameDraft(currentUser.username);
                        setIsEditingName(false);
                      }
                    }}
                    placeholder={currentUser.username}
                    className="bg-transparent text-sm font-black text-white placeholder-white/70 focus:outline-none w-32 text-center"
                  />
                  <button
                    type="button"
                    onClick={commitNameChange}
                    className="text-emerald-200 hover:text-white cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1">
                  <span className="font-black text-base tracking-tight drop-shadow truncate max-w-[165px]">
                    {currentUser.username}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setNameDraft(currentUser.username);
                      setIsEditingName(true);
                    }}
                    title="Cambiar tu nombre visible"
                    className="p-1 rounded-full hover:bg-white/20 text-white/90 cursor-pointer transition"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                </div>
              )}

              <select
                value={currentUser.status}
                onChange={(e) => onUpdateProfile({ status: e.target.value as UserSession['status'] })}
                className="text-[11px] font-bold bg-black/25 text-white rounded-full px-2 py-0.5 border border-white/30 cursor-pointer"
              >
                <option value="online">Disponible</option>
                <option value="busy">Ocupado</option>
                <option value="away">Ausente</option>
                <option value="offline">Sin conexión</option>
              </select>
            </div>

            <div className="flex items-center gap-1 mt-1.5 text-[11px] text-white/90 w-full max-w-[250px]">
              <Music className="w-3 h-3 shrink-0" />
              <input
                type="text"
                value={currentUser.nowPlaying}
                onChange={(e) => onUpdateProfile({ nowPlaying: e.target.value })}
                placeholder="Lo que estoy escuchando..."
                className="w-full bg-transparent border-b border-white/30 focus:outline-none text-white placeholder-white/75 text-center"
              />
            </div>
          </div>

          <div className="mt-2.5 pt-1.5 border-t border-white/25 flex items-center gap-2">
            <button type="button" onClick={() => alert(`Bandeja de correo de ${currentUser.email}: 0 mensajes sin leer.`)} title="Correo Kovio+" className="p-1 hover:bg-white/20 rounded cursor-pointer"><Mail className="w-4 h-4" /></button>
            <button type="button" onClick={() => setShowGroupModal(true)} title="Crear Chat Grupal" className="p-1 hover:bg-white/20 rounded cursor-pointer"><UserPlus className="w-4 h-4" /></button>
            <button
              type="button"
              onClick={() => {
                setSelectedCallEmails([]);
                setGroupCallTitle('');
                setGroupCallWithVideo(false);
                setShowGroupCallModal(true);
              }}
              title="Iniciar Llamada o Videollamada Grupal"
              className="p-1 hover:bg-white/20 rounded cursor-pointer flex items-center gap-1 text-[11px] font-bold"
            >
              <PhoneCall className="w-4 h-4 text-emerald-200" />
              <span className="text-[10px]">Grupal</span>
            </button>
            <button type="button" onClick={cycleTheme} title="Cambiar tema Kovio+" className="p-1 hover:bg-white/20 rounded cursor-pointer"><Palette className="w-4 h-4" /></button>
            <button type="button" onClick={() => setCompactView((v) => !v)} title="Vista compacta / con avatares" className="p-1 hover:bg-white/20 rounded cursor-pointer ml-auto"><List className="w-4 h-4" /></button>
          </div>
        </div>

        <MsnStoriesBar
          hideStrip={true}
          currentUser={currentUser}
          stories={stories}
          onCreateStory={onCreateStory}
          onDeleteStory={onDeleteStory}
          externalCreatorMode={externalCreatorMode}
          externalViewEmail={externalViewEmail}
          onExternalHandled={() => {
            setExternalCreatorMode(null);
            setExternalViewEmail(null);
          }}
        />

        <div className="grid grid-cols-3 bg-gradient-to-r from-[#e0f2fe] via-[#f0f9ff] to-[#dcfce7] border-b border-sky-200 p-1 gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarTab('chats')}
            className={`py-1.5 px-1.5 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 transition cursor-pointer ${
              sidebarTab === 'chats'
                ? 'bg-white text-[#0369a1] shadow-sm border border-sky-200'
                : 'text-slate-600 hover:bg-white/50'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#0ea5e9] shrink-0" />
            <span>Chats</span>
            {totalUnreadChats > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-[#22c55e] text-white text-[9px] font-black shadow-xs">
                {totalUnreadChats}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSidebarTab('updates')}
            className={`py-1.5 px-1.5 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 transition cursor-pointer relative ${
              sidebarTab === 'updates'
                ? 'bg-white text-[#0369a1] shadow-sm border border-sky-200'
                : 'text-slate-600 hover:bg-white/50'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#10b981] shrink-0" />
            <span>Novedades</span>
            {recentContactStories.length > 0 && sidebarTab !== 'updates' && (
              <span className="w-2 h-2 rounded-full bg-[#22c55e] shadow-[0_0_5px_#22c55e] shrink-0" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSidebarTab('calls')}
            className={`py-1.5 px-1.5 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 transition cursor-pointer relative ${
              sidebarTab === 'calls'
                ? 'bg-white text-[#047857] shadow-sm border border-emerald-200'
                : 'text-slate-600 hover:bg-white/50'
            }`}
          >
            <Phone className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
            <span>Llamadas</span>
            {unseenMissedCallsCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-red-500 text-white text-[9px] font-black shadow-xs animate-pulse">
                {unseenMissedCallsCount}
              </span>
            )}
          </button>
        </div>

        <div className="p-2 bg-sky-50 border-b border-sky-200 flex items-center gap-1.5 shrink-0">
          <Search className="w-3.5 h-3.5 text-sky-600 ml-1" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              sidebarTab === 'calls'
                ? 'Buscar en el historial de llamadas...'
                : sidebarTab === 'updates'
                ? 'Buscar estados o canales...'
                : 'Buscar en agenda o por correo/teléfono exacto...'
            }
            className="w-full text-xs bg-white px-2 py-1 rounded border border-sky-200 focus:outline-none focus:border-sky-400"
          />
          {searchQuery && (
            <button type="button" onClick={() => setSearchQuery('')} className="text-gray-400 hover:text-gray-600 px-1 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {/* PESTAÑA 2: NOVEDADES */}
        {sidebarTab === 'updates' ? (
          <div className="p-3 flex-1 min-h-0 overflow-y-auto space-y-3 bg-gradient-to-b from-[#f4fbff] via-white to-[#f0fdf4] relative">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-sky-950 tracking-tight">Novedades</h3>
              <button
                type="button"
                onClick={() => {
                  setEditingPrivacyList(null);
                  setShowStoryPrivacyModal(true);
                }}
                title="Privacidad de estados"
                className="p-1.5 rounded-full bg-white hover:bg-sky-100 text-[#0284c7] border border-sky-200 shadow-2xs cursor-pointer transition flex items-center gap-1 text-[11px] font-bold"
              >
                <Lock className="w-3.5 h-3.5" />
                <span className="text-[10px]">Privacidad</span>
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-sky-900">Estados</span>
                <span className="text-[10px] font-semibold text-slate-400">
                  {storyPrivacy.mode === 'contacts'
                    ? 'Mis contactos'
                    : storyPrivacy.mode === 'except'
                    ? `${storyPrivacy.excludedEmails.length} excluidos`
                    : storyPrivacy.mode === 'only'
                    ? `${storyPrivacy.includedEmails.length} incluidos`
                    : `Mejores amigos (${storyPrivacy.closeFriendsEmails.length})`}
                </span>
              </div>

              <div className="flex items-center gap-2.5 p-2 rounded-2xl bg-white/95 border border-sky-100 shadow-2xs">
                <button
                  type="button"
                  onClick={() => {
                    if (myOwnStories.length > 0) {
                      setExternalViewEmail(currentUser.email);
                    } else {
                      setExternalCreatorMode('text');
                    }
                  }}
                  title={myOwnStories.length > 0 ? 'Ver mis estados publicados (puedes eliminarlos dentro)' : 'Publicar mi primer estado'}
                  className="relative shrink-0 cursor-pointer"
                >
                  <SegmentedStoryRing count={myOwnStories.length} size={52}>
                    {renderAvatar(currentUser, 'w-full h-full rounded-full')}
                  </SegmentedStoryRing>
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      setExternalCreatorMode('text');
                    }}
                    className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-gradient-to-br from-[#22c55e] to-[#0ea5e9] text-white border-2 border-white flex items-center justify-center shadow-xs"
                  >
                    <Plus className="w-3 h-3 stroke-[3]" />
                  </span>
                </button>

                <div
                  onClick={() => {
                    if (myOwnStories.length > 0) {
                      setExternalViewEmail(currentUser.email);
                    } else {
                      setExternalCreatorMode('text');
                    }
                  }}
                  className="flex-1 min-w-0 cursor-pointer"
                >
                  <p className="text-xs font-extrabold text-slate-800 truncate">
                    {myOwnStories.length > 0 ? 'Mi estado' : 'Añadir estado'}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {myOwnStories.length > 0
                      ? `${myOwnStories.length} estado(s) · Toca para ver o borrar`
                      : '¿Cómo te sientes?'}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setExternalCreatorMode('text')}
                    title="Nuevo estado de texto"
                    className="w-8 h-8 rounded-full bg-sky-50 hover:bg-sky-100 text-[#0284c7] border border-sky-200 flex items-center justify-center cursor-pointer transition"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setExternalCreatorMode('image')}
                    title="Nuevo estado con foto"
                    className="w-8 h-8 rounded-full bg-gradient-to-br from-[#0ea5e9] to-[#22c55e] text-white shadow-xs hover:brightness-110 flex items-center justify-center cursor-pointer transition"
                  >
                    <Camera className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="pt-1">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-1 mb-1.5">
                  Recientes ({recentContactStories.length})
                </p>

                {recentContactStories.length === 0 ? (
                  <p className="text-[11px] text-slate-400 italic px-2 py-2">
                    No hay estados recientes visibles de tus contactos.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {recentContactStories.map((userStories) => {
                      const latest = userStories[userStories.length - 1];
                      const timeLabel = new Date(latest.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit'
                      });

                      return (
                        <button
                          key={latest.user_email}
                          type="button"
                          onClick={() => setExternalViewEmail(latest.user_email)}
                          className="w-full flex items-center gap-2.5 p-2 rounded-2xl bg-white/85 hover:bg-sky-50 border border-sky-100/80 text-left transition cursor-pointer group"
                        >
                          <div className="group-hover:scale-105 transition-transform shrink-0">
                            <SegmentedStoryRing count={userStories.length} size={50}>
                              {renderAvatar({ username: latest.username, avatar: latest.avatar }, 'w-full h-full rounded-full')}
                            </SegmentedStoryRing>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-extrabold text-slate-800 truncate">{latest.username}</p>
                            <p className="text-[11px] text-slate-500 truncate">
                              Hoy, {timeLabel} · {userStories.length > 1 ? `${userStories.length} estados` : 'Ver estado'}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-sky-100 space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-xs font-extrabold text-sky-950 flex items-center gap-1">
                  <Radio className="w-3.5 h-3.5 text-[#10b981]" /> Canales ({channels.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setNewChannelName('');
                    setNewChannelDesc('');
                    setNewChannelAllowPosts(false);
                    setShowCreateChannelModal(true);
                  }}
                  className="px-2 py-0.5 rounded-full bg-sky-100 hover:bg-sky-200 text-[#0369a1] text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer transition"
                >
                  <Plus className="w-3 h-3" /> Crear canal
                </button>
              </div>
              <p className="text-[11px] text-slate-500 leading-snug px-0.5">
                Toca un canal para leer sus publicaciones en tiempo real o crea el tuyo propio.
              </p>

              <div className="space-y-1.5">
                {channels
                  .filter((ch) => !searchQuery.trim() || ch.name.toLowerCase().includes(searchQuery.trim().toLowerCase()))
                  .map((channel) => {
                    const isFollowing = channel.followers.includes(currentUser.email);
                    const lastPost = channel.posts[channel.posts.length - 1];
                    const isSelected = selectedChannel?.id === channel.id;

                    return (
                      <div
                        key={channel.id}
                        onClick={() => {
                          setSelectedContact(null);
                          setSelectedGroup(null);
                          setSelectedChannelId(channel.id);
                        }}
                        className={`flex items-center gap-2.5 p-2 rounded-2xl border shadow-2xs cursor-pointer transition ${
                          isSelected
                            ? 'bg-sky-100/90 border-sky-300'
                            : 'bg-white/90 hover:bg-sky-50 border-sky-100'
                        }`}
                      >
                        <div className={`w-10 h-10 rounded-full bg-gradient-to-br ${channel.gradient} text-white font-black text-sm flex items-center justify-center shadow-xs shrink-0`}>
                          {channel.name.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <p className="text-xs font-extrabold text-slate-800 truncate">{channel.name}</p>
                            <span className="text-[9px] px-1.5 rounded-full bg-emerald-100 text-emerald-700 font-bold">
                              {channel.followers.length}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-500 truncate">
                            {lastPost ? lastPost.text : channel.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onFollowChannel(channel.id);
                          }}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition cursor-pointer shrink-0 ${
                            isFollowing
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-gradient-to-r from-[#0ea5e9] to-[#22c55e] text-white shadow-2xs'
                          }`}
                        >
                          {isFollowing ? 'Siguiendo' : 'Seguir'}
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        ) : sidebarTab === 'calls' ? (
          /* PESTAÑA 3: HISTORIAL DE LLAMADAS */
          <div className="p-2.5 flex-1 min-h-0 overflow-y-auto space-y-2 bg-gradient-to-b from-[#f8fcff] to-white">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-extrabold text-sky-950 tracking-tight">
                Recientes ({filteredCalls.length})
              </span>
              {callHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm('¿Vaciar todo el historial de llamadas?')) {
                      onClearCallHistory();
                    }
                  }}
                  title="Vaciar historial"
                  className="text-[11px] font-bold text-red-600 hover:text-red-700 flex items-center gap-1 px-2 py-0.5 rounded-full hover:bg-red-50 cursor-pointer transition"
                >
                  <Trash2 className="w-3 h-3" /> Borrar
                </button>
              )}
            </div>

            {filteredCalls.length === 0 ? (
              <div className="text-xs text-gray-500 p-6 text-center space-y-2">
                <div className="w-12 h-12 mx-auto rounded-full bg-gradient-to-br from-sky-100 to-emerald-100 border border-white shadow-inner flex items-center justify-center text-[#0284c7]">
                  <Phone className="w-5 h-5" />
                </div>
                <p className="font-bold text-sky-950">Sin llamadas recientes</p>
                <p className="text-[11px] text-slate-500">
                  Tus llamadas de voz y videollamadas entrantes, salientes y perdidas aparecerán aquí.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {filteredCalls.map((entry) => {
                  const liveUser = otherUsers.find((u) => u.email === entry.contactEmail);
                  const currentStatus = liveUser?.status || 'offline';
                  const isMissed = entry.direction === 'missed';

                  return (
                    <div
                      key={entry.id}
                      className="flex items-center gap-2.5 p-2 rounded-2xl bg-white/90 hover:bg-sky-50/90 border border-sky-100/90 shadow-2xs transition"
                    >
                      <div className={`p-0.5 rounded-full border-2 shrink-0 ${STATUS_COLORS[currentStatus]}`}>
                        {renderAvatar(
                          { username: entry.contactName, avatar: liveUser?.avatar || entry.contactAvatar },
                          'w-9 h-9'
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className={`text-xs font-extrabold truncate ${isMissed ? 'text-red-600' : 'text-slate-800'}`}>
                            {entry.contactName}
                          </span>
                          {entry.withVideo && (
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-sky-100 text-[#0369a1]">
                              Vídeo
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 mt-0.5 text-[11px] text-slate-500">
                          {entry.direction === 'outgoing' ? (
                            <PhoneOutgoing className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
                          ) : entry.direction === 'incoming' ? (
                            <PhoneIncoming className="w-3.5 h-3.5 text-[#0ea5e9] shrink-0" />
                          ) : (
                            <PhoneMissed className="w-3.5 h-3.5 text-red-500 shrink-0" />
                          )}
                          <span className={`truncate ${isMissed ? 'text-red-500 font-semibold' : ''}`}>
                            {entry.direction === 'outgoing'
                              ? 'Saliente'
                              : entry.direction === 'incoming'
                              ? 'Entrante'
                              : 'Perdida'}{' '}
                            · {entry.timestamp}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onCallFromHistory(entry)}
                        title={entry.withVideo ? `Videollamar a ${entry.contactName}` : `Llamar a ${entry.contactName}`}
                        className="w-9 h-9 rounded-full bg-gradient-to-br from-[#0ea5e9] to-[#22c55e] text-white shadow-sm hover:brightness-110 active:scale-95 flex items-center justify-center shrink-0 cursor-pointer transition border border-white"
                      >
                        {entry.withVideo ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* PESTAÑA 1: CHATS */
          <div className="p-2.5 flex-1 min-h-0 overflow-y-auto space-y-2">
            {groups.length > 0 && (
              <div>
                <button type="button" onClick={() => setOpenFolders((f) => ({ ...f, groups: !f.groups }))} className="flex items-center gap-1 text-xs font-bold text-sky-900 mb-1 cursor-pointer">
                  {openFolders.groups ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  <span>Salas Grupales ({groups.length})</span>
                </button>
                {openFolders.groups && groups.map((g) => {
                  const roomUnread = unreadByChat[g.id] || 0;
                  return (
                    <div
                      key={g.id}
                      onClick={() => { setSelectedChannelId(null); setSelectedContact(null); setSelectedGroup(g); }}
                      className={`group w-full flex items-center gap-2 p-2 rounded-lg text-left mb-1 cursor-pointer transition ${selectedGroup?.id === g.id ? 'bg-sky-100 border border-sky-300' : 'hover:bg-sky-50'}`}
                    >
                      <div className="p-1.5 rounded-lg bg-gradient-to-br from-sky-500 to-emerald-500 text-white shadow-xs">
                        <MessageSquare className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-sky-950 truncate">{g.name}</div>
                        <div className="text-[11px] text-gray-500 truncate">{g.members.join(', ')}</div>
                      </div>
                      {roomUnread > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#0ea5e9] to-[#22c55e] text-white text-[10px] font-black shadow-xs shrink-0">
                          {roomUnread}
                        </span>
                      )}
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
                  );
                })}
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
                      <>
                        <p className="font-semibold text-sky-900 not-italic">No se encontró ningún contacto</p>
                        <p>Por privacidad, para encontrar a alguien que no esté en tu agenda escribe su <b>correo electrónico exacto</b> o su <b>número de teléfono completo</b>.</p>
                      </>
                    ) : (
                      <>
                        <p className="font-semibold text-sky-900 not-italic">Tu lista de contactos está vacía</p>
                        <p>Aquí aparecen tus contactos agendados en el móvil. Para añadir a alguien nuevo, escribe su correo electrónico o teléfono exacto en el buscador superior.</p>
                      </>
                    )}
                  </div>
                ) : (
                  filteredUsers.map((c) => {
                    const isBlocked = blockedUsers.includes(c.email);
                    const unreadCount = unreadByChat[c.email] || unreadByChat[c.id] || 0;
                    return (
                      <button
                        key={c.id}
                        onClick={() => {
                          saveContactToBook(c.email);
                          setSearchQuery('');
                          setSelectedChannelId(null);
                          setSelectedGroup(null);
                          setSelectedContact(c);
                        }}
                        className={`w-full flex items-center gap-2 p-1.5 rounded-lg text-left mb-1 cursor-pointer ${selectedContact?.id === c.id ? 'bg-sky-100 border border-sky-300' : 'hover:bg-sky-50'}`}
                      >
                        {!compactView && <div className={`p-0.5 rounded-full border-2 ${STATUS_COLORS[c.status]}`}>{renderAvatar(c, 'w-8 h-8')}</div>}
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
                              {isBlocked ? 'Contacto bloqueado' : (c.nowPlaying ? `🎵 ${c.nowPlaying}` : (c.subnick || formatPresenceHeader(c).label))}
                            </div>
                          )}
                        </div>
                        {unreadCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#0ea5e9] to-[#22c55e] text-white text-[10px] font-black shadow-xs shrink-0">
                            {unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })
                )
              )}
            </div>
          </div>
        )}
      </div>

      {/* Columna Derecha: Canal abierto, Conversación individual/grupal o Bienvenida */}
      <div className={`${activeTargetId ? 'flex' : 'hidden md:flex'} flex-1 h-full min-h-0 bg-white/95 backdrop-blur-md rounded-2xl md:rounded-xl shadow-xl border border-white/80 flex-col overflow-hidden relative`}>
        {activeWink && (
          <MsnWinkOverlay
            emoji={activeWink.emoji}
            name={activeWink.name}
            sender={activeWink.sender}
          />
        )}

        {selectedChannel ? (() => {
          const isChannelOwner = selectedChannel.ownerEmail === currentUser.email || selectedChannel.ownerEmail === 'sistema@kovio.app';
          const canPostInChannel = isChannelOwner || Boolean(selectedChannel.allowSubscribersPost && selectedChannel.followers.includes(currentUser.email));

          return (
            <>
              <div className="p-2.5 bg-gradient-to-r from-[#e0f2fe] via-[#f0f9ff] to-[#dcfce7] border-b border-sky-200 flex items-center justify-between gap-2 shrink-0 flex-wrap">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedChannelId(null)}
                    className="md:hidden p-1.5 rounded-lg bg-white border border-sky-200 text-sky-900 shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className={`w-10 h-10 rounded-full bg-gradient-to-br ${selectedChannel.gradient} text-white font-black text-base flex items-center justify-center shadow-sm shrink-0`}>
                    {selectedChannel.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="font-black text-sky-950 text-sm truncate">{selectedChannel.name}</h2>
                      <span className="text-[10px] font-bold px-2 py-0.2 rounded-full bg-emerald-100 text-emerald-800">
                        {selectedChannel.followers.length} {selectedChannel.followers.length === 1 ? 'seguidor' : 'seguidores'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 truncate">{selectedChannel.description}</p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {selectedChannel.ownerEmail === currentUser.email && (
                    <button
                      type="button"
                      onClick={() => onToggleChannelPosting(selectedChannel.id, !selectedChannel.allowSubscribersPost)}
                      title="Permitir o bloquear que tus seguidores escriban en este canal"
                      className={`px-3 py-1.5 rounded-full text-[11px] font-extrabold border cursor-pointer transition flex items-center gap-1 ${
                        selectedChannel.allowSubscribersPost
                          ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                          : 'bg-white text-slate-700 border-sky-200 hover:bg-sky-50'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>{selectedChannel.allowSubscribersPost ? 'Seguidores escriben: SÍ' : 'Seguidores escriben: NO'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onFollowChannel(selectedChannel.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold cursor-pointer transition shrink-0 ${
                      selectedChannel.followers.includes(currentUser.email)
                        ? 'bg-white text-emerald-700 border border-emerald-300 hover:bg-red-50 hover:text-red-600 hover:border-red-200'
                        : 'bg-gradient-to-r from-[#0284c7] to-[#22c55e] text-white shadow-sm'
                    }`}
                  >
                    {selectedChannel.followers.includes(currentUser.email) ? 'Siguiendo ✓' : '+ Seguir canal'}
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 p-4 overflow-y-auto space-y-3 bg-gradient-to-b from-[#f5fbff] to-white">
                <div className="mx-auto max-w-md px-3.5 py-2 rounded-2xl bg-sky-50 border border-sky-200/80 text-center">
                  <p className="text-[11px] text-sky-900 font-medium">
                    📢 Canal público creado por <b>{selectedChannel.ownerName}</b>.{' '}
                    {selectedChannel.allowSubscribersPost
                      ? 'Los seguidores tienen permiso para escribir en este canal.'
                      : 'Solo el creador puede publicar novedades aquí.'}
                  </p>
                </div>

                {selectedChannel.posts.map((post) => (
                  <div
                    key={post.id}
                    className="max-w-lg mx-auto bg-white rounded-2xl p-3.5 border border-sky-100 shadow-sm space-y-2"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-extrabold text-[#0284c7]">{post.authorName}</span>
                      <span className="text-slate-400">{post.timestamp}</span>
                    </div>
                    {post.mediaUrl && (
                      <img
                        src={post.mediaUrl}
                        alt="Publicación del canal"
                        className="w-full max-h-72 object-contain rounded-xl border border-sky-100 bg-slate-50"
                      />
                    )}
                    {post.text && (
                      <div className="text-sm text-slate-800 leading-relaxed">
                        <WhatsappEmojiText text={post.text} color="#1e293b" />
                      </div>
                    )}
                  </div>
                ))}
                <div ref={messagesEndRef} />
              </div>

              {canPostInChannel ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!channelPostText.trim()) return;
                    onPostChannel(selectedChannel.id, channelPostText.trim());
                    setChannelPostText('');
                  }}
                  className="p-2.5 bg-white border-t border-sky-200 flex items-center gap-2 shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => channelPhotoInputRef.current?.click()}
                    title="Publicar imagen en el canal"
                    className="p-2 rounded-full bg-sky-50 hover:bg-sky-100 text-[#0284c7] border border-sky-200 cursor-pointer shrink-0"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                  <input
                    ref={channelPhotoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onloadend = () => {
                        onPostChannel(selectedChannel.id, channelPostText.trim(), reader.result as string);
                        setChannelPostText('');
                      };
                      reader.readAsDataURL(file);
                      e.target.value = '';
                    }}
                  />
                  <input
                    type="text"
                    value={channelPostText}
                    onChange={(e) => setChannelPostText(e.target.value)}
                    placeholder={`Publicar novedad en ${selectedChannel.name}...`}
                    className="flex-1 min-w-0 px-3.5 py-2 text-sm border border-sky-300 rounded-full focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 msn-btn-glossy font-bold text-xs rounded-full flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" /> Publicar
                  </button>
                </form>
              ) : (
                <div className="p-2.5 bg-sky-50 border-t border-sky-100 text-center text-[11px] text-slate-500 shrink-0">
                  Solo el administrador (<b>{selectedChannel.ownerName}</b>) puede publicar novedades en este canal.
                </div>
              )}
            </>
          );
        })() : activeTargetId ? (
          <>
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
                ) : selectedContact && (() => {
                  const presence = formatPresenceHeader(selectedContact);
                  return (
                    <>
                      <div className={`p-0.5 rounded-full border-2 shrink-0 ${STATUS_COLORS[selectedContact.status]}`}>
                        {renderAvatar(selectedContact, 'w-9 h-9 md:w-11 md:h-11')}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <MsnStatusGem status={selectedContact.status} />
                          <h2 className="font-bold text-gray-800 text-sm truncate">{selectedContact.username}</h2>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] truncate">
                          {typingUser ? (
                            <span className="font-bold text-[#059669] animate-pulse">escribiendo...</span>
                          ) : (
                            <span className={`font-semibold flex items-center gap-1 ${presence.isOnline ? 'text-[#059669]' : 'text-slate-500'}`}>
                              {presence.isOnline && <span className="w-2 h-2 rounded-full bg-[#22c55e] inline-block shadow-[0_0_5px_#22c55e]" />}
                              {presence.label}
                            </span>
                          )}
                          {(selectedContact.nowPlaying || selectedContact.subnick) && (
                            <span className="text-slate-400 truncate hidden sm:inline">
                              · {selectedContact.nowPlaying ? `🎵 ${selectedContact.nowPlaying}` : selectedContact.subnick}
                            </span>
                          )}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              {selectedGroup && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const roomEmails = otherUsers
                        .filter((u) => selectedGroup.members.includes(u.username))
                        .map((u) => u.email);
                      onStartGroupCall(selectedGroup.name, roomEmails, false);
                    }}
                    title="Llamada grupal con los miembros de esta sala"
                    className="msn-btn-glossy px-2.5 py-1.5 rounded text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Phone className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Llamar grupo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const roomEmails = otherUsers
                        .filter((u) => selectedGroup.members.includes(u.username))
                        .map((u) => u.email);
                      onStartGroupCall(selectedGroup.name, roomEmails, true);
                    }}
                    title="Videollamada grupal con los miembros de esta sala"
                    className="msn-btn-glossy px-2.5 py-1.5 rounded text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Vídeo grupo</span>
                  </button>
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
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {selectedContact && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {!isSelectedContactBlocked && (
                    <>
                      <button
                        type="button"
                        onClick={() => onStartCall(false)}
                        title="Llamar"
                        className="msn-btn-glossy px-2.5 py-1.5 rounded text-xs font-bold text-sky-950 flex items-center gap-1 cursor-pointer"
                      >
                        <Phone className="w-3.5 h-3.5 text-emerald-600" /> <span className="hidden sm:inline">Llamar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onStartCall(true)}
                        title="Videollamada"
                        className="msn-btn-glossy px-2.5 py-1.5 rounded text-xs font-bold text-sky-950 flex items-center gap-1 cursor-pointer"
                      >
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

            <div
              onClick={() => openMsgMenuIdx !== null && setOpenMsgMenuIdx(null)}
              className="flex-1 min-h-0 flex overflow-hidden bg-white"
            >
              <div className="flex-1 min-h-0 p-3 md:p-4 overflow-y-auto space-y-3">
                {selectedContact && (
                  <div className="mx-auto max-w-md my-1 px-3.5 py-2 rounded-2xl bg-gradient-to-r from-[#fef9c3]/90 via-[#e0f2fe]/90 to-[#dcfce7]/90 border border-sky-200/80 shadow-xs text-center backdrop-blur-xs">
                    <p className="text-[11px] leading-snug text-slate-700 font-medium">
                      🔒 Los mensajes con <span className="font-bold text-sky-900">{selectedContact.username}</span> están cifrados de extremo a extremo. Nadie fuera de este chat, ni siquiera Kovio+, puede leerlos.
                    </p>
                  </div>
                )}

                {(messages[activeTargetId] || []).map((msg, i) => {
                  const isMine = msg.fromId === 'me';
                  const withinFiveMinutes = Boolean(
                    isMine &&
                    msg.text &&
                    !msg.mediaUrl &&
                    !msg.isDeletedForAll &&
                    msg.clientMsgId &&
                    msg.sentAtMs &&
                    Date.now() - msg.sentAtMs <= 5 * 60 * 1000
                  );

                  return (
                    <div key={msg.clientMsgId || `${msg.timestamp}-${i}`} className="text-sm group relative">
                      {msg.isSystem ? (
                        <div className="py-1 px-3 bg-amber-50 border border-amber-200 rounded text-amber-800 text-xs font-semibold text-center">
                          {msg.text}
                        </div>
                      ) : (
                        <div className="relative pr-6">
                          <div className="inline-flex items-center gap-1.5 flex-wrap">
                            <span className={`font-bold text-xs ${isMine ? 'text-sky-700' : 'text-emerald-700'}`}>
                              {msg.senderName} dice:
                            </span>
                            <span className="text-[10px] text-gray-400">{msg.timestamp}</span>

                            {msg.isEdited && !msg.isDeletedForAll && (
                              <span className="text-[10px] italic text-slate-400">(editado)</span>
                            )}

                            {isMine && !selectedGroup && msg.mediaType !== 'audio' && !msg.isDeletedForAll && (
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

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMsgMenuIdx((prev) => (prev === i ? null : i));
                              }}
                              title="Opciones del mensaje"
                              className="opacity-70 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 p-0.5 rounded-full hover:bg-sky-100 text-slate-400 hover:text-sky-700 transition cursor-pointer"
                            >
                              <MoreVertical className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {openMsgMenuIdx === i && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="mt-1 mb-1.5 inline-flex flex-col w-48 bg-white/95 backdrop-blur-md border border-sky-200 rounded-2xl shadow-xl py-1 z-30 text-xs overflow-hidden"
                            >
                              {withinFiveMinutes && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMsgMenuIdx(null);
                                    setEditingMessage({
                                      clientMsgId: msg.clientMsgId!,
                                      text: msg.text,
                                      sentAtMs: msg.sentAtMs
                                    });
                                    setInputText(msg.text);
                                  }}
                                  className="px-3 py-1.5 text-left hover:bg-sky-50 text-[#0284c7] font-bold flex items-center gap-2 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" /> Editar mensaje
                                </button>
                              )}

                              {isMine && !msg.isDeletedForAll && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMsgMenuIdx(null);
                                    onDeleteMessage(activeTargetId, i, msg.clientMsgId, 'everyone');
                                  }}
                                  className="px-3 py-1.5 text-left hover:bg-red-50 text-red-600 font-bold flex items-center gap-2 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" /> Eliminar para todos
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMsgMenuIdx(null);
                                  onDeleteMessage(activeTargetId, i, msg.clientMsgId, 'me');
                                }}
                                className="px-3 py-1.5 text-left hover:bg-slate-100 text-slate-600 font-semibold flex items-center gap-2 cursor-pointer border-t border-slate-100"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-slate-400" /> Eliminar para mí
                              </button>
                            </div>
                          )}

                          {msg.isDeletedForAll ? (
                            <p className="ml-2 mt-0.5 text-xs italic text-slate-400">{msg.text}</p>
                          ) : (
                            <>
                              {msg.text && <WhatsappEmojiText text={msg.text} color={msg.color} />}

                              {msg.mediaUrl && (msg.mediaType === 'image' || msg.mediaType === 'drawing') && (
                                <img
                                  src={msg.mediaUrl}
                                  alt="Adjunto"
                                  className="mt-1 ml-2 max-w-xs max-h-48 rounded-lg border border-sky-200 shadow-sm bg-white"
                                />
                              )}

                              {msg.mediaUrl && msg.mediaType === 'audio' && (
                                <KovioAudioBubble
                                  msg={msg}
                                  socket={socket}
                                  selectedContact={selectedContact}
                                />
                              )}

                              {msg.mediaUrl && msg.mediaType === 'video' && (
                                <video
                                  controls
                                  playsInline
                                  src={msg.mediaUrl}
                                  className="mt-1.5 ml-2 max-w-xs sm:max-w-sm max-h-64 rounded-xl border border-sky-200 shadow-md bg-black"
                                />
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
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                {selectedContact && !isSelectedContactBlocked && typingUser && (
                  <p className="text-xs text-gray-400 italic">{typingUser} está escribiendo...</p>
                )}
                <div ref={messagesEndRef} />
              </div>

              {selectedContact && (
                <div className="hidden lg:flex w-32 bg-gradient-to-b from-sky-50/80 to-white border-l border-sky-100 p-3 flex-col justify-between items-center">
                  <div className="flex flex-col items-center gap-1">
                    <div className={`p-1 rounded-full border-2 ${STATUS_COLORS[selectedContact.status]}`}>
                      {renderAvatar(selectedContact, 'w-20 h-20')}
                    </div>
                    <span className="text-[11px] font-semibold text-gray-600 truncate max-w-[100px]">{selectedContact.username}</span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <div className={`p-1 rounded-full border-2 ${STATUS_COLORS[currentUser.status]}`}>
                      {renderAvatar(currentUser, 'w-20 h-20')}
                    </div>
                    <span className="text-[11px] font-semibold text-sky-800 truncate max-w-[100px]">{currentUser.username}</span>
                  </div>
                </div>
              )}
            </div>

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

                <div className="shrink-0 relative z-30 border-t border-sky-100 bg-sky-50/60">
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

                {editingMessage && (
                  <div className="px-3 py-1.5 bg-sky-100/90 border-t border-sky-200 flex items-center justify-between text-xs shrink-0">
                    <div className="min-w-0 flex items-center gap-1.5 text-[#0369a1]">
                      <Pencil className="w-3.5 h-3.5 shrink-0" />
                      <span className="font-bold truncate">Editando mensaje:</span>
                      <span className="text-slate-600 truncate">{editingMessage.text}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMessage(null);
                        setInputText('');
                      }}
                      className="p-1 text-slate-500 hover:text-red-600 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!inputText.trim()) return;

                    if (editingMessage) {
                      if (editingMessage.sentAtMs && Date.now() - editingMessage.sentAtMs > 5 * 60 * 1000) {
                        alert('Ya han pasado más de 5 minutos; este mensaje ya no se puede editar.');
                        setEditingMessage(null);
                        setInputText('');
                        return;
                      }
                      onEditMessage(activeTargetId, editingMessage.clientMsgId, inputText, editingMessage.sentAtMs);
                      setEditingMessage(null);
                      setInputText('');
                      return;
                    }

                    onSendMessage({ text: inputText, color: textColor });
                    setInputText('');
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

                      if (!editingMessage && inputText === '' && isSingleEmoji) {
                        onSendMessage({ text: trimmed, color: textColor });
                        setInputText('');
                        if (selectedContact) onTyping(false);
                        return;
                      }

                      setInputText(val);
                      if (selectedContact) onTyping(val.length > 0);
                    }}
                    style={{ color: textColor }}
                    placeholder={editingMessage ? 'Edita tu mensaje...' : 'Escribe un mensaje...'}
                    className="flex-1 min-w-0 px-3 py-2 text-sm border border-sky-300 rounded-full md:rounded-lg focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 msn-btn-glossy text-sky-950 font-bold text-sm rounded-full md:rounded-lg flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {editingMessage ? (
                      <>
                        <Check className="w-4 h-4" /> <span>Guardar</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" /> <span>Enviar</span>
                      </>
                    )}
                  </button>
                </form>
              </>
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-gray-400 p-6">
            <KovioLogo isConnected={currentUser.status !== 'offline'} />
            <h2 className="text-2xl font-black tracking-tight bg-gradient-to-r from-[#0284c7] via-[#0ea5e9] to-[#22c55e] bg-clip-text text-transparent mt-3">
              Kovio<sup className="text-sm text-[#22c55e] font-black ml-0.5">+</sup>
            </h2>
            <p className="font-semibold text-sky-900 mt-1">Selecciona un contacto o busca uno nuevo</p>
            <p className="text-xs text-gray-500 mt-1 text-center max-w-xs">
              Para agregar un contacto nuevo, escribe su correo electrónico o teléfono exacto en el buscador superior.
            </p>
          </div>
        )}
      </div>

      {/* =====================================================================
          MODAL DE CUENTA, SEGURIDAD Y ELIMINACIÓN PERMANENTE DE CUENTA (⚙️ Cuenta)
         ===================================================================== */}
      {showAccountModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="w-full max-w-md bg-gradient-to-b from-white via-[#f5fbff] to-[#e6f7ff] border-2 border-white rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
            <div className="p-4 bg-gradient-to-r from-[#0284c7] via-[#0ea5e9] to-[#22c55e] text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Settings className="w-5 h-5" />
                <h3 className="font-black text-base">Mi Cuenta · Kovio+</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAccountModal(false)}
                className="p-1 rounded-full bg-white/20 hover:bg-white/30 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 overflow-y-auto">
              {/* Tarjeta resumen de perfil */}
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-white border border-sky-100 shadow-2xs">
                <div className={`p-0.5 rounded-full border-2 shrink-0 ${STATUS_COLORS[currentUser.status]}`}>
                  {renderAvatar(currentUser, 'w-14 h-14')}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-black text-sky-950 truncate">{currentUser.username}</p>
                  <p className="text-xs font-medium text-slate-500 truncate">{currentUser.email}</p>
                  <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                    <ShieldCheck className="w-3 h-3" /> Cifrado E2EE Activo
                  </span>
                </div>
              </div>

              {/* Información de privacidad de búsqueda */}
              <div className="p-3 rounded-2xl bg-sky-50/90 border border-sky-200/80 text-xs text-sky-950 space-y-1">
                <p className="font-extrabold flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#0284c7]" /> Privacidad de búsqueda protegida
                </p>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Tu cuenta no aparece en búsquedas públicas por nombre. Solo las personas que tengan tu correo electrónico o número de teléfono exacto (o te tengan en su agenda) pueden encontrarte.
                </p>
              </div>

              {/* Zona de Peligro: Eliminar cuenta permanentemente */}
              <div className="p-3.5 rounded-2xl bg-red-50/90 border border-red-200 space-y-2.5">
                <div className="flex items-center gap-2 text-red-700">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <h4 className="text-xs font-black uppercase tracking-wide">Eliminar cuenta permanentemente</h4>
                </div>
                <p className="text-[11px] text-red-900/85 leading-relaxed">
                  Esta acción borrará de forma irreversible tu cuenta <b>{currentUser.email}</b>, tus mensajes almacenados, tus estados y tus canales creados.
                </p>
                <div className="space-y-1.5 pt-1">
                  <label className="text-[11px] font-bold text-red-800 block">
                    Escribe <b>ELIMINAR</b> para confirmar:
                  </label>
                  <input
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="ELIMINAR"
                    className="w-full px-3 py-2 text-xs font-bold tracking-wider text-red-900 bg-white border border-red-300 rounded-xl focus:outline-none focus:border-red-500"
                  />
                </div>
                <button
                  type="button"
                  disabled={deleteConfirmText.trim().toUpperCase() !== 'ELIMINAR' || isDeletingAccount}
                  onClick={() => {
                    if (deleteConfirmText.trim().toUpperCase() !== 'ELIMINAR') return;
                    setIsDeletingAccount(true);
                    const cleanEmail = currentUser.email;
                    socket?.emit('user:delete_account');

                    setTimeout(() => {
                      localStorage.removeItem('kovio_session_data');
                      localStorage.removeItem(`kovio_call_history_${cleanEmail}`);
                      localStorage.removeItem(`kovio_unread_chats_${cleanEmail}`);
                      localStorage.removeItem(`kovio_unseen_missed_${cleanEmail}`);
                      localStorage.removeItem(`kovio_story_privacy_${cleanEmail}`);
                      window.location.reload();
                    }, 700);
                  }}
                  className="w-full py-2.5 rounded-full font-extrabold text-xs text-white bg-red-600 hover:bg-red-700 disabled:opacity-45 shadow-md cursor-pointer transition flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isDeletingAccount ? 'Eliminando cuenta...' : 'Eliminar mi cuenta para siempre'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PARA INICIAR LLAMADA O VIDEOLLAMADA GRUPAL */}
      {showGroupCallModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="w-full max-w-sm bg-gradient-to-b from-white via-[#f5fbff] to-[#e6f7ff] border-2 border-white rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]">
            <div className="p-4 bg-gradient-to-r from-[#0284c7] via-[#0ea5e9] to-[#22c55e] text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5" />
                <h3 className="font-black text-base">Llamada Grupal Kovio+</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGroupCallModal(false)}
                className="p-1 rounded-full bg-white/20 hover:bg-white/30 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 flex-1 overflow-y-auto">
              <div>
                <label className="text-xs font-bold text-sky-950 block mb-1">Nombre de la llamada (opcional)</label>
                <input
                  type="text"
                  maxLength={36}
                  placeholder={`Llamada de ${currentUser.username}`}
                  value={groupCallTitle}
                  onChange={(e) => setGroupCallTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-sky-200 rounded-xl focus:outline-none focus:border-sky-400"
                />
              </div>

              <div className="flex items-center justify-between bg-white border border-sky-200 rounded-xl px-3 py-2">
                <span className="text-xs font-bold text-sky-950 flex items-center gap-1.5">
                  <Video className="w-4 h-4 text-[#0284c7]" /> Incluir cámara (Videollamada)
                </span>
                <input
                  type="checkbox"
                  checked={groupCallWithVideo}
                  onChange={(e) => setGroupCallWithVideo(e.target.checked)}
                  className="w-4 h-4 rounded text-[#22c55e] cursor-pointer"
                />
              </div>

              <div>
                <p className="text-xs font-bold text-sky-950 mb-1.5">
                  Selecciona participantes ({selectedCallEmails.length}):
                </p>
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {agendaUsers.map((contact) => {
                    const checked = selectedCallEmails.includes(contact.email);
                    return (
                      <button
                        key={contact.email}
                        type="button"
                        onClick={() =>
                          setSelectedCallEmails((prev) =>
                            checked ? prev.filter((em) => em !== contact.email) : [...prev, contact.email]
                          )
                        }
                        className={`w-full flex items-center gap-2.5 p-2 rounded-2xl border text-left transition cursor-pointer ${
                          checked ? 'bg-emerald-50 border-emerald-400' : 'bg-white border-sky-100 hover:bg-sky-50'
                        }`}
                      >
                        {renderAvatar(contact, 'w-8 h-8')}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-extrabold text-slate-800 truncate">{contact.username}</p>
                          <p className="text-[10px] text-slate-400 truncate">{STATUS_LABELS[contact.status]}</p>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center border-2 ${
                            checked ? 'bg-[#22c55e] border-[#22c55e] text-white' : 'border-slate-300 bg-white'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3 stroke-[3]" />}
                        </span>
                      </button>
                    );
                  })}
                  {agendaUsers.length === 0 && (
                    <p className="text-xs text-slate-500 text-center py-4">
                      No tienes contactos en tu lista para invitar.
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={selectedCallEmails.length === 0}
                onClick={() => {
                  const title = groupCallTitle.trim() || `Llamada grupal de ${currentUser.username}`;
                  onStartGroupCall(title, selectedCallEmails, groupCallWithVideo);
                  setShowGroupCallModal(false);
                }}
                className="w-full py-2.5 rounded-full font-bold text-xs text-white bg-gradient-to-r from-[#0284c7] to-[#22c55e] disabled:opacity-50 shadow-md cursor-pointer flex items-center justify-center gap-1.5"
              >
                {groupCallWithVideo ? <Video className="w-4 h-4" /> : <PhoneCall className="w-4 h-4" />}
                <span>Iniciar llamada grupal ({selectedCallEmails.length})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CREAR CANAL REAL EN KOVIO+ */}
      {showCreateChannelModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newChannelName.trim()) return;
              onCreateChannel(newChannelName.trim(), newChannelDesc.trim(), newChannelAllowPosts);
              setNewChannelName('');
              setNewChannelDesc('');
              setNewChannelAllowPosts(false);
              setShowCreateChannelModal(false);
            }}
            className="w-full max-w-sm bg-gradient-to-b from-white via-[#f5fbff] to-[#e6f7ff] border-2 border-white rounded-3xl shadow-2xl overflow-hidden"
          >
            <div className="p-4 bg-gradient-to-r from-[#0284c7] via-[#0ea5e9] to-[#22c55e] text-white flex items-center justify-between">
              <h3 className="font-black text-base">Crear canal en Kovio+</h3>
              <button
                type="button"
                onClick={() => setShowCreateChannelModal(false)}
                className="p-1 rounded-full bg-white/20 hover:bg-white/30 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="text-xs font-bold text-sky-950 block mb-1">Nombre del canal</label>
                <input
                  type="text"
                  required
                  maxLength={42}
                  placeholder="Ej. Noticias Gaming, Música Chill..."
                  value={newChannelName}
                  onChange={(e) => setNewChannelName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-sky-200 rounded-xl focus:outline-none focus:border-sky-400"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-sky-950 block mb-1">Descripción</label>
                <textarea
                  rows={3}
                  maxLength={140}
                  placeholder="¿De qué trata tu canal?"
                  value={newChannelDesc}
                  onChange={(e) => setNewChannelDesc(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-sky-200 rounded-xl focus:outline-none focus:border-sky-400 resize-none"
                />
              </div>
              <label className="flex items-center justify-between bg-white border border-sky-200 rounded-xl px-3 py-2.5 cursor-pointer select-none">
                <div className="pr-2">
                  <p className="text-xs font-extrabold text-sky-950">Permitir que los seguidores escriban</p>
                  <p className="text-[10px] text-slate-500">Si lo desactivas, solo tú podrás publicar mensajes en el canal</p>
                </div>
                <input
                  type="checkbox"
                  checked={newChannelAllowPosts}
                  onChange={(e) => setNewChannelAllowPosts(e.target.checked)}
                  className="w-4 h-4 rounded text-[#22c55e] cursor-pointer shrink-0"
                />
              </label>
              <button
                type="submit"
                className="w-full py-2.5 rounded-full font-bold text-xs text-white bg-gradient-to-r from-[#0284c7] to-[#22c55e] shadow-md cursor-pointer"
              >
                Crear canal ahora
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL DE PRIVACIDAD DE ESTADOS (CANDADO 🔒) */}
      {showStoryPrivacyModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="w-full max-w-md bg-gradient-to-b from-white via-[#f5fbff] to-[#e6f7ff] border-2 border-white rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]">
            <div className="p-4 bg-gradient-to-r from-[#0284c7] via-[#0ea5e9] to-[#22c55e] text-white flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (editingPrivacyList) {
                    setEditingPrivacyList(null);
                    setPrivacySearch('');
                  } else {
                    setShowStoryPrivacyModal(false);
                  }
                }}
                className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0 flex-1">
                <h3 className="font-black text-base tracking-tight">
                  {editingPrivacyList === 'except'
                    ? 'Ocultar estado a...'
                    : editingPrivacyList === 'only'
                    ? 'Compartir estado solo con...'
                    : editingPrivacyList === 'close_friends'
                    ? 'Mejores amigos 💜'
                    : 'Privacidad de estados'}
                </h3>
                <p className="text-[11px] text-white/85">
                  {editingPrivacyList
                    ? 'Selecciona los contactos de tu lista'
                    : 'Público que puede ver mi estado'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingPrivacyList(null);
                  setShowStoryPrivacyModal(false);
                }}
                className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editingPrivacyList ? (
              <div className="p-4 flex-1 min-h-0 flex flex-col space-y-3 overflow-hidden">
                <div className="flex items-center gap-2 bg-white border border-sky-200 rounded-xl px-3 py-1.5">
                  <Search className="w-4 h-4 text-sky-500" />
                  <input
                    type="text"
                    value={privacySearch}
                    onChange={(e) => setPrivacySearch(e.target.value)}
                    placeholder="Buscar contacto..."
                    className="w-full text-xs bg-transparent focus:outline-none"
                  />
                </div>

                <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                  {agendaUsers
                    .filter((u) => !privacySearch.trim() || u.username.toLowerCase().includes(privacySearch.trim().toLowerCase()))
                    .map((contact) => {
                      const targetList =
                        editingPrivacyList === 'except'
                          ? storyPrivacy.excludedEmails
                          : editingPrivacyList === 'only'
                          ? storyPrivacy.includedEmails
                          : storyPrivacy.closeFriendsEmails;

                      const isChecked = targetList.includes(contact.email);

                      const togglePerson = () => {
                        const updatedList = isChecked
                          ? targetList.filter((em) => em !== contact.email)
                          : [...targetList, contact.email];

                        if (editingPrivacyList === 'except') {
                          onUpdateStoryPrivacy({ ...storyPrivacy, mode: 'except', excludedEmails: updatedList });
                        } else if (editingPrivacyList === 'only') {
                          onUpdateStoryPrivacy({ ...storyPrivacy, mode: 'only', includedEmails: updatedList });
                        } else {
                          onUpdateStoryPrivacy({ ...storyPrivacy, mode: 'close_friends', closeFriendsEmails: updatedList });
                        }
                      };

                      return (
                        <button
                          key={contact.email}
                          type="button"
                          onClick={togglePerson}
                          className={`w-full flex items-center gap-3 p-2.5 rounded-2xl border text-left transition cursor-pointer ${
                            isChecked
                              ? 'bg-sky-50 border-sky-300 shadow-2xs'
                              : 'bg-white/90 border-sky-100 hover:bg-sky-50/50'
                          }`}
                        >
                          {renderAvatar(contact, 'w-9 h-9')}
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-extrabold text-slate-800 truncate">{contact.username}</p>
                            <p className="text-[10px] text-slate-400 truncate">{contact.email}</p>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center border-2 transition ${
                              isChecked
                                ? editingPrivacyList === 'except'
                                  ? 'bg-red-500 border-red-500 text-white'
                                  : editingPrivacyList === 'close_friends'
                                  ? 'bg-purple-600 border-purple-600 text-white'
                                  : 'bg-[#22c55e] border-[#22c55e] text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                          </span>
                        </button>
                      );
                    })}

                  {agendaUsers.length === 0 && (
                    <p className="text-xs text-slate-500 text-center py-6">
                      Aún no tienes contactos guardados en tu lista.
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setEditingPrivacyList(null);
                    setPrivacySearch('');
                  }}
                  className="w-full py-2.5 rounded-full font-bold text-xs text-white bg-gradient-to-r from-[#0284c7] to-[#22c55e] shadow-md cursor-pointer"
                >
                  Listo
                </button>
              </div>
            ) : (
              <div className="p-4 space-y-2.5 overflow-y-auto">
                <p className="text-xs font-bold text-sky-900 px-1">Público que puede ver mi estado</p>

                <div
                  onClick={() => onUpdateStoryPrivacy({ ...storyPrivacy, mode: 'contacts' })}
                  className={`flex items-center gap-3 p-3 rounded-2xl border cursor-pointer transition ${
                    storyPrivacy.mode === 'contacts'
                      ? 'bg-white border-sky-400 shadow-sm'
                      : 'bg-white/75 border-sky-100 hover:bg-white'
                  }`}
                >
                  <div className="w-10 h-10 rounded-full bg-sky-100 text-[#0284c7] flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-slate-800">Mis contactos</p>
                    <p className="text-[11px] text-slate-500">Todos los contactos de tu agenda</p>
                  </div>
                  <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${storyPrivacy.mode === 'contacts' ? 'border-[#22c55e]' : 'border-slate-300'}`}>
                    {storyPrivacy.mode === 'contacts' && <span className="w-2.5 h-2.5 rounded-full bg-[#22c55e]" />}
                  </span>
                </div>

                <div
                  onClick={() => onUpdateStoryPrivacy({ ...storyPrivacy, mode: 'except' })}
                  className={`flex items-center gap-3 p-3 rounded-2xl border cursor-pointer transition ${
                    storyPrivacy.mode === 'except'
                      ? 'bg-white border-sky-400 shadow-sm'
                      : 'bg-white/75 border-sky-100 hover:bg-white'
                  }`}
                >
                  <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                    <UserX className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-slate-800">Mis contactos, excepto...</p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingPrivacyList('except');
                      }}
                      className="text-[11px] font-bold text-[#059669] hover:underline cursor-pointer mt-0.5"
                    >
                      {storyPrivacy.excludedEmails.length} excluidos · Editar &gt;
                    </button>
                  </div>
                  <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${storyPrivacy.mode === 'except' ? 'border-[#22c55e]' : 'border-slate-300'}`}>
                    {storyPrivacy.mode === 'except' && <span className="w-2.5 h-2.5 rounded-full bg-[#22c55e]" />}
                  </span>
                </div>

                <div
                  onClick={() => onUpdateStoryPrivacy({ ...storyPrivacy, mode: 'only' })}
                  className={`flex items-center gap-3 p-3 rounded-2xl border cursor-pointer transition ${
                    storyPrivacy.mode === 'only'
                      ? 'bg-white border-sky-400 shadow-sm'
                      : 'bg-white/75 border-sky-100 hover:bg-white'
                  }`}
                >
                  <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-slate-800">Solo compartir con...</p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingPrivacyList('only');
                      }}
                      className="text-[11px] font-bold text-[#059669] hover:underline cursor-pointer mt-0.5"
                    >
                      {storyPrivacy.includedEmails.length} {storyPrivacy.includedEmails.length === 1 ? 'incluido' : 'incluidos'} · Editar &gt;
                    </button>
                  </div>
                  <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${storyPrivacy.mode === 'only' ? 'border-[#22c55e]' : 'border-slate-300'}`}>
                    {storyPrivacy.mode === 'only' && <span className="w-2.5 h-2.5 rounded-full bg-[#22c55e]" />}
                  </span>
                </div>

                <div
                  onClick={() => onUpdateStoryPrivacy({ ...storyPrivacy, mode: 'close_friends' })}
                  className={`flex items-center gap-3 p-3 rounded-2xl border cursor-pointer transition ${
                    storyPrivacy.mode === 'close_friends'
                      ? 'bg-white border-purple-400 shadow-sm'
                      : 'bg-white/75 border-sky-100 hover:bg-white'
                  }`}
                >
                  <div className="w-10 h-10 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center shrink-0">
                    <Heart className="w-5 h-5 fill-purple-500 text-purple-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-slate-800">Mejores amigos</p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingPrivacyList('close_friends');
                      }}
                      className="text-[11px] font-bold text-[#059669] hover:underline cursor-pointer mt-0.5"
                    >
                      {storyPrivacy.closeFriendsEmails.length > 0
                        ? `${storyPrivacy.closeFriendsEmails.length} incluidos · Editar >`
                        : 'Incluir personas >'}
                    </button>
                  </div>
                  <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${storyPrivacy.mode === 'close_friends' ? 'border-[#22c55e]' : 'border-slate-300'}`}>
                    {storyPrivacy.mode === 'close_friends' && <span className="w-2.5 h-2.5 rounded-full bg-[#22c55e]" />}
                  </span>
                </div>

                <p className="text-[10px] text-slate-500 text-center pt-1">
                  Los cambios se sincronizan al instante con todos tus dispositivos.
                </p>

                <button
                  type="button"
                  onClick={() => setShowStoryPrivacyModal(false)}
                  className="w-full py-2.5 rounded-full font-bold text-xs text-white bg-gradient-to-r from-[#0284c7] to-[#22c55e] shadow-md cursor-pointer"
                >
                  Guardar privacidad
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {showGroupModal && (
        <CreateGroupModal
          contacts={agendaUsers}
          onCreate={onCreateGroup}
          onClose={() => setShowGroupModal(false)}
        />
      )}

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
