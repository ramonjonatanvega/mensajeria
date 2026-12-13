import React, { useRef, useState, useEffect } from 'react';
import { Eraser, Send, X } from 'lucide-react';

interface HandwritingPadProps {
  onSendDrawing: (dataUrl: string) => void;
  onClose: () => void;
}

export function HandwritingPad({ onSendDrawing, onClose }: HandwritingPadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [color, setColor] = useState('#0284c7');
  const [lineWidth, setLineWidth] = useState(3);

  // Ajusta la resolución interna del canvas al tamaño real en pantalla (evita desfases)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(dpr, dpr);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }
  }, []);

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  };

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
  };

  const draw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isDrawing) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      setIsDrawing(false);
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const handleSend = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    onSendDrawing(canvas.toDataURL('image/png'));
    clearCanvas();
    onClose();
  };

  return (
    <div className="bg-sky-100/95 border-t border-sky-300 p-2.5 flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-bold text-sky-900">✍️ Escritura a mano:</span>
          {['#0284c7', '#e11d48', '#16a34a', '#1e293b', '#9333ea'].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              style={{ backgroundColor: c }}
              className={`w-5 h-5 rounded-full cursor-pointer border-2 ${color === c ? 'border-white ring-2 ring-sky-500 scale-110' : 'border-transparent'}`}
            />
          ))}
          <div className="h-4 w-[1px] bg-sky-300 mx-1" />
          {[2, 4, 7].map((size) => (
            <button
              key={size}
              type="button"
              onClick={() => setLineWidth(size)}
              className={`px-1.5 py-0.5 text-[10px] font-bold rounded cursor-pointer ${lineWidth === size ? 'bg-sky-600 text-white' : 'bg-white text-sky-900 border border-sky-200'}`}
            >
              {size === 2 ? 'Fino' : size === 4 ? 'Medio' : 'Grueso'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={clearCanvas} className="px-2 py-1 text-xs bg-white hover:bg-gray-100 border border-gray-300 rounded flex items-center gap-1 cursor-pointer">
            <Eraser className="w-3.5 h-3.5" /> Borrar
          </button>
          <button type="button" onClick={onClose} className="p-1 text-gray-600 hover:bg-red-100 hover:text-red-600 rounded cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <canvas
        ref={canvasRef}
        onPointerDown={startDraw}
        onPointerMove={draw}
        onPointerUp={stopDraw}
        onPointerCancel={stopDraw}
        className="w-full h-36 bg-white rounded-lg border-2 border-sky-300 cursor-crosshair touch-none shadow-inner"
      />

      <div className="flex justify-end">
        <button type="button" onClick={handleSend} className="px-4 py-1.5 msn-btn-glossy text-sky-950 font-bold text-xs rounded-md flex items-center gap-1 cursor-pointer">
          <Send className="w-3.5 h-3.5" /> Enviar dibujo
        </button>
      </div>
    </div>
  );
}
