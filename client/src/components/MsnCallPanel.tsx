import { useEffect, useRef, useState } from 'react';
import { PhoneOff, Mic, MicOff, Video, VideoOff } from 'lucide-react';
import { Socket } from 'socket.io-client';

interface MsnCallPanelProps {
  socket: Socket | null;
  opponentId: string;
  opponentName: string;
  isCaller: boolean;
  withVideo: boolean;
  incomingOffer?: RTCSessionDescriptionInit | null;
  onEndCall: () => void;
}

export function MsnCallPanel({
  socket,
  opponentId,
  opponentName,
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

  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(withVideo);
  const [statusText, setStatusText] = useState(isCaller ? `Llamando a ${opponentName}...` : 'Conectando...');

  useEffect(() => {
    onEndCallRef.current = onEndCall;
  }, [onEndCall]);

  useEffect(() => {
    if (!socket) return;
    hasEndedRef.current = false;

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
        socket.emit('call:ice', { to: opponentId, candidate: e.candidate });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setStatusText(`En llamada con ${opponentName}`);
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (!hasEndedRef.current) {
          hasEndedRef.current = true;
          onEndCallRef.current();
        }
      }
    };

    pc.ontrack = (e) => {
      setStatusText(`En llamada con ${opponentName}`);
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
          setStatusText(`En llamada con ${opponentName} (solo recepción)...`);
          pc.addTransceiver('audio', { direction: 'recvonly' });
          if (withVideo) pc.addTransceiver('video', { direction: 'recvonly' });
        }
      }

      if (hasEndedRef.current || pc.signalingState === 'closed') return;

      try {
        if (isCaller) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('call:offer', { to: opponentId, offer, withVideo });
        } else if (incomingOffer) {
          await pc.setRemoteDescription(new RTCSessionDescription(incomingOffer));
          hasRemoteDesc = true;
          await flushPendingIce();
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('call:answer', { to: opponentId, answer });
          setStatusText(`En llamada con ${opponentName}`);
        }
      } catch (err) {
        console.error('Error iniciando negociación WebRTC:', err);
      }
    };

    const handleAnswer = async (data: { fromId?: string; answer: RTCSessionDescriptionInit }) => {
      if (data.fromId && data.fromId !== opponentId) return;
      try {
        if (pc.signalingState !== 'stable' && pc.signalingState !== 'closed') {
          await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
          hasRemoteDesc = true;
          await flushPendingIce();
          setStatusText(`En llamada con ${opponentName}`);
        }
      } catch {
        // Ignorar
      }
    };

    const handleCandidate = async (data: { fromId?: string; candidate: RTCIceCandidateInit }) => {
      if (data.fromId && data.fromId !== opponentId) return;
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

    const handleRemoteEnd = (data?: { fromId?: string }) => {
      if (data?.fromId && data.fromId !== opponentId) return;
      if (!hasEndedRef.current) {
        hasEndedRef.current = true;
        onEndCallRef.current();
      }
    };

    socket.on('call:answer', handleAnswer);
    socket.on('call:ice', handleCandidate);
    socket.on('call:end', handleRemoteEnd);

    startMedia();
    return () => {
      hasEndedRef.current = true;
      socket.off('call:answer', handleAnswer);
      socket.off('call:ice', handleCandidate);
      socket.off('call:end', handleRemoteEnd);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (pc.signalingState !== 'closed') {
        pc.close();
      }
    };
  }, [socket, opponentId, isCaller, withVideo]);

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
      socket?.emit('call:end', { to: opponentId });
      onEndCallRef.current();
    }
  };

  return (
    <div className="bg-gradient-to-b from-slate-900 to-sky-950 text-white p-3 border-b border-sky-400 flex flex-col items-center gap-2 shrink-0">
      <div className="w-full flex items-center justify-between text-xs gap-2">
        <span className="font-semibold text-sky-300 animate-pulse truncate">📞 {statusText}</span>
        <div className="flex gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleMic}
            className={`p-1.5 rounded cursor-pointer ${micOn ? 'bg-sky-700 hover:bg-sky-600' : 'bg-red-600'}`}
          >
            {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
          </button>
          {withVideo && (
            <button
              type="button"
              onClick={toggleCam}
              className={`p-1.5 rounded cursor-pointer ${camOn ? 'bg-sky-700 hover:bg-sky-600' : 'bg-red-600'}`}
            >
              {camOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={hangUp}
            className="px-2.5 py-1 bg-red-600 hover:bg-red-700 rounded font-bold flex items-center gap-1 cursor-pointer"
          >
            <PhoneOff className="w-3.5 h-3.5" /> Colgar
          </button>
        </div>
      </div>

      {/* Reproductor de audio dedicado para que siempre suene en llamadas de voz y videollamadas en Android */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      <div className={`relative w-full max-w-md ${withVideo ? 'h-56' : 'h-10'} bg-black/70 rounded-xl overflow-hidden border border-sky-500/40 flex items-center justify-center`}>
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className={`w-full h-full object-cover ${withVideo ? 'block' : 'hidden'}`}
        />
        {!withVideo && <span className="text-xs text-sky-200">🎙️ Audio en vivo conectado</span>}
        {withVideo && (
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="absolute bottom-2 right-2 w-24 h-16 object-cover rounded-lg border-2 border-white shadow-lg bg-slate-800"
          />
        )}
      </div>
    </div>
  );
}

