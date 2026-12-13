interface KovioLogoProps {
  isConnected: boolean;
}

export function KovioLogo({ isConnected }: KovioLogoProps) {
  return (
    <div className="relative w-40 h-36 rounded-[30px] p-1 bg-gradient-to-b from-white via-[#e6f6ff] to-[#bae6fd] shadow-[0_14px_30px_rgba(2,132,199,0.28),inset_0_2px_4px_rgba(255,255,255,1),0_0_0_2px_rgba(255,255,255,0.95)] flex items-center justify-center overflow-hidden select-none">
      {/* Reflejo cristalino superior tipo Frutiger Aero */}
      <div className="absolute -top-8 -left-6 w-52 h-22 bg-gradient-to-b from-white/95 via-white/40 to-transparent rounded-full -rotate-12 pointer-events-none z-20" />

      <svg viewBox="0 0 280 230" className="w-full h-full">
        <defs>
          {/* Sombra y relieve 3D suave para cada astronauta */}
          <filter id="sticker3d" x="-15%" y="-15%" width="130%" height="130%">
            <feDropShadow dx="0" dy="5" stdDeviation="3.5" floodColor="#0369a1" floodOpacity="0.28" />
          </filter>

          {/* Resplandor neón para la onda sonora */}
          <filter id="neonGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* Fondo interior */}
          <radialGradient id="aeroBg" cx="50%" cy="42%" r="60%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="65%" stopColor="#e0f4ff" />
            <stop offset="100%" stopColor="#bae6fd" />
          </radialGradient>

          {/* Planeta Tierra translúcido */}
          <radialGradient id="globeSphere" cx="38%" cy="30%" r="68%">
            <stop offset="0%" stopColor="#e0f2fe" />
            <stop offset="45%" stopColor="#7dd3fc" />
            <stop offset="85%" stopColor="#0284c7" />
            <stop offset="100%" stopColor="#0369a1" />
          </radialGradient>

          {/* Relieve 3D Azul (luz -> medio -> sombra) */}
          <radialGradient id="blue3D" cx="32%" cy="25%" r="75%">
            <stop offset="0%" stopColor="#e0f2fe" />
            <stop offset="30%" stopColor="#60a5fa" />
            <stop offset="72%" stopColor="#0284c7" />
            <stop offset="100%" stopColor="#1e3a8a" />
          </radialGradient>

          {/* Relieve 3D Verde (luz -> medio -> sombra) */}
          <radialGradient id="green3D" cx="32%" cy="25%" r="75%">
            <stop offset="0%" stopColor="#dcfce7" />
            <stop offset="30%" stopColor="#4ade80" />
            <stop offset="72%" stopColor="#16a34a" />
            <stop offset="100%" stopColor="#14532d" />
          </radialGradient>

          {/* Visor cristal oscuro */}
          <linearGradient id="visorDark" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#071120" />
            <stop offset="60%" stopColor="#162b4d" />
            <stop offset="100%" stopColor="#0c4a6e" />
          </linearGradient>
        </defs>

        <rect x="3" y="3" width="274" height="224" rx="44" fill="url(#aeroBg)" />

        {/* Burbujas y destellos */}
        <circle cx="88" cy="36" r="6" fill="#ffffff" stroke="#7dd3fc" strokeWidth="1" opacity="0.85" />
        <circle cx="195" cy="38" r="5" fill="#ffffff" stroke="#86efac" strokeWidth="1" opacity="0.85" />
        <circle cx="72" cy="188" r="5" fill="#ffffff" opacity="0.8" />
        <circle cx="208" cy="186" r="6" fill="#ffffff" opacity="0.8" />

        {/* ================= PLANETA TIERRA CENTRAL ================= */}
        <g transform="translate(140, 112)">
          <circle cx="0" cy="0" r="64" fill="url(#globeSphere)" stroke="#ffffff" strokeWidth="2.5" opacity="0.9" />
          {/* Continentes suaves */}
          <path d="M-38 -32 C-18 -42, 4 -30, 10 -14 C16 2, -2 18, -18 22 C-34 26, -48 6, -38 -32 Z" fill="#bae6fd" opacity="0.65" />
          <path d="M16 -12 C34 -18, 52 -2, 46 18 C40 36, 18 40, 10 24 Z" fill="#a7f3d0" opacity="0.6" />
          {/* Anillos orbitales luminosos */}
          <ellipse cx="0" cy="2" rx="88" ry="26" fill="none" stroke="#ffffff" strokeWidth="1.8" opacity="0.75" transform="rotate(-18)" />
          <ellipse cx="0" cy="2" rx="84" ry="24" fill="none" stroke="#7dd3fc" strokeWidth="1.5" opacity="0.7" transform="rotate(14)" />

          {/* Onda sonora brillante cruzando el planeta */}
          <path
            d="M-58 4 L-32 4 L-24 -12 L-16 18 L-8 -22 L0 24 L8 -16 L16 12 L24 -4 L58 -4"
            fill="none"
            stroke="#e0f2fe"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            filter="url(#neonGlow)"
          />

          {/* Bocadillos translúcidos sobre el planeta */}
          <g transform="translate(-38, -42)">
            <rect x="0" y="0" width="24" height="20" rx="6" fill="#ffffff" fillOpacity="0.75" stroke="#38bdf8" strokeWidth="1.4" />
            <circle cx="12" cy="10" r="5.5" fill="none" stroke="#0284c7" strokeWidth="1.4" />
            <path d="M9.5 11 Q12 13.5 14.5 11" fill="none" stroke="#0284c7" strokeWidth="1.4" strokeLinecap="round" />
          </g>
          <g transform="translate(22, -32)">
            <rect x="0" y="0" width="22" height="19" rx="6" fill="#ffffff" fillOpacity="0.75" stroke="#22c55e" strokeWidth="1.4" />
            <path d="M9 13 V7 L15 5.5 V11.5" fill="none" stroke="#16a34a" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="7.5" cy="13" r="1.8" fill="#16a34a" />
            <circle cx="13.5" cy="11.5" r="1.8" fill="#16a34a" />
          </g>
        </g>
        {/* ================= ASTRONAUTA AZUL (FLOTANDO A LA IZQUIERDA) ================= */}
        <g
          filter="url(#sticker3d)"
          style={{
            transform: isConnected ? 'translate(8px, -2px)' : 'translate(-12px, 6px)',
            transition: 'transform 0.5s cubic-bezier(0.34, 1.56, 0.64, 1)'
          }}
        >
          {/* Mochila */}
          <rect x="20" y="102" width="16" height="40" rx="8" fill="url(#blue3D)" stroke="#16324f" strokeWidth="2.2" />

          {/* Pierna trasera flexionada */}
          <path
            d="M42 146 L26 164 Q20 172 30 178 L42 174"
            fill="url(#blue3D)"
            stroke="#16324f"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <ellipse cx="32" cy="176" rx="12" ry="8" fill="url(#blue3D)" stroke="#16324f" strokeWidth="2.2" transform="rotate(-25 32 176)" />

          {/* Pierna delantera flotando */}
          <path
            d="M64 150 L58 178 Q56 188 68 188 L76 182 L78 152 Z"
            fill="url(#blue3D)"
            stroke="#16324f"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <ellipse cx="67" cy="187" rx="13" ry="8.5" fill="url(#blue3D)" stroke="#16324f" strokeWidth="2.2" />
          {/* Brillo en la bota */}
          <ellipse cx="64" cy="184" rx="6" ry="2.5" fill="#ffffff" opacity="0.65" />

          {/* Torso con relieve 3D */}
          <rect x="36" y="102" width="46" height="52" rx="20" fill="url(#blue3D)" stroke="#16324f" strokeWidth="2.2" />
          {/* Cinturón blanco con hebilla */}
          <rect x="37" y="135" width="44" height="8" rx="4" fill="#e0f2fe" stroke="#16324f" strokeWidth="1.8" />
          <rect x="55" y="133.5" width="10" height="11" rx="3" fill="#38bdf8" stroke="#16324f" strokeWidth="1.8" />
          {/* Panel del pecho */}
          <rect x="52" y="112" width="22" height="16" rx="5" fill="#e0f2fe" stroke="#16324f" strokeWidth="1.8" />
          <circle cx="58" cy="120" r="2.5" fill="#0ea5e9" />
          <circle cx="67" cy="120" r="2.5" fill="#22c55e" />

          {/* Brazo izquierdo (atrás) */}
          <path
            d="M38 112 Q22 126 26 142 Q28 148 36 144 Q42 136 44 124"
            fill="url(#blue3D)"
            stroke="#16324f"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <circle cx="30" cy="144" r="7.5" fill="#bae6fd" stroke="#16324f" strokeWidth="2.2" />

          {/* Brazo derecho saludando hacia el planeta */}
          <path
            d={isConnected ? 'M78 112 Q96 106 108 98 Q114 94 110 88 Q102 86 80 102' : 'M78 114 Q94 128 88 142 Q84 146 78 140'}
            fill="url(#blue3D)"
            stroke="#16324f"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <circle cx={isConnected ? 110 : 84} cy={isConnected ? 92 : 142} r="7.5" fill="#bae6fd" stroke="#16324f" strokeWidth="2.2" />

          {/* CASCO GRANDE AZUL */}
          <circle cx="62" cy="70" r="36" fill="url(#blue3D)" stroke="#16324f" strokeWidth="2.4" />
          {/* Reflejo blanco superior del casco */}
          <path d="M40 48 Q62 34 84 48" fill="none" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" opacity="0.7" />
          {/* Orejeras circulares */}
          <circle cx="25" cy="70" r="8" fill="#7dd3fc" stroke="#16324f" strokeWidth="2.2" />
          <circle cx="99" cy="70" r="8" fill="#7dd3fc" stroke="#16324f" strokeWidth="2.2" />

          {/* Visor oscuro con brillo cristal */}
          <rect x="35" y="50" width="54" height="38" rx="19" fill="url(#visorDark)" stroke="#16324f" strokeWidth="2.2" />
          <path d="M43 57 Q62 51 81 57" fill="none" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" opacity="0.75" />
          <ellipse cx="45" cy="63" rx="4" ry="2" fill="#ffffff" opacity="0.65" transform="rotate(-22 45 63)" />

          {/* Ojitos brillantes y sonrisa */}
          <circle cx="51" cy="71" r="4" fill="#7dd3fc" />
          <circle cx="52.5" cy="69.5" r="1.5" fill="#ffffff" />
          <circle cx="73" cy="71" r="4" fill="#7dd3fc" />
          <circle cx="74.5" cy="69.5" r="1.5" fill="#ffffff" />
          <path d="M58 76 Q62 80 66 76" fill="none" stroke="#7dd3fc" strokeWidth="2.4" strokeLinecap="round" />
        </g>

        {/* ================= ASTRONAUTA VERDE (FLOTANDO A LA DERECHA) ================= */}
        <g
          filter="url(#sticker3d)"
          style={{
            transform: isConnected ? 'translate(-8px, -2px)' : 'translate(12px, 6px)',
            transition: 'transform 0.5s cubic-bezier(0.34, 1.56, 0.64, 1)'
          }}
        >
          {/* Mochila */}
          <rect x="244" y="102" width="16" height="40" rx="8" fill="url(#green3D)" stroke="#123822" strokeWidth="2.2" />

          {/* Pierna trasera flexionada */}
          <path
            d="M238 146 L254 164 Q260 172 250 178 L238 174"
            fill="url(#green3D)"
            stroke="#123822"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <ellipse cx="248" cy="176" rx="12" ry="8" fill="url(#green3D)" stroke="#123822" strokeWidth="2.2" transform="rotate(25 248 176)" />

          {/* Pierna delantera flotando */}
          <path
            d="M216 150 L222 178 Q224 188 212 188 L204 182 L202 152 Z"
            fill="url(#green3D)"
            stroke="#123822"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <ellipse cx="213" cy="187" rx="13" ry="8.5" fill="url(#green3D)" stroke="#123822" strokeWidth="2.2" />
          <ellipse cx="210" cy="184" rx="6" ry="2.5" fill="#ffffff" opacity="0.65" />

          {/* Torso con relieve 3D */}
          <rect x="198" y="102" width="46" height="52" rx="20" fill="url(#green3D)" stroke="#123822" strokeWidth="2.2" />
          {/* Cinturón blanco con hebilla */}
          <rect x="199" y="135" width="44" height="8" rx="4" fill="#dcfce7" stroke="#123822" strokeWidth="1.8" />
          <rect x="215" y="133.5" width="10" height="11" rx="3" fill="#4ade80" stroke="#123822" strokeWidth="1.8" />
          {/* Panel del pecho */}
          <rect x="206" y="112" width="22" height="16" rx="5" fill="#dcfce7" stroke="#123822" strokeWidth="1.8" />
          <circle cx="213" cy="120" r="2.5" fill="#22c55e" />
          <circle cx="222" cy="120" r="2.5" fill="#0ea5e9" />

          {/* Brazo derecho (atrás) */}
          <path
            d="M242 112 Q258 126 254 142 Q252 148 244 144 Q238 136 236 124"
            fill="url(#green3D)"
            stroke="#123822"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <circle cx="250" cy="144" r="7.5" fill="#bbf7d0" stroke="#123822" strokeWidth="2.2" />

          {/* Brazo izquierdo saludando hacia el planeta */}
          <path
            d={isConnected ? 'M202 112 Q184 106 172 98 Q166 94 170 88 Q178 86 200 102' : 'M202 114 Q186 128 192 142 Q196 146 202 140'}
            fill="url(#green3D)"
            stroke="#123822"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <circle cx={isConnected ? 170 : 196} cy={isConnected ? 92 : 142} r="7.5" fill="#bbf7d0" stroke="#123822" strokeWidth="2.2" />

          {/* CASCO GRANDE VERDE */}
          <circle cx="218" cy="70" r="36" fill="url(#green3D)" stroke="#123822" strokeWidth="2.4" />
          <path d="M196 48 Q218 34 240 48" fill="none" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" opacity="0.7" />
          <circle cx="181" cy="70" r="8" fill="#86efac" stroke="#123822" strokeWidth="2.2" />
          <circle cx="255" cy="70" r="8" fill="#86efac" stroke="#123822" strokeWidth="2.2" />

          {/* Visor oscuro con brillo cristal */}
          <rect x="191" y="50" width="54" height="38" rx="19" fill="url(#visorDark)" stroke="#123822" strokeWidth="2.2" />
          <path d="M199 57 Q218 51 237 57" fill="none" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" opacity="0.75" />
          <ellipse cx="201" cy="63" rx="4" ry="2" fill="#ffffff" opacity="0.65" transform="rotate(-22 201 63)" />

          {/* Ojitos brillantes y sonrisa */}
          <circle cx="207" cy="71" r="4" fill="#86efac" />
          <circle cx="208.5" cy="69.5" r="1.5" fill="#ffffff" />
          <circle cx="229" cy="71" r="4" fill="#86efac" />
          <circle cx="230.5" cy="69.5" r="1.5" fill="#ffffff" />
          <path d="M214 76 Q218 80 222 76" fill="none" stroke="#86efac" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      </svg>
    </div>
  );
}

