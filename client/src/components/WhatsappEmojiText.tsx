import twemoji from '@twemoji/api';

interface WhatsappEmojiTextProps {
  text: string;
  color?: string;
}

export function WhatsappEmojiText({ text, color = '#1e293b' }: WhatsappEmojiTextProps) {
  const isOnlyEmojis = /^[\p{Extended_Pictographic}\s\uFE0F\u200D]+$/u.test(text.trim());

  const parsedHtml = twemoji.parse(text, {
    folder: 'svg',
    ext: '.svg',
    base: ['https:/', 'cdn.jsdelivr.net', 'gh', 'jdecked', 'twemoji@latest', 'assets', ''].join('/'),
    className: isOnlyEmojis
      ? 'inline-block w-10 h-10 mx-0.5 align-middle drop-shadow-sm'
      : 'inline-block w-5 h-5 mx-0.5 align-text-bottom'
  });

  return (
    <p
      style={{ color }}
      className="pl-2 mt-1 break-words font-medium text-[15px] leading-relaxed"
      dangerouslySetInnerHTML={{ __html: parsedHtml }}
    />
  );
}
