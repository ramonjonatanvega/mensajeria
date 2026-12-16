import React, { useState, useEffect, useRef } from 'react';
import { Plus, X, Image as ImageIcon, Type, Send, Palette } from 'lucide-react';
import { MsnAvatar } from './MsnAvatar';
import { WhatsappEmojiText } from './WhatsappEmojiText';

export interface MsnStory {
  id: number;
  user_email: string;
  username: string;
  avatar: string;
  media_url: string | null;
  caption: string;
  bg_color: string;
  created_at: number;
}

interface MsnStoriesBarProps {
  currentUser: { username: string; email: string; avatar: string };
  stories: MsnStory[];
  onCreateStory: (data: { mediaUrl?: string; caption?: string; bgColor?: string }) => void;
  hideStrip?: boolean;
  externalCreatorMode?: 'text' | 'image' | null;
  externalViewEmail?: string | null;
  onExternalHandled?: () => void;
}

const STORY_BACKGROUNDS = [
  'linear-gradient(135deg, #0284c7 0%, #10b981 100%)',
  'linear-gradient(135deg, #e11d48 0%, #f59e0b 100%)',
  'linear-gradient(135deg, #7c3aed 0%, #2563eb 100%)',
  'linear-gradient(135deg, #0f172a 0%, #0369a1 100%)',
  'linear-gradient(135deg, #059669 0%, #84cc16 100%)'
];

