// ============================================================================
// PARTE 1 DE 2: Importaciones, utilidades y configuración ICE/TURN para 4G/5G
// ============================================================================
import { useEffect, useRef, useState } from 'react';
import { PhoneOff, Mic, MicOff, Video, VideoOff, ShieldCheck } from 'lucide-react';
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

// Formatea los segundos transcurridos de la llamada en formato MM:SS
function formatCallDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// Construye la configuración de servidores STUN (WiFi/red local) y TURN (datos móviles 4G/5G)
function buildIceConfiguration(): RTCConfiguration {
  // IMPORTANTE: Crea tu cuenta gratuita en https://metered.ca
  // y reemplaza TURN_USER y TURN_CRED con tus credenciales propias para que no caduquen.
  const TURN_USER = 'e8c8f8ca6e912973193d6bec';
  const TURN_CRED = 'zoc6zYBVvfUuZEzl';

  return {
    iceCandidatePoolSize: 10,
    iceTransportPolicy: 'all',
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
    iceServers: [
      // Servidores STUN públicos para conexión directa rápida en el mismo WiFi
      { urls: 'stun:google.com' },
      { urls: 'stun:google.com' },
      { urls: 'stun:stun.relay.metered.ca:80' },
      // Servidores TURN UDP, TCP y TLS (puerto 443) indispensables para atravesar CGNAT en 4G/5G
      {
        urls: [
          'turn:standard.relay.metered.ca:80',
          'turn:standard.relay.metered.ca:80?transport=tcp',
          'turn:standard.relay.metered.ca:443',
          'turns:standard.relay.metered.ca:443?transport=tcp'
        ],
        username: TURN_USER,
        credential: TURN_CRED
      }
    ]
  };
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
  const localStreamRef = useRef<MediaStream | null>(null);

  // Cola de candidatos ICE recibidos antes de tener remoteDescription
  const pendingRemoteIceRef = useRef<RTCIceCandidateInit[]>([]);
  // Cola de candidatos ICE propios generados antes de que el otro usuario conteste (evita que se pierdan en 4G/5G)
  const pendingLocalIceRef = useRef<RTCIceCandidateInit[]>([]);
  const remoteAnsweredRef = useRef(false);

  const hasEndedRef = useRef(false);
  const onEndCallRef = useRef(onEndCall);
  const opponentIdRef = useRef(opponentId);
  const opponentEmailRef = useRef(opponentEmail);

  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(withVideo);
  const [status, setStatus] = useState(isCaller ? 'Llamando...' : 'Conectando...');
  const [isConnected, setIsConnected] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Mantiene actualizada la referencia de cierre de llamada
  useEffect(() => {
    onEndCallRef.current = onEndCall;
  }, [onEndCall]);

  // Mantiene actualizados el ID y correo del destinatario
  useEffect(() => {
    opponentIdRef.current = opponentId;
    opponentEmailRef.current = opponentEmail;
  }, [opponentId, opponentEmail]);

  // Contador de duración de la llamada una vez conectada
  useEffect(() => {
    if (!isConnected) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isConnected]);

  // Libera micrófono, cámara y cierra la conexión WebRTC al colgar
  const cleanupMediaAndPeer = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        track.enabled = false;
        track.stop();
      });
      localStreamRef.current = null;
    }

    if (localVideoRef.current) {
      localVideoRef.current.pause();
      localVideoRef.current.srcObject = null;
    }

    if (remoteVideoRef.current) {
      remoteVideoRef.current.pause();
      remoteVideoRef.current.srcObject = null;
    }

    if (remoteAudioRef.current) {
      remoteAudioRef.current.pause();
      remoteAudioRef.current.srcObject = null;
    }

    if (pcRef.current) {
      pcRef.current.getSenders().forEach((sender) => {
        if (sender.track) sender.track.stop();
      });
      pcRef.current.ontrack = null;
      pcRef.current.onicecandidate = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      if (pcRef.current.signalingState !== 'closed') {
        pcRef.current.close();
      }
      pcRef.current = null;
    }

    pendingRemoteIceRef.current = [];
    pendingLocalIceRef.current = [];
    remoteAnsweredRef.current = false;
  };
