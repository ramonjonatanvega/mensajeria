export function MsnBuddiesLogo({ spinning = false, size = 36 }: { spinning?: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={spinning ? 'animate-msn-spin' : ''}
    >
      {/* Muñeco trasero (Verde MSN) */}
      <circle cx="38" cy="30" r="14" fill="#55c828" stroke="#ffffff" strokeWidth="3" />
      <path
        d="M14 76 C14 54, 62 54, 62 76 Z"
        fill="#55c828"
        stroke="#ffffff"
        strokeWidth="3"
      />
      {/* Muñeco delantero (Azul Windows Live) */}
      <circle cx="62" cy="38" r="15" fill="#1c95d6" stroke="#ffffff" strokeWidth="3" />
      <path
        d="M36 86 C36 62, 88 62, 88 86 Z"
        fill="#1c95d6"
        stroke="#ffffff"
        strokeWidth="3"
      />
    </svg>
  );
}

export function MsnStatusGem({ status }: { status: 'online' | 'busy' | 'away' | 'offline' }) {
  const styles = {
    online: 'bg-radial from-[#a3f77b] via-[#4cc417] to-[#2b8a06] border-[#1f6603]',
    busy: 'bg-radial from-[#ff9494] via-[#e61919] to-[#990000] border-[#660000]',
    away: 'bg-radial from-[#ffe082] via-[#f59e0b] to-[#b45309] border-[#78350f]',
    offline: 'bg-radial from-[#e5e7eb] via-[#9ca3af] to-[#4b5563] border-[#374151]'
  };

  return (
    <span
      className={`inline-block w-3 h-3 rounded-full border shadow-xs shrink-0 ${styles[status]}`}
    />
  );
}