export function MsnStoriesBar({
  currentUser,
  stories,
  onCreateStory,
  hideStrip = false,
  externalCreatorMode,
  externalViewEmail,
  onExternalHandled
}: MsnStoriesBarProps) {
  const [showCreator, setShowCreator] = useState(false);
  const [creatorMode, setCreatorMode] = useState<'text' | 'image'>('text');
  const [caption, setCaption] = useState('');
  const [mediaUrl, setMediaUrl] = useState<string | undefined>(undefined);
  const [bgIndex, setBgIndex] = useState(0);

  // Estado del visor a pantalla completa
  const [viewingUserStories, setViewingUserStories] = useState<MsnStory[] | null>(null);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Agrupar historias por usuario
  const groupedByUser = stories.reduce<Record<string, MsnStory[]>>((acc, s) => {
    const key = s.user_email.toLowerCase();
    if (!acc[key]) acc[key] = [];
    acc[key].push(s);
    return acc;
  }, {});

  const userEmails = Object.keys(groupedByUser);

  // Abre el creador de estados cuando se pulsa desde la pestaña "Novedades"
  useEffect(() => {
    if (externalCreatorMode) {
      setCreatorMode(externalCreatorMode);
      setMediaUrl(undefined);
      setShowCreator(true);
      if (externalCreatorMode === 'image') {
        setTimeout(() => fileInputRef.current?.click(), 80);
      }
      onExternalHandled?.();
    }
  }, [externalCreatorMode, onExternalHandled]);

  // Abre el visor de historias a pantalla completa cuando se selecciona un contacto en "Novedades"
  useEffect(() => {
    if (externalViewEmail) {
      const targetList = groupedByUser[externalViewEmail.toLowerCase()];
      if (targetList && targetList.length > 0) {
        setViewingUserStories(targetList);
        setCurrentSlideIndex(0);
      }
      onExternalHandled?.();
    }
  }, [externalViewEmail, groupedByUser, onExternalHandled]);

  // Temporizador automático de avance por cada historia en el visor
  useEffect(() => {
    if (!viewingUserStories) return;
    setProgress(0);
    const interval = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          if (currentSlideIndex < viewingUserStories.length - 1) {
            setCurrentSlideIndex((i) => i + 1);
            return 0;
          } else {
            setViewingUserStories(null);
            return 0;
          }
        }
        return prev + (100 / 300);
      });
    }, 100);
    return () => clearInterval(interval);
  }, [viewingUserStories, currentSlideIndex]);

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      setMediaUrl(reader.result as string);
      setCreatorMode('image');
      setShowCreator(true);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!caption.trim() && !mediaUrl) return;
    onCreateStory({
      mediaUrl,
      caption: caption.trim(),
      bgColor: STORY_BACKGROUNDS[bgIndex]
    });
    setCaption('');
    setMediaUrl(undefined);
    setShowCreator(false);
  };

  const renderMiniAvatar = (user: { username: string; avatar: string }) =>
    user.avatar?.startsWith('data:image') || user.avatar?.startsWith('http') ? (
      <img src={user.avatar} alt={user.username} className="w-11 h-11 rounded-full object-cover" />
    ) : (
      <MsnAvatar name={user.username} className="w-11 h-11 rounded-full" />
    );

  const activeStory = viewingUserStories ? viewingUserStories[currentSlideIndex] : null;

  return (
    <>
      {/* Barra horizontal superior (oculta cuando se usa la pestaña Novedades) */}
      {!hideStrip && (
        <div className="px-2.5 py-2 bg-gradient-to-r from-sky-50 to-white border-b border-sky-200 flex items-center gap-3 overflow-x-auto shrink-0">
          <div className="flex flex-col items-center shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const mine = groupedByUser[currentUser.email.toLowerCase()];
                  if (mine && mine.length > 0) {
                    setViewingUserStories(mine);
                    setCurrentSlideIndex(0);
                  } else {
                    setCreatorMode('text');
                    setMediaUrl(undefined);
                    setShowCreator(true);
                  }
                }}
                className={`p-0.5 rounded-full cursor-pointer ${
                  groupedByUser[currentUser.email.toLowerCase()]
                    ? 'bg-gradient-to-tr from-[#55c828] to-[#1c95d6]'
                    : 'border border-sky-300'
                }`}
              >
                <div className="bg-white p-0.5 rounded-full">{renderMiniAvatar(currentUser)}</div>
              </button>
              <button
                type="button"
                onClick={() => { setCreatorMode('text'); setMediaUrl(undefined); setShowCreator(true); }}
                title="Añadir nuevo estado"
                className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#55c828] text-white border-2 border-white flex items-center justify-center shadow cursor-pointer"
              >
                <Plus className="w-3 h-3 stroke-[3]" />
              </button>
            </div>
            <span className="text-[10px] font-semibold text-sky-950 mt-1 max-w-[54px] truncate">Mi estado</span>
          </div>

          {userEmails
            .filter((em) => em !== currentUser.email.toLowerCase())
            .map((email) => {
              const list = groupedByUser[email];
              const first = list[0];
              return (
                <button
                  key={email}
                  type="button"
                  onClick={() => { setViewingUserStories(list); setCurrentSlideIndex(0); }}
                  className="flex flex-col items-center shrink-0 cursor-pointer group"
                >
                  <div className="p-0.5 rounded-full bg-gradient-to-tr from-[#55c828] via-emerald-400 to-[#1c95d6] group-hover:scale-105 transition-transform">
                    <div className="bg-white p-0.5 rounded-full">
                      {renderMiniAvatar({ username: first.username, avatar: first.avatar })}
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold text-gray-800 mt-1 max-w-[56px] truncate">
                    {first.username}
                  </span>
                </button>
              );
            })}
        </div>
      )}

      {/* MODAL CREADOR DE ESTADOS (TEXTO O FOTO) */}
      {showCreator && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3">
          <form
            onSubmit={handlePublish}
            style={{ background: creatorMode === 'text' ? STORY_BACKGROUNDS[bgIndex] : '#0f172a' }}
            className="relative w-full max-w-sm h-[520px] rounded-2xl shadow-2xl border-2 border-white/40 flex flex-col justify-between overflow-hidden p-4 text-white"
          >
            <div className="flex items-center justify-between z-10">
              <button type="button" onClick={() => setShowCreator(false)} className="p-1.5 bg-black/30 rounded-full hover:bg-black/50 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
              <div className="flex gap-2">
                {creatorMode === 'text' && (
                  <button
                    type="button"
                    onClick={() => setBgIndex((i) => (i + 1) % STORY_BACKGROUNDS.length)}
                    title="Cambiar fondo"
                    className="p-1.5 bg-black/30 rounded-full hover:bg-black/50 cursor-pointer"
                  >
                    <Palette className="w-5 h-5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Subir foto"
                  className="p-1.5 bg-black/30 rounded-full hover:bg-black/50 cursor-pointer"
                >
                  <ImageIcon className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => { setCreatorMode('text'); setMediaUrl(undefined); }}
                  title="Estado de texto"
                  className="p-1.5 bg-black/30 rounded-full hover:bg-black/50 cursor-pointer"
                >
                  <Type className="w-5 h-5" />
                </button>
                <input ref={fileInputRef} type="file" accept="image/*" onChange={handleImagePick} className="hidden" />
              </div>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center my-2 overflow-hidden">
              {mediaUrl ? (
                <img src={mediaUrl} alt="Vista previa" className="max-h-72 rounded-xl object-contain shadow-lg" />
              ) : (
                <textarea
                  rows={4}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Escribe un estado..."
                  className="w-full bg-transparent text-center text-2xl font-bold placeholder-white/60 focus:outline-none resize-none"
                />
              )}
            </div>

            <div className="flex items-center gap-2 z-10">
              {mediaUrl && (
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Añade un comentario a la foto..."
                  className="flex-1 px-3 py-2 rounded-full bg-black/40 text-sm text-white placeholder-white/70 border border-white/30 focus:outline-none"
                />
              )}
              <button
                type="submit"
                className="ml-auto px-4 py-2.5 rounded-full bg-[#55c828] hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-lg cursor-pointer"
              >
                <Send className="w-4 h-4" /> Publicar Estado
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VISOR A PANTALLA COMPLETA ESTILO WHATSAPP */}
      {viewingUserStories && activeStory && (
        <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-2 sm:p-4">
          <div
            style={{ background: activeStory.media_url ? '#090d16' : activeStory.bg_color }}
            className="relative w-full max-w-sm h-[85dvh] max-h-[640px] rounded-2xl overflow-hidden shadow-2xl border border-white/20 flex flex-col justify-between text-white"
          >
            {/* Barras de progreso superiores */}
            <div className="p-3 z-20 bg-gradient-to-b from-black/60 to-transparent">
              <div className="flex gap-1 mb-2.5">
                {viewingUserStories.map((_, idx) => (
                  <div key={idx} className="h-1 flex-1 bg-white/30 rounded-full overflow-hidden">
                    <div
                      style={{
                        width: idx < currentSlideIndex ? '100%' : idx === currentSlideIndex ? `${progress}%` : '0%'
                      }}
                      className="h-full bg-white transition-all duration-100"
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {renderMiniAvatar({ username: activeStory.username, avatar: activeStory.avatar })}
                  <div>
                    <p className="text-xs font-bold leading-tight">{activeStory.username}</p>
                    <p className="text-[10px] text-white/75">
                      {new Date(activeStory.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingUserStories(null)}
                  className="p-1.5 rounded-full bg-black/40 hover:bg-black/60 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Zonas táctiles izquierda/derecha para navegar */}
            <div
              onClick={() => currentSlideIndex > 0 && setCurrentSlideIndex((i) => i - 1)}
              className="absolute inset-y-16 left-0 w-1/3 z-10 cursor-pointer"
            />
            <div
              onClick={() => {
                if (currentSlideIndex < viewingUserStories.length - 1) setCurrentSlideIndex((i) => i + 1);
                else setViewingUserStories(null);
              }}
              className="absolute inset-y-16 right-0 w-2/3 z-10 cursor-pointer"
            />

            {/* Contenido del estado */}
            <div className="flex-1 flex flex-col items-center justify-center p-4 text-center">
              {activeStory.media_url ? (
                <img src={activeStory.media_url} alt="Estado" className="max-h-[60dvh] rounded-xl object-contain" />
              ) : (
                <div className="text-2xl font-bold drop-shadow">
                  <WhatsappEmojiText text={activeStory.caption} color="#ffffff" />
                </div>
              )}
            </div>

            {activeStory.media_url && activeStory.caption && (
              <div className="p-4 bg-black/60 text-center text-sm z-20">
                <WhatsappEmojiText text={activeStory.caption} color="#ffffff" />
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
