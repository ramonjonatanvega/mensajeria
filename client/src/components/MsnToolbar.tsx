import React, { useState, useRef } from 'react';
import { Zap, Smile, Sparkles, PenTool, Mic, Square, Paperclip, Palette, Gamepad2, Loader2 } from 'lucide-react';
import EmojiPicker, { EmojiStyle } from 'emoji-picker-react';
import { MSN_WINKS, getAnimatedWinkUrl } from '../utils/msnEmoticons';
import { uploadMediaFile } from '../utils/fileUpload';

interface MsnToolbarProps {
  onSendNudge: () => void;
  onSelectEmoticon: (emoji: string) => void;
  onSendWink: (emoji: string, name: string) => void;
  onInviteGame: (gameType: 'tictactoe' | 'checkers') => void;
  onToggleDrawing: () => void;
  onSendAudio: (dataUrl: string) => void;
  onSendMedia: (payload: { mediaUrl: string; mediaType: 'image' | 'video' | 'audio' | 'file'; fileName?: string }) => void;
  textColor: string;
  onChangeColor: (color: string) => void;
}

export function MsnToolbar({
  onSendNudge,
  onSelectEmoticon,
  onSendWink,
  onInviteGame,
  onToggleDrawing,
  onSendAudio,
  onSendMedia,
  textColor,
  onChangeColor
}: MsnToolbarProps) {
  const [openMenu, setOpenMenu] = useState<'emoticons' | 'winks' | 'games' | 'colors' | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const toggleMenu = (menu: 'emoticons' | 'winks' | 'games' | 'colors') => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setOpenMenu((prev) => (prev === menu ? null : menu));
  };

  const toggleRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const supportedType =
        typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
          ? preferredTypes.find((type) => MediaRecorder.isTypeSupported(type))
          : undefined;

      const recorder = supportedType
        ? new MediaRecorder(stream, { mimeType: supportedType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };
      recorder.onstop = () => {
        const mimeType = recorder.mimeType || supportedType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const reader = new FileReader();
        reader.onloadend = () => onSendAudio(reader.result as string);
        reader.readAsDataURL(blob);
        stream.getTracks().forEach((t) => t.stop());
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
    } catch {
      alert('No se pudo acceder al micrófono. Verifica los permisos de audio en los ajustes de la app.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      setIsUploading(true);
      const uploaded = await uploadMediaFile(file);
      onSendMedia({
        mediaUrl: uploaded.url,
        mediaType: uploaded.mediaType,
        fileName: uploaded.fileName
      });
    } catch (err) {
      alert((err as Error).message || 'No se pudo subir el archivo.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="relative bg-sky-50 px-2 py-1.5 border-t border-sky-200 flex flex-wrap items-center gap-1">
      <button type="button" onClick={onSendNudge} title="Enviar Zumbido" className="flex items-center gap-1 text-xs font-semibold text-amber-700 hover:bg-amber-100 px-2 py-1 rounded cursor-pointer">
        <Zap className="w-4 h-4 fill-amber-400" /> <span className="hidden sm:inline">Zumbido</span>
      </button>

      <button type="button" onClick={() => toggleMenu('emoticons')} title="Todos los emoticonos" className="flex items-center gap-1 text-xs font-semibold text-sky-700 hover:bg-sky-100 px-2 py-1 rounded cursor-pointer">
        <Smile className="w-4 h-4" /> <span className="hidden sm:inline">Emoticonos</span>
      </button>

      <button type="button" onClick={() => toggleMenu('winks')} title="Enviar Guiño animado" className="flex items-center gap-1 text-xs font-semibold text-purple-700 hover:bg-purple-100 px-2 py-1 rounded cursor-pointer">
        <Sparkles className="w-4 h-4" /> <span className="hidden sm:inline">Guiños</span>
      </button>

      <button type="button" onClick={() => toggleMenu('games')} title="Juegos MSN" className="flex items-center gap-1 text-xs font-semibold text-teal-700 hover:bg-teal-100 px-2 py-1 rounded cursor-pointer">
        <Gamepad2 className="w-4 h-4" /> <span className="hidden sm:inline">Juegos</span>
      </button>

      <button type="button" onClick={onToggleDrawing} title="Escritura a mano" className="flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 px-2 py-1 rounded cursor-pointer">
        <PenTool className="w-4 h-4" /> <span className="hidden sm:inline">Dibujar</span>
      </button>
      <button type="button" onClick={toggleRecording} title="Clip de voz" className={`flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded cursor-pointer ${isRecording ? 'bg-red-500 text-white animate-pulse' : 'text-rose-700 hover:bg-rose-100'}`}>
        {isRecording ? <Square className="w-4 h-4 fill-white" /> : <Mic className="w-4 h-4" />}
        <span className="hidden sm:inline">{isRecording ? 'Detener' : 'Voz'}</span>
      </button>

      <button
        type="button"
        disabled={isUploading}
        onClick={() => fileInputRef.current?.click()}
        title="Enviar foto, vídeo, audio o archivo (máx. 50 MB)"
        className="flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 px-2 py-1 rounded cursor-pointer disabled:opacity-60"
      >
        {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
        <span className="hidden sm:inline">{isUploading ? 'Subiendo...' : 'Archivo / Vídeo'}</span>
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.zip,.rar,.txt"
        onChange={handleFileChange}
        className="hidden"
      />

      <button type="button" onClick={() => toggleMenu('colors')} title="Color de texto" className="flex items-center gap-1 text-xs font-semibold text-gray-700 hover:bg-gray-200 px-2 py-1 rounded cursor-pointer">
        <Palette className="w-4 h-4" style={{ color: textColor }} />
      </button>
      {openMenu === 'emoticons' && (
        <div className="fixed sm:absolute bottom-14 sm:bottom-11 left-2 right-2 sm:right-auto sm:left-2 z-30 shadow-2xl rounded-xl overflow-hidden border-2 border-sky-300 bg-white max-w-full sm:w-[340px]">
          <EmojiPicker
            emojiStyle={EmojiStyle.APPLE}
            autoFocusSearch={false}
            searchPlaceholder="Buscar emoticono..."
            width="100%"
            height={320}
            previewConfig={{ showPreview: false }}
            onEmojiClick={(emojiData) => {
              onSelectEmoticon(emojiData.emoji);
              setOpenMenu(null);
            }}
          />
        </div>
      )}

      {openMenu === 'winks' && (
        <div className="fixed sm:absolute bottom-14 sm:bottom-11 left-2 right-2 sm:right-auto sm:left-12 bg-white border-2 border-purple-300 shadow-2xl rounded-xl p-2.5 z-30 sm:w-80">
          <div className="text-[11px] font-bold text-purple-900 px-1 mb-1.5 flex justify-between">
            <span>Guiños Animados HD</span>
            <span className="text-purple-500">MSN Winks</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5 max-h-60 overflow-y-auto pr-1">
            {MSN_WINKS.map((w) => (
              <button
                key={w.id}
                type="button"
                title={w.name}
                onClick={() => { onSendWink(w.emoji, w.name); setOpenMenu(null); }}
                className="flex flex-col items-center p-1.5 hover:bg-purple-50 rounded-lg border border-transparent hover:border-purple-200 transition cursor-pointer"
              >
                <img
                  src={getAnimatedWinkUrl(w.hex)}
                  alt={w.name}
                  onError={(e) => {
                    const base = ['https:/', 'cdn' + '.jsdelivr.net', 'gh', 'jdecked', 'twemoji@latest', 'assets', 'svg'].join('/');
                    e.currentTarget.src = `${base}/${w.hex}.svg`;
                  }}
                  className="w-11 h-11 object-contain"
                />
                <span className="text-[10px] font-medium text-gray-700 truncate w-full text-center mt-1">{w.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {openMenu === 'games' && (
        <div className="fixed sm:absolute bottom-14 sm:bottom-11 left-2 sm:left-28 bg-white border border-teal-300 shadow-xl rounded-lg p-2 flex flex-col gap-1.5 z-30 w-56 max-w-[calc(100vw-1rem)]">
          <span className="text-[11px] font-bold text-teal-900 px-1">Invitar a jugar:</span>
          <button type="button" onClick={() => { onInviteGame('checkers'); setOpenMenu(null); }} className="flex items-center gap-2 text-xs text-left p-1.5 hover:bg-teal-50 rounded cursor-pointer font-medium text-gray-800">
            <span>🔴</span> Damas Clásicas MSN
          </button>
          <button type="button" onClick={() => { onInviteGame('tictactoe'); setOpenMenu(null); }} className="flex items-center gap-2 text-xs text-left p-1.5 hover:bg-teal-50 rounded cursor-pointer font-medium text-gray-800">
            <span>❌</span> 3 en Raya (Tic-Tac-Toe)
          </button>
        </div>
      )}

      {openMenu === 'colors' && (
        <div className="fixed sm:absolute bottom-14 sm:bottom-11 right-2 bg-white border border-gray-300 shadow-xl rounded-lg p-2 flex gap-1.5 z-30">
          {['#1e293b', '#0284c7', '#dc2626', '#16a34a', '#9333ea', '#d97706'].map((c) => (
            <button key={c} type="button" onClick={() => { onChangeColor(c); setOpenMenu(null); }} style={{ backgroundColor: c }} className="w-5 h-5 rounded-full cursor-pointer border border-white shadow" />
          ))}
        </div>
      )}
    </div>
  );
}
