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

export function MsnCallPanel({ socket, opponentId, opponentName, isCaller, withVideo, incomingOffer, onEndCall }: MsnCallPanelProps) {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(withVideo);
  const [statusText, setStatusText] = useState(isCaller ? `Llamando a ${opponentName}...` : 'Conectando...');

  useEffect(() => {
    if (!socket) return;

    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:google.com' },
          { urls: 'stun:google.com' }
        ]
      });
      pcRef.current = pc;
    } catch {
      setStatusText('WebRTC no disponible en este navegador.');
      return;
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        socket.emit('call:ice-candidate', { to: opponentId, candidate: e.candidate });
      }
    };

    pc.ontrack = (e) => {
      setStatusText(`En llamada con ${opponentName}`);
      if (remoteVideoRef.current && e.streams[0]) {
        remoteVideoRef.current.srcObject = e.streams[0];
        remoteVideoRef.current.play().catch(() => { /* ignorar autoplay bloqueado */ });
      }
    };

    const startMedia = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Sin acceso a dispositivos multimedia');
        }
        const constraints: MediaStreamConstraints = {
          audio: true,
          video: withVideo ? { facingMode: 'user' } : false
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      } catch {
        try {
          const audioOnlyStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          streamRef.current = audioOnlyStream;
          audioOnlyStream.getTracks().forEach((track) => pc.addTrack(track, audioOnlyStream));
          if (withVideo) pc.addTransceiver('video', { direction: 'recvonly' });
        } catch {
          setStatusText(`Llamando a ${opponentName} (sin cámara/micrófono local)...`);
          pc.addTransceiver('audio', { direction: 'recvonly' });
          if (withVideo) pc.addTransceiver('video', { direction: 'recvonly' });
        }
      }

      try {
        if (isCaller) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('call:offer', { to: opponentId, offer, withVideo });
        } else if (incomingOffer) {
          await pc.setRemoteDescription(new RTCSessionDescription(incomingOffer));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('call:answer', { to: opponentId, answer });
          setStatusText(`En llamada con ${opponentName}`);
        }
      } catch (err) {
        console.error(err);
      }
    };

    startMedia();

    const handleAnswer = async (data: { answer: RTCSessionDescriptionInit }) => {
      try {
        if (pc.signalingState !== 'stable') {
          await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
          setStatusText(`En llamada con ${opponentName}`);
        }
      } catch { /* ignorar */ }
    };
    const handleCandidate = async (data: { candidate: RTCIceCandidateInit }) => {
      try {
        if (data.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
        }
      } catch { /* ignorar */ }
    };

    const handleRemoteEnd = () => onEndCall();

    socket.on('call:answer', handleAnswer);
    socket.on('call:ice-candidate', handleCandidate);
    socket.on('call:end', handleRemoteEnd);

    return () => {
      socket.off('call:answer', handleAnswer);
      socket.off('call:ice-candidate', handleCandidate);
      socket.off('call:end', handleRemoteEnd);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      pc.close();
    };
  }, [socket, opponentId, opponentName, isCaller, withVideo, incomingOffer, onEndCall]);

  const toggleMic = () => {
    streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !micOn; });
    setMicOn(!micOn);
  };

  const toggleCam = () => {
    streamRef.current?.getVideoTracks().forEach((t) => { t.enabled = !camOn; });
    setCamOn(!camOn);
  };

  const hangUp = () => {
    socket?.emit('call:end', { to: opponentId });
    onEndCall();
  };

  return (
    <div className="bg-gradient-to-b from-slate-900 to-sky-950 text-white p-3 border-b border-sky-400 flex flex-col items-center gap-2 shrink-0">
      <div className="w-full flex items-center justify-between text-xs gap-2">
        <span className="font-semibold text-sky-300 animate-pulse truncate">📞 {statusText}</span>
        <div className="flex gap-1.5 shrink-0">
          <button type="button" onClick={toggleMic} className={`p-1.5 rounded cursor-pointer ${micOn ? 'bg-sky-700 hover:bg-sky-600' : 'bg-red-600'}`}>
            {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
          </button>
          {withVideo && (
            <button type="button" onClick={toggleCam} className={`p-1.5 rounded cursor-pointer ${camOn ? 'bg-sky-700 hover:bg-sky-600' : 'bg-red-600'}`}>
              {camOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
            </button>
          )}
          <button type="button" onClick={hangUp} className="px-2.5 py-1 bg-red-600 hover:bg-red-700 rounded font-bold flex items-center gap-1 cursor-pointer">
            <PhoneOff className="w-3.5 h-3.5" /> Colgar
          </button>
        </div>
      </div>

      <div className={`relative w-full max-w-md ${withVideo ? 'h-48' : 'h-10'} bg-black/50 rounded-lg overflow-hidden border border-sky-500/40 flex items-center justify-center`}>
        <video ref={remoteVideoRef} autoPlay playsInline className={`w-full h-full object-cover ${withVideo ? 'block' : 'hidden'}`} />
        {!withVideo && <span className="text-xs text-sky-200">Audio en vivo conectado</span>}
        {withVideo && (
          <video ref={localVideoRef} autoPlay muted playsInline className="absolute bottom-2 right-2 w-24 h-16 object-cover rounded border-2 border-white shadow-lg bg-slate-800" />
        )}
      </div>
    </div>
  );
}
