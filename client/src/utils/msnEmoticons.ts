export const MSN_EMOTICONS: Record<string, string> = {
  ':)': '😊', ':-)': '😊',
  ':D': '😃', ':-D': '😃', ':d': '😃',
  ';)': '😉', ';-)': '😉',
  ':O': '😮', ':-O': '😮', ':o': '😮',
  ':P': '😛', ':-P': '😛', ':p': '😛',
  '(H)': '😎', '(h)': '😎',
  ':@': '😡', ':-@': '😡',
  ':S': '😖', ':-S': '😖', ':s': '😖',
  ':$': '😳', ':-$': '😳',
  ':(': '☹️', ':-(': '☹️',
  ":'(": '😢',
  ':|': '😐', ':-|': '😐',
  '(6)': '😈',
  '(A)': '😇', '(a)': '😇',
  '(L)': '❤️', '(l)': '❤️',
  '(U)': '💔', '(u)': '💔',
  '(M)': 'Ⓜ️', '(m)': 'Ⓜ️',
  '(@)': '🐱',
  '(&)': '🐶',
  '(S)': '🌙', '(s)': '🌙',
  '(*)': '⭐',
  '(~)': '🎞️',
  '(8)': '🎵',
  '(E)': '✉️', '(e)': '✉️',
  '(F)': '🌹', '(f)': '🌹',
  '(W)': '🥀', '(w)': '🥀',
  '(O)': '⏰', '(o)': '⏰',
  '(K)': '💋', '(k)': '💋',
  '(G)': '🎁', '(g)': '🎁',
  '(^)': '🎂',
  '(P)': '📷', '(p)': '📷',
  '(I)': '💡', '(i)': '💡',
  '(C)': '☕', '(c)': '☕',
  '(T)': '☎️', '(t)': '☎️',
  '({)': '🤗',
  '(})': '🫂',
  '(B)': '🍺', '(b)': '🍺',
  '(D)': '🍸', '(d)': '🍸',
  '(Z)': '👦', '(z)': '👦',
  '(X)': '👧', '(x)': '👧',
  '(Y)': '👍', '(y)': '👍',
  '(N)': '👎', '(n)': '👎',
  ':[': '🧛', ':-[': '🧛',
  '(sn)': '🐌',
  '(bah)': '🐑',
  '(tu)': '🐢',
  '(pi)': '🍕',
  '(so)': '⚽',
  '(au)': '🚗',
  '(ap)': '✈️',
  '(um)': '☂️',
  '(ip)': '🏝️',
  '(co)': '💻',
  '(mp)': '📱',
  '(st)': '⛈️',
  '(li)': '⚡',
  '(mo)': '💰'
};

export interface MsnWinkItem {
  id: string;
  name: string;
  emoji: string;
  hex: string;
  sound: 'kiss' | 'boom' | 'magic' | 'laugh' | 'party';
}

export function getAnimatedWinkUrl(hex: string): string {
  const host = 'fonts' + '.gstatic.com';
  return ['https:/', host, 's', 'e', 'notoemoji', 'latest', hex, '512.webp'].join('/');
}


export const MSN_WINKS: MsnWinkItem[] = [
  { id: 'kiss', name: 'Beso en el cristal', emoji: '💋', hex: '1f48b', sound: 'kiss' },
  { id: 'water', name: 'Salpicadura de agua', emoji: '💦', hex: '1f4a6', sound: 'boom' },
  { id: 'bomb', name: 'Bomba explosiva', emoji: '💣', hex: '1f4a3', sound: 'boom' },
  { id: 'love', name: 'Corazón latiendo', emoji: '💖', hex: '1f496', sound: 'magic' },
  { id: 'laugh', name: 'Risa contagiosa', emoji: '🤣', hex: '1f923', sound: 'laugh' },
  { id: 'pig', name: 'Cerdito MSN', emoji: '🐷', hex: '1f437', sound: 'party' },
  { id: 'fire', name: 'Chat en llamas', emoji: '🔥', hex: '1f525', sound: 'boom' },
  { id: 'party', name: '¡Fiesta MSN!', emoji: '🎉', hex: '1f389', sound: 'party' },
  { id: 'cry', name: 'Llanto dramático', emoji: '😭', hex: '1f62d', sound: 'laugh' },
  { id: 'devil', name: 'Diablillo travieso', emoji: '😈', hex: '1f608', sound: 'magic' },
  { id: 'ghost', name: '¡Booo! Fantasma', emoji: '👻', hex: '1f47b', sound: 'magic' },
  { id: 'clap', name: 'Ovación de aplausos', emoji: '👏', hex: '1f44f', sound: 'party' },
  { id: 'rocket', name: 'Despegue espacial', emoji: '🚀', hex: '1f680', sound: 'boom' },
  { id: 'bolt', name: 'Descarga eléctrica', emoji: '⚡', hex: '26a1', sound: 'boom' },
  { id: 'mindblown', name: 'Cabeza explotando', emoji: '🤯', hex: '1f92f', sound: 'boom' },
  { id: 'hearteyes', name: 'Enamorado', emoji: '😍', hex: '1f60d', sound: 'kiss' },
  { id: 'knock', name: 'Golpe en pantalla', emoji: '👊', hex: '1f44a', sound: 'boom' },
  { id: 'birthday', name: 'Cumpleaños MSN', emoji: '🥳', hex: '1f973', sound: 'party' },
  { id: 'skull', name: 'Calavera', emoji: '💀', hex: '1f480', sound: 'magic' },
  { id: 'music', name: 'Ritmo musical', emoji: '🎵', hex: '1f3b5', sound: 'party' }
];

export function parseMsnEmoticons(text: string): string {
  let result = text;
  const entries = Object.entries(MSN_EMOTICONS).sort((a, b) => b[0].length - a[0].length);
  for (const [shortcut, emoji] of entries) {
    const escaped = shortcut.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(escaped, 'g'), emoji);
  }
  return result;
}
