import { useEffect, useState } from 'react';
import twemoji from '@twemoji/api';
import { MSN_WINKS, getAnimatedWinkUrl } from '../utils/msnEmoticons';

interface MsnWinkOverlayProps {
  emoji: string;
  name: string;
  sender: string;
}

function playWinkAudio(sound: 'kiss' | 'boom' | 'magic' | 'laugh' | 'party') {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  const now = ctx.currentTime;

  if (sound === 'kiss') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(1050, now + 0.16);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  } else if (sound === 'boom') {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.55, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(480, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.38, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  } else {
    const notes = sound === 'laugh' ? [600, 520, 620, 500, 640] : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.08);
      gain.gain.setValueAtTime(0.22, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.25);
    });
  }
}

export function MsnWinkOverlay({ emoji, name, sender }: MsnWinkOverlayProps) {
  const wink = MSN_WINKS.find((w) => w.emoji === emoji || w.name === name);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
    playWinkAudio(wink?.sound || 'magic');
  }, [emoji, wink]);

  const fallbackHtml = twemoji.parse(emoji, {
    folder: 'svg',
    ext: '.svg',
    base: ['https:/', 'cdn.jsdelivr.net', 'gh', 'jdecked', 'twemoji@latest', 'assets', ''].join('/'),
    className: 'w-44 h-44 animate-wink-slam drop-shadow-2xl'
  });

  return (
    <div className="absolute inset-0 z-40 flex flex-col items-center justify-center pointer-events-none overflow-hidden bg-sky-950/25 backdrop-blur-[1px]">
      {wink && !imgError ? (
        <img
          src={getAnimatedWinkUrl(wink.hex)}
          alt={name}
          onError={() => setImgError(true)}
          className="w-56 h-56 sm:w-64 sm:h-64 object-contain animate-wink-slam drop-shadow-[0_18px_28px_rgba(0,0,0,0.45)]"
        />
      ) : (
        <div dangerouslySetInnerHTML={{ __html: fallbackHtml }} />
      )}

      <div className="mt-3 px-5 py-1.5 bg-white/95 text-sky-950 font-bold text-xs sm:text-sm rounded-full shadow-2xl border-2 border-sky-400">
        ✨ {sender} envió: <span className="text-sky-600">{name}</span>
      </div>
    </div>
  );
}
