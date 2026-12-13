export function MsnAvatar({ name, className = "w-20 h-20" }: { name: string; className?: string }) {
  const colors = ['#0284c7', '#059669', '#d97706', '#7c3aed', '#db2777'];
  const color = colors[(name || 'M').charCodeAt(0) % colors.length];
  return (
    <svg viewBox="0 0 100 100" className={className + " rounded-xl bg-sky-100"}>
      <circle cx="50" cy="36" r="18" fill={color} />
      <path d="M22 86 C22 64, 78 64, 78 86 Z" fill={color} />
    </svg>
  );
}