// ============================================================================
// PARTE 2 DE 2: Señalización WebRTC sincronizada, flujo de audio e interfaz
// ============================================================================
  useEffect(() => {
    if (!socket) return;
    hasEndedRef.current = false;
    remoteAnsweredRef.current = !isCaller; // Si somos el receptor, ya estamos contestando

    const pc = new RTCPeerConnection(buildIceConfiguration());
    pcRef.current = pc;

    // Envía los candidatos ICE locales; si el otro móvil aún no ha contestado, los guarda en cola
    // para que no se pierdan mientras suena el teléfono en redes H+/4G/5G.
    pc.onicecandidate = (e) => {
      if (e.candidate && !hasEndedRef.current) {
        const candidateJson = e.candidate.toJSON ? e.candidate.toJSON() : e.candidate;
        if (remoteAnsweredRef.current) {
          socket.emit('call:ice', {
            to: opponentIdRef.current,
            toEmail: opponentEmailRef.current,
            candidate: candidateJson
          });
        } else {
          pendingLocalIceRef.current.push(candidateJson);
        }
      }
    };

    // Envía de golpe todos los candidatos ICE locales guardados en cuanto el receptor contesta
    const flushLocalIce = () => {
      while (pendingLocalIceRef.current.length > 0) {
        const cand = pendingLocalIceRef.current.shift();
        if (cand && !hasEndedRef.current) {
          socket.emit('call:ice', {
            to: opponentIdRef.current,
            toEmail: opponentEmailRef.current,
            candidate: cand
          });
        }
      }
    };

    // Procesa los candidatos ICE recibidos del otro usuario una vez lista la descripción remota
    const flushRemoteIce = async () => {
      while (pendingRemoteIceRef.current.length > 0) {
        const candidate = pendingRemoteIceRef.current.shift();
        if (candidate && pc.remoteDescription && pc.signalingState !== 'closed') {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          } catch {
            // Ignorar candidato duplicado o tardío
          }
        }
      }
    };

    // Recibe el audio/vídeo remoto y fuerza la reproducción en Android WebView
    pc.ontrack = (e) => {
      if (hasEndedRef.current) return;
      const remoteStream = e.streams[0] || new MediaStream([e.track]);

      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
        remoteVideoRef.current.muted = false;
        remoteVideoRef.current.volume = 1.0;
        remoteVideoRef.current.play().catch(() => {});
      }

      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
        remoteAudioRef.current.muted = false;
        remoteAudioRef.current.volume = 1.0;
        remoteAudioRef.current.play().catch(() => {});
      }

      setStatus('En llamada');
      setIsConnected(true);
    };

    // Monitorea el estado de la conexión ICE y reinicia si hay cambio brusco de red (WiFi <-> H+/4G)
    pc.oniceconnectionstatechange = async () => {
      if (hasEndedRef.current || pc.signalingState === 'closed') return;
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        setStatus('En llamada');
        setIsConnected(true);
      } else if (pc.iceConnectionState === 'failed' && isCaller) {
        setStatus('Reconectando red...');
        try {
          const restartOffer = await pc.createOffer({ iceRestart: true });
          await pc.setLocalDescription(restartOffer);
          socket.emit('call:offer', {
            to: opponentIdRef.current,
            toEmail: opponentEmailRef.current,
            offer: restartOffer,
            withVideo
          });
        } catch {
          // Ignorar si la llamada ya se cerró
        }
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setStatus('En llamada');
        setIsConnected(true);
      } else if (pc.connectionState === 'disconnected') {
        setStatus('Señal débil, reconectando...');
      }
    };

    // Cuando el receptor contesta (call:answer), aplicamos su respuesta y enviamos nuestros candidatos ICE en cola
    const handleAnswer = async (d: { fromId?: string; fromEmail?: string; answer: RTCSessionDescriptionInit }) => {
      if (hasEndedRef.current || pc.signalingState === 'closed' || pc.signalingState === 'stable') return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(d.answer));
        remoteAnsweredRef.current = true;
        flushLocalIce();
        await flushRemoteIce();
        setStatus('En llamada');
        setIsConnected(true);
      } catch {
        // Ignorar error de estado duplicado
      }
    };

    // Recibe cada ruta de red (candidato ICE) del otro dispositivo
    const handleIce = async (d: { fromId?: string; fromEmail?: string; candidate: RTCIceCandidateInit }) => {
      if (hasEndedRef.current || !d.candidate || pc.signalingState === 'closed') return;
      if (!pc.remoteDescription) {
        pendingRemoteIceRef.current.push(d.candidate);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(d.candidate));
      } catch {
        // Ignorar candidato tardío
      }
    };

    // Cierra la pantalla de llamada si el otro usuario cuelga
    const handleRemoteEnd = (d: { fromId?: string; fromEmail?: string }) => {
      const sameUser =
        (d?.fromEmail && opponentEmailRef.current && d.fromEmail.toLowerCase() === opponentEmailRef.current.toLowerCase()) ||
        !d?.fromId ||
        d.fromId === opponentIdRef.current;

      if (sameUser && !hasEndedRef.current) {
        hasEndedRef.current = true;
        cleanupMediaAndPeer();
        onEndCallRef.current();
      }
    };

    socket.on('call:answer', handleAnswer);
    socket.on('call:ice', handleIce);
    socket.on('call:end', handleRemoteEnd);

    // Captura micrófono/cámara e inicia la negociación WebRTC
    const startMedia = async () => {
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          },
          video: withVideo ? { facingMode: 'user' } : false
        });
      } catch {
        if (withVideo) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
              },
              video: false
            });
            setCamOn(false);
          } catch {
            // Continuar en modo solo escucha si no hay micrófono disponible
          }
        }
      }

      if (hasEndedRef.current || pc.signalingState === 'closed') {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      if (stream) {
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.play().catch(() => {});
        }
        stream.getTracks().forEach((track) => {
          pc.addTrack(track, stream!);
        });
      }

      if (isCaller) {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: withVideo
        });
        await pc.setLocalDescription(offer);
        socket.emit('call:offer', {
          to: opponentIdRef.current,
          toEmail: opponentEmailRef.current,
          offer,
          withVideo
        });
      } else if (incomingOffer) {
        await pc.setRemoteDescription(new RTCSessionDescription(incomingOffer));
        await flushRemoteIce();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('call:answer', {
          to: opponentIdRef.current,
          toEmail: opponentEmailRef.current,
          answer
        });
        remoteAnsweredRef.current = true;
        flushLocalIce();
        setStatus('En llamada');
        setIsConnected(true);
      }
    };

    startMedia().catch(() => {
      if (!hasEndedRef.current) {
        setStatus('Error de micrófono/cámara');
      }
    });

    return () => {
      hasEndedRef.current = true;
      socket.off('call:answer', handleAnswer);
      socket.off('call:ice', handleIce);
      socket.off('call:end', handleRemoteEnd);
      cleanupMediaAndPeer();
    };
  }, [socket, isCaller, withVideo, incomingOffer]);

  // Activa o silencia el micrófono local
  const toggleMic = () => {
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !micOn;
    });
    setMicOn(!micOn);
  };

  // Activa o apaga la cámara local
  const toggleCam = () => {
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !camOn;
    });
    setCamOn(!camOn);
  };

  // Finaliza la llamada y avisa al otro usuario
  const hangUp = () => {
    if (!hasEndedRef.current) {
      hasEndedRef.current = true;
      socket?.emit('call:end', {
        to: opponentIdRef.current,
        toEmail: opponentEmailRef.current
      });
      cleanupMediaAndPeer();
      onEndCallRef.current();
    }
  };

  const hasPhotoAvatar = opponentAvatar?.startsWith('data:image') || opponentAvatar?.startsWith('http');

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-between bg-gradient-to-b from-[#07192c] via-[#0c2d48] to-[#081b2e] text-white select-none overflow-hidden">
      {/* Usamos sr-only en lugar de hidden (display:none) para que Android WebView no pause el audio */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="sr-only" />

      {withVideo && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 w-full h-full object-cover z-0"
        />
      )}

      {withVideo && (
        <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-transparent to-black/70 pointer-events-none z-0" />
      )}

      {/* Cabecera con nombre y estado de la llamada */}
      <div className="relative z-10 flex flex-col items-center pt-10 px-4 text-center">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/12 border border-white/20 text-xs font-bold text-sky-200 mb-3 backdrop-blur-md">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span>{withVideo ? 'Videollamada Kovio+' : 'Llamada de voz Kovio+'}</span>
        </div>

        <h2 className="text-2xl sm:text-3xl font-black tracking-tight drop-shadow-md">
          {opponentName}
        </h2>

        <p className={`mt-1 text-sm font-bold ${isConnected ? 'text-emerald-300' : 'text-sky-200 animate-pulse'}`}>
          {isConnected ? formatCallDuration(elapsedSeconds) : status}
        </p>
      </div>

      {/* Avatar animado durante llamadas de solo voz */}
      {!withVideo && (
        <div className="relative z-10 my-auto flex flex-col items-center justify-center">
          <div className="relative flex items-center justify-center">
            {!isConnected && (
              <>
                <span className="absolute w-44 h-44 rounded-full bg-sky-400/20 animate-ping" />
                <span className="absolute w-36 h-36 rounded-full bg-emerald-400/20 animate-pulse" />
              </>
            )}
            <div className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-full p-1 bg-gradient-to-tr from-[#0ea5e9] via-white to-[#22c55e] shadow-[0_0_35px_rgba(14,165,233,0.45)] overflow-hidden">
              {hasPhotoAvatar ? (
                <img src={opponentAvatar} alt={opponentName} className="w-full h-full rounded-full object-cover" />
              ) : (
                <div className="w-full h-full rounded-full bg-gradient-to-b from-[#e0f4ff] to-[#bae6fd] flex items-center justify-center text-3xl font-black text-[#0369a1]">
                  {opponentName.slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Vista previa de cámara propia en videollamadas */}
      {withVideo && (
        <video
          ref={localVideoRef}
          autoPlay
          muted
          playsInline
          className="fixed bottom-28 right-4 z-20 w-28 h-40 sm:w-36 sm:h-48 object-cover rounded-2xl border-2 border-white/80 shadow-2xl bg-slate-900"
        />
      )}

      {/* Barra inferior de controles (micrófono, cámara y colgar) */}
      <div className="relative z-10 pb-8 pt-4 px-4 flex flex-col items-center">
        <div className="flex items-center justify-center gap-5 px-6 py-3.5 rounded-full bg-white/12 backdrop-blur-xl border border-white/20 shadow-2xl">
          <button
            type="button"
            onClick={toggleMic}
            title={micOn ? 'Silenciar micrófono' : 'Activar micrófono'}
            className={`w-13 h-13 rounded-full flex items-center justify-center transition cursor-pointer shadow-lg ${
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
              className={`w-13 h-13 rounded-full flex items-center justify-center transition cursor-pointer shadow-lg ${
                camOn ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-white text-slate-900'
              }`}
            >
              {camOn ? <Video className="w-6 h-6" /> : <VideoOff className="w-6 h-6" />}
            </button>
          )}

          <button
            type="button"
            onClick={hangUp}
            title="Colgar llamada"
            className="w-15 h-15 rounded-full bg-red-600 hover:bg-red-500 active:scale-95 text-white flex items-center justify-center shadow-[0_0_25px_rgba(239,68,68,0.65)] transition cursor-pointer"
          >
            <PhoneOff className="w-7 h-7" />
          </button>
        </div>
      </div>
    </div>
  );
}
