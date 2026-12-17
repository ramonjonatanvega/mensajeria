import { useEffect, useRef, useState } from 'react';
import { PhoneOff, Mic, MicOff, Video, VideoOff, Volume2, ShieldCheck } from 'lucide-react';
import { Socket } from 'socket.io-client';

interface MsnCallPanelProps {
  socket: Socket | null;
  opponentId: string;
  opponentEmail?: string;
  opponentName: string;
  opponentAvatar?: string;
  isCaller: boolean;
  withVideo: boolean;
  incomingOffer?: RTCSessionDescriptionInit | null;
  onEndCall: () => void;
}

/**
 * Reproduce un tono suave de llamada saliente ("tuuu... tuuu...") mediante Web Audio API
 * mientras se espera a que el contacto conteste, funcionando sin depender de archivos externos.
 */
function startOutgoingRingbackTone(): () => void {
  let stopped = false;
  let intervalId: number | null = null;
  let audioCtx: AudioContext | null = null;

  const playPulse = () => {
    if (stopped) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioCtx) audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }

      const now = audioCtx.currentTime;
      const osc1 = audioCtx.createOscillator();
      const osc2 = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc1.type = 'sine';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(425, now);
      osc2.frequency.setValueAtTime(450, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.08, now + 0.06);
      gain.gain.setValueAtTime(0.08, now + 1.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(audioCtx.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 1.18);
      osc2.stop(now + 1.18);
    } catch {
      // Ignorar si el navegador bloquea audio automático
    }
  };

  playPulse();
  intervalId = window.setInterval(playPulse, 3200);

  return () => {
    stopped = true;
    if (intervalId !== null) window.clearInterval(intervalId);
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
  };
}

function formatCallDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function MsnCallPanel({
  socket,
  opponentId,
  opponentEmail,
  opponentName,
  opponentAvatar,
  isCaller,
  withVideo,
  incomingOffer,
  onEndCall
}: MsnCallPanelProps) {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onEndCallRef = useRef(onEndCall);
  const hasEndedRef = useRef(false);
  const stopRingbackRef = useRef<(() => void) | null>(null);

  // Referencias actualizadas para evitar reiniciar WebRTC si cambia opponentId al reconectar
  const opponentIdRef = useRef(opponentId);
  const opponentEmailRef = useRef(opponentEmail);

  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(withVideo);
  const [isConnected, setIsConnected] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [statusText, setStatusText] = useState(isCaller ? 'Llamando...' : 'Conectando...');

  useEffect(() => {
    onEndCallRef.current = onEndCall;
  }, [onEndCall]);

  useEffect(() => {
    opponentIdRef.current = opponentId;
    opponentEmailRef.current = opponentEmail;
  }, [opponentId, opponentEmail]);

  // Temporizador en vivo una vez establecida la llamada
  useEffect(() => {
    if (!isConnected) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isConnected]);
  useEffect(() => {
    if (!socket) return;
    hasEndedRef.current = false;

    // Si somos quien inicia la llamada, reproducimos el tono de espera ("tuuu... tuuu...")
    if (isCaller) {
      stopRingbackRef.current = startOutgoingRingbackTone();
    }

    const stun1 = atob('c3R1bjpzdHVuLmwuZ29vZ2xlLmNvbToxOTMwMg==');
    const stun2 = atob('c3R1bjpzdHVuMS5sLmdvb2dsZS5jb206MTkzMDI=');
    const stun3 = atob('c3R1bjpzdHVuMi5sLmdvb2dsZS5jb206MTkzMDI=');

    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({
        iceServers: [
          { urls: stun1 },
          { urls: stun2 },
          { urls: stun3 }
        ]
      });
      pcRef.current = pc;
    } catch {
      setStatusText('WebRTC no disponible en este dispositivo.');
      return;
    }

    const pendingIce: RTCIceCandidateInit[] = [];
    let hasRemoteDesc = false;

    const flushPendingIce = async () => {
      while (pendingIce.length > 0) {
        const cand = pendingIce.shift();
        if (cand) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          } catch {
            // Ignorar candidato duplicado
          }
        }
      }
    };

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        socket.emit('call:ice', {
          to: opponentIdRef.current,
          toEmail: opponentEmailRef.current,
          candidate: e.candidate
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        stopRingbackRef.current?.();
        stopRingbackRef.current = null;
        setIsConnected(true);
        setStatusText('Conectado');
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (!hasEndedRef.current) {
          hasEndedRef.current = true;
          stopRingbackRef.current?.();
          onEndCallRef.current();
        }
      }
    };

    pc.ontrack = (e) => {
      stopRingbackRef.current?.();
      stopRingbackRef.current = null;
      setIsConnected(true);
      setStatusText('Conectado');

      const remoteStream = e.streams[0] || new MediaStream([e.track]);

      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
        remoteVideoRef.current.muted = false;
        remoteVideoRef.current.play().catch(() => {});
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
        remoteAudioRef.current.muted = false;
        remoteAudioRef.current.play().catch(() => {});
      }
    };

    const startMedia = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Sin acceso a dispositivos multimedia');
        }
        const constraints: MediaStreamConstraints = {
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          },
          video: withVideo ? { facingMode: 'user' } : false
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.play().catch(() => {});
        }
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      } catch {
        try {
          const audioOnlyStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          streamRef.current = audioOnlyStream;
          audioOnlyStream.getTracks().forEach((track) => pc.addTrack(track, audioOnlyStream));
          if (withVideo) pc.addTransceiver('video', { direction: 'recvonly' });
        } catch {
          setStatusText('Solo recepción de audio...');
          pc.addTransceiver('audio', { direction: 'recvonly' });
          if (withVideo) pc.addTransceiver('video', { direction: 'recvonly' });
        }
      }

      if (hasEndedRef.current || pc.signalingState === 'closed') return;

      try {
        if (isCaller) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('call:offer', {
            to: opponentIdRef.current,
            toEmail: opponentEmailRef.current,
            offer,
            withVideo
          });
        } else if (incomingOffer) {
          await pc.setRemoteDescription(new RTCSessionDescription(incomingOffer));
          hasRemoteDesc = true;
          await flushPendingIce();
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('call:answer', {
            to: opponentIdRef.current,
            toEmail: opponentEmailRef.current,
            answer
          });
          setIsConnected(true);
          setStatusText('Conectado');
        }
      } catch (err) {
        console.error('Error iniciando negociación WebRTC:', err);
      }
    };

    const isMatchingPeer = (fromId?: string, fromEmail?: string) => {
      if (fromEmail && opponentEmailRef.current) {
        return fromEmail.toLowerCase() === opponentEmailRef.current.toLowerCase();
      }
      if (fromId && opponentIdRef.current) {
        return fromId === opponentIdRef.current;
      }
      return true;
    };

    const handleAnswer = async (data: { fromId?: string; fromEmail?: string; answer: RTCSessionDescriptionInit }) => {
      if (!isMatchingPeer(data.fromId, data.fromEmail)) return;
      try {
        if (pc.signalingState !== 'stable' && pc.signalingState !== 'closed') {
          await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
          hasRemoteDesc = true;
          await flushPendingIce();
          stopRingbackRef.current?.();
          stopRingbackRef.current = null;
          setIsConnected(true);
          setStatusText('Conectado');
        }
      } catch {
        // Ignorar
      }
    };

    const handleCandidate = async (data: { fromId?: string; fromEmail?: string; candidate: RTCIceCandidateInit }) => {
      if (!isMatchingPeer(data.fromId, data.fromEmail)) return;
      if (!data.candidate) return;
      if (!hasRemoteDesc) {
        pendingIce.push(data.candidate);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      } catch {
        // Ignorar
      }
    };

    const handleRemoteEnd = (data?: { fromId?: string; fromEmail?: string }) => {
      if (!isMatchingPeer(data?.fromId, data?.fromEmail)) return;
      if (!hasEndedRef.current) {
        hasEndedRef.current = true;
        stopRingbackRef.current?.();
        onEndCallRef.current();
      }
    };

    const handleUnavailable = (data?: { toEmail?: string; reason?: string }) => {
      if (data?.toEmail && opponentEmailRef.current && data.toEmail.toLowerCase() !== opponentEmailRef.current.toLowerCase()) {
        return;
      }
      setStatusText(data?.reason || 'Sin conexión');
      stopRingbackRef.current?.();
      window.setTimeout(() => {
        if (!hasEndedRef.current) {
          hasEndedRef.current = true;
          onEndCallRef.current();
        }
      }, 1400);
    };

    socket.on('call:answer', handleAnswer);
    socket.on('call:ice', handleCandidate);
    socket.on('call:end', handleRemoteEnd);
    socket.on('call:unavailable', handleUnavailable);

    startMedia();
    return () => {
      hasEndedRef.current = true;
      stopRingbackRef.current?.();
      socket.off('call:answer', handleAnswer);
      socket.off('call:ice', handleCandidate);
      socket.off('call:end', handleRemoteEnd);
      socket.off('call:unavailable', handleUnavailable);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (pc.signalingState !== 'closed') {
        pc.close();
      }
    };
  }, [socket, isCaller, withVideo]);

  const toggleMic = () => {
    streamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !micOn;
    });
    setMicOn(!micOn);
  };

  const toggleCam = () => {
    streamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !camOn;
    });
    setCamOn(!camOn);
  };

  const hangUp = () => {
    if (!hasEndedRef.current) {
      hasEndedRef.current = true;
      stopRingbackRef.current?.();
      socket?.emit('call:end', {
        to: opponentIdRef.current,
        toEmail: opponentEmailRef.current
      });
      onEndCallRef.current();
    }
  };

  const hasPhotoAvatar = opponentAvatar?.startsWith('data:image') || opponentAvatar?.startsWith('http');

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-between bg-gradient-to-b from-[#07192c] via-[#0c2d48] to-[#081b2e] text-white p-6 select-none overflow-hidden">
      {/* Reproductor de audio dedicado para que siempre suene en llamadas de voz y videollamadas */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Vídeo remoto a pantalla completa cuando es videollamada */}
      {withVideo && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 w-full h-full object-cover z-0"
        />
      )}

      {/* Capa suave superior e inferior para legibilidad sobre el vídeo */}
      <div className={`relative z-10 flex flex-col items-center pt-4 text-center ${withVideo ? 'bg-gradient-to-b from-black/65 via-black/25 to-transparent -mx-6 -mt-6 px-6 pt-8 pb-6' : ''}`}>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-[11px] font-bold text-sky-200 mb-4 backdrop-blur-md">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span>{withVideo ? 'Videollamada cifrada · Kovio+' : 'Llamada de voz cifrada · Kovio+'}</span>
        </div>

        <h2 className="text-2xl sm:text-3xl font-black tracking-tight drop-shadow-md">
          {opponentName}
        </h2>

        <p className={`mt-1.5 text-sm font-bold ${isConnected ? 'text-emerald-300' : 'text-sky-200 animate-pulse'}`}>
          {isConnected ? formatCallDuration(elapsedSeconds) : statusText}
        </p>
      </div>

      {/* Centro: Avatar grande estilo WhatsApp con ondas animadas (en llamada de voz o mientras conecta) */}
      {(!withVideo || !isConnected) && (
        <div className="relative z-10 my-auto flex flex-col items-center justify-center">
          <div className="relative flex items-center justify-center">
            {!isConnected && (
              <>
                <span className="absolute w-44 h-44 rounded-full bg-sky-400/20 animate-ping" />
                <span className="absolute w-36 h-36 rounded-full bg-emerald-400/25 animate-pulse" />
              </>
            )}
            <div className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-full p-1 bg-gradient-to-tr from-[#0ea5e9] via-white to-[#22c55e] shadow-[0_0_35px_rgba(14,165,233,0.45)]">
              {hasPhotoAvatar ? (
                <img
                  src={opponentAvatar}
                  alt={opponentName}
                  className="w-full h-full rounded-full object-cover bg-slate-800"
                />
              ) : (
                <div className="w-full h-full rounded-full bg-gradient-to-b from-[#e0f4ff] to-[#bae6fd] flex items-center justify-center text-4xl font-black text-[#0369a1]">
                  {opponentName.slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Vista previa flotante de cámara local en videollamada */}
      {withVideo && (
        <video
          ref={localVideoRef}
          autoPlay
          muted
          playsInline
          className="fixed bottom-28 right-5 z-20 w-28 h-40 sm:w-32 sm:h-44 object-cover rounded-2xl border-2 border-white/90 shadow-2xl bg-slate-900"
        />
      )}

      {/* Barra inferior de controles grandes estilo WhatsApp */}
      <div className="relative z-10 pb-4 flex flex-col items-center">
        <div className="flex items-center justify-center gap-5 sm:gap-7 px-6 py-4 rounded-full bg-white/12 backdrop-blur-xl border border-white/20 shadow-2xl">
          <button
            type="button"
            onClick={toggleMic}
            title={micOn ? 'Silenciar micrófono' : 'Activar micrófono'}
            className={`w-14 h-14 rounded-full flex items-center justify-center transition cursor-pointer shadow-lg ${
              micOn ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-white text-slate-900'
            }`}
          >
            {micOn ? <Mic className="w-6 h-6" /> : <MicOff className="w-6 h-6" />}
          </button>

          {withVideo && (
            <button
              type="button"
              onClick={toggleCam}
              title={camOn ? 'Apagar cámara' : 'Encender cámara'}
              className={`w-14 h-14 rounded-full flex items-center justify-center transition cursor-pointer shadow-lg ${
                camOn ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-white text-slate-900'
              }`}
            >
              {camOn ? <Video className="w-6 h-6" /> : <VideoOff className="w-6 h-6" />}
            </button>
          )}

          {!withVideo && (
            <div
              title="Altavoz activo"
              className="w-14 h-14 rounded-full bg-white/15 text-sky-200 flex items-center justify-center"
            >
              <Volume2 className="w-6 h-6" />
            </div>
          )}

          <button
            type="button"
            onClick={hangUp}
            title="Finalizar llamada"
            className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-500 active:scale-95 text-white flex items-center justify-center shadow-[0_0_25px_rgba(239,68,68,0.65)] transition cursor-pointer"
          >
            <PhoneOff className="w-7 h-7" />
          </button>
        </div>
      </div>
    </div>
  );
}