export function KovioLoadingAstronauts() {
  return (
    <div className="flex flex-col items-center justify-center py-6 select-none">
      <style>{`
        @keyframes orbitBlue {
          0%   { transform: translate(-32px, 0px) scale(1.06); z-index: 20; }
          25%  { transform: translate(0px, 8px) scale(1.15); z-index: 20; }
          50%  { transform: translate(32px, 0px) scale(0.95); z-index: 10; }
          75%  { transform: translate(0px, -8px) scale(0.84); z-index: 10; }
          100% { transform: translate(-32px, 0px) scale(1.06); z-index: 20; }
        }
        @keyframes orbitGreen {
          0%   { transform: translate(32px, 0px) scale(0.95); z-index: 10; }
          25%  { transform: translate(0px, -8px) scale(0.84); z-index: 10; }
          50%  { transform: translate(-32px, 0px) scale(1.06); z-index: 20; }
          75%  { transform: translate(0px, 8px) scale(1.15); z-index: 20; }
          100% { transform: translate(32px, 0px) scale(0.95); z-index: 10; }
        }
      `}</style>

      {/* Escenario orbital 3D estilo MSN Messenger */}
      <div className="relative w-52 h-44 flex items-center justify-center">
        <div className="absolute w-44 h-16 rounded-full border-[2.5px] border-sky-300/60 bg-sky-100/25 shadow-inner translate-y-9 pointer-events-none" />

        {/* ASTRONAUTA AZUL ORBITANDO */}
        <div
          className="absolute w-28 h-36 flex items-center justify-center drop-shadow-[0_10px_14px_rgba(2,132,199,0.28)]"
          style={{ animation: 'orbitBlue 1.8s ease-in-out infinite' }}
        >
          <svg viewBox="0 0 120 165" className="w-full h-full">
            <defs>
              <radialGradient id="orbBlue3D" cx="32%" cy="25%" r="75%">
                <stop offset="0%" stopColor="#e0f2fe" />
                <stop offset="30%" stopColor="#60a5fa" />
                <stop offset="75%" stopColor="#0284c7" />
                <stop offset="100%" stopColor="#1e3a8a" />
              </radialGradient>
            </defs>
            <rect x="20" y="84" width="14" height="34" rx="7" fill="url(#orbBlue3D)" stroke="#16324f" strokeWidth="2" />
            <rect x="37" y="122" width="15" height="28" rx="7.5" fill="url(#orbBlue3D)" stroke="#16324f" strokeWidth="2" />
            <rect x="61" y="122" width="15" height="28" rx="7.5" fill="url(#orbBlue3D)" stroke="#16324f" strokeWidth="2" />
            <ellipse cx="44" cy="151" rx="11" ry="6.5" fill="url(#orbBlue3D)" stroke="#16324f" strokeWidth="2" />
            <ellipse cx="69" cy="151" rx="11" ry="6.5" fill="url(#orbBlue3D)" stroke="#16324f" strokeWidth="2" />
            <rect x="34" y="82" width="46" height="46" rx="18" fill="url(#orbBlue3D)" stroke="#16324f" strokeWidth="2" />
            <rect x="35" y="110" width="44" height="6.5" rx="3" fill="#e0f2fe" stroke="#16324f" strokeWidth="1.6" />
            <rect x="46" y="90" width="22" height="14" rx="4" fill="#e0f2fe" stroke="#16324f" strokeWidth="1.6" />
            <path d="M34 90 Q20 104 26 116" stroke="url(#orbBlue3D)" strokeWidth="11" strokeLinecap="round" fill="none" />
            <circle cx="26" cy="116" r="6.5" fill="#bae6fd" stroke="#16324f" strokeWidth="2" />
            <path d="M80 90 Q94 104 88 116" stroke="url(#orbBlue3D)" strokeWidth="11" strokeLinecap="round" fill="none" />
            <circle cx="88" cy="116" r="6.5" fill="#bae6fd" stroke="#16324f" strokeWidth="2" />
            <circle cx="57" cy="50" r="34" fill="url(#orbBlue3D)" stroke="#16324f" strokeWidth="2.2" />
            <path d="M37 30 Q57 18 77 30" fill="none" stroke="#ffffff" strokeWidth="3.5" strokeLinecap="round" opacity="0.7" />
            <circle cx="22" cy="50" r="7.5" fill="#7dd3fc" stroke="#16324f" strokeWidth="2" />
            <circle cx="92" cy="50" r="7.5" fill="#7dd3fc" stroke="#16324f" strokeWidth="2" />
            <rect x="32" y="31" width="50" height="35" rx="17.5" fill="#071120" stroke="#16324f" strokeWidth="2" />
            <path d="M40 37 Q57 32 74 37" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" opacity="0.75" fill="none" />
            <circle cx="47" cy="50" r="3.6" fill="#7dd3fc" />
            <circle cx="48.2" cy="48.8" r="1.3" fill="#ffffff" />
            <circle cx="67" cy="50" r="3.6" fill="#7dd3fc" />
            <circle cx="68.2" cy="48.8" r="1.3" fill="#ffffff" />
            <path d="M53 55 Q57 59 61 55" stroke="#7dd3fc" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          </svg>
        </div>

        {/* ASTRONAUTA VERDE ORBITANDO */}
        <div
          className="absolute w-28 h-36 flex items-center justify-center drop-shadow-[0_10px_14px_rgba(22,163,74,0.28)]"
          style={{ animation: 'orbitGreen 1.8s ease-in-out infinite' }}
        >
          <svg viewBox="0 0 120 165" className="w-full h-full">
            <defs>
              <radialGradient id="orbGreen3D" cx="32%" cy="25%" r="75%">
                <stop offset="0%" stopColor="#dcfce7" />
                <stop offset="30%" stopColor="#4ade80" />
                <stop offset="75%" stopColor="#16a34a" />
                <stop offset="100%" stopColor="#14532d" />
              </radialGradient>
            </defs>
            <rect x="86" y="84" width="14" height="34" rx="7" fill="url(#orbGreen3D)" stroke="#123822" strokeWidth="2" />
            <rect x="44" y="122" width="15" height="28" rx="7.5" fill="url(#orbGreen3D)" stroke="#123822" strokeWidth="2" />
            <rect x="68" y="122" width="15" height="28" rx="7.5" fill="url(#orbGreen3D)" stroke="#123822" strokeWidth="2" />
            <ellipse cx="51" cy="151" rx="11" ry="6.5" fill="url(#orbGreen3D)" stroke="#123822" strokeWidth="2" />
            <ellipse cx="76" cy="151" rx="11" ry="6.5" fill="url(#orbGreen3D)" stroke="#123822" strokeWidth="2" />
            <rect x="40" y="82" width="46" height="46" rx="18" fill="url(#orbGreen3D)" stroke="#123822" strokeWidth="2" />
            <rect x="41" y="110" width="44" height="6.5" rx="3" fill="#dcfce7" stroke="#123822" strokeWidth="1.6" />
            <rect x="52" y="90" width="22" height="14" rx="4" fill="#dcfce7" stroke="#123822" strokeWidth="1.6" />
            <path d="M40 90 Q26 104 32 116" stroke="url(#orbGreen3D)" strokeWidth="11" strokeLinecap="round" fill="none" />
            <circle cx="32" cy="116" r="6.5" fill="#bbf7d0" stroke="#123822" strokeWidth="2" />
            <path d="M86 90 Q100 104 94 116" stroke="url(#orbGreen3D)" strokeWidth="11" strokeLinecap="round" fill="none" />
            <circle cx="94" cy="116" r="6.5" fill="#bbf7d0" stroke="#123822" strokeWidth="2" />
            <circle cx="63" cy="50" r="34" fill="url(#orbGreen3D)" stroke="#123822" strokeWidth="2.2" />
            <path d="M43 30 Q63 18 83 30" fill="none" stroke="#ffffff" strokeWidth="3.5" strokeLinecap="round" opacity="0.7" />
            <circle cx="28" cy="50" r="7.5" fill="#86efac" stroke="#123822" strokeWidth="2" />
            <circle cx="98" cy="50" r="7.5" fill="#86efac" stroke="#123822" strokeWidth="2" />
            <rect x="38" y="31" width="50" height="35" rx="17.5" fill="#071120" stroke="#123822" strokeWidth="2" />
            <path d="M46 37 Q63 32 80 37" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" opacity="0.75" fill="none" />
            <circle cx="53" cy="50" r="3.6" fill="#86efac" />
            <circle cx="54.2" cy="48.8" r="1.3" fill="#ffffff" />
            <circle cx="73" cy="50" r="3.6" fill="#86efac" />
            <circle cx="74.2" cy="48.8" r="1.3" fill="#ffffff" />
            <path d="M59 55 Q63 59 67 55" stroke="#86efac" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          </svg>
        </div>
      </div>

      <p className="mt-3 text-sm font-extrabold bg-gradient-to-r from-[#0284c7] to-[#22c55e] bg-clip-text text-transparent animate-pulse">
        Iniciando sesión en Kovio+...
      </p>
      <p className="text-[11px] font-medium text-slate-500 mt-0.5">Conectando con tus amigos</p>
    </div>
  );
}

