const STORAGE_PRIV_KEY = 'kovio_e2ee_private_jwk';
const STORAGE_PUB_KEY = 'kovio_e2ee_public_jwk';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function getOrCreateE2EEKeys(): Promise<{
  privateKey: CryptoKey;
  publicKeyJwk: string;
}> {
  const savedPriv = localStorage.getItem(STORAGE_PRIV_KEY);
  const savedPub = localStorage.getItem(STORAGE_PUB_KEY);

  if (savedPriv && savedPub) {
    try {
      const privateKey = await window.crypto.subtle.importKey(
        'jwk',
        JSON.parse(savedPriv),
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveKey']
      );
      return { privateKey, publicKeyJwk: savedPub };
    } catch {
      localStorage.removeItem(STORAGE_PRIV_KEY);
      localStorage.removeItem(STORAGE_PUB_KEY);
    }
  }

  const keyPair = await window.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey']
  );

  const exportedPriv = await window.crypto.subtle.exportKey('jwk', keyPair.privateKey);
  const exportedPub = await window.crypto.subtle.exportKey('jwk', keyPair.publicKey);

  const publicKeyJwk = JSON.stringify(exportedPub);
  localStorage.setItem(STORAGE_PRIV_KEY, JSON.stringify(exportedPriv));
  localStorage.setItem(STORAGE_PUB_KEY, publicKeyJwk);

  return { privateKey: keyPair.privateKey, publicKeyJwk };
}
async function deriveSharedAesKey(
  myPrivateKey: CryptoKey,
  peerPublicKeyJwk: string
): Promise<CryptoKey> {
  const peerPublicKey = await window.crypto.subtle.importKey(
    'jwk',
    JSON.parse(peerPublicKeyJwk),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  return window.crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerPublicKey },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptMessageE2EE(
  plainText: string,
  myPrivateKey: CryptoKey,
  peerPublicKeyJwk: string
): Promise<string> {
  if (!plainText) return '';
  const sharedKey = await deriveSharedAesKey(myPrivateKey, peerPublicKeyJwk);
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plainText);

  const cipherBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    sharedKey,
    encoded
  );

  return JSON.stringify({
    e2ee: true,
    iv: arrayBufferToBase64(iv.buffer),
    ct: arrayBufferToBase64(cipherBuffer)
  });
}

export async function decryptMessageE2EE(
  payloadText: string,
  myPrivateKey: CryptoKey | null,
  peerPublicKeyJwk?: string
): Promise<string> {
  if (!payloadText || !payloadText.startsWith('{"e2ee":true')) {
    return payloadText;
  }
  if (!myPrivateKey || !peerPublicKeyJwk) {
    return '🔒 [Mensaje cifrado — esperando clave del contacto]';
  }

  try {
    const parsed = JSON.parse(payloadText) as { e2ee: boolean; iv: string; ct: string };
    const sharedKey = await deriveSharedAesKey(myPrivateKey, peerPublicKeyJwk);
    const decryptedBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(base64ToArrayBuffer(parsed.iv)) },
      sharedKey,
      base64ToArrayBuffer(parsed.ct)
    );
    return new TextDecoder().decode(decryptedBuffer);
  } catch {
    return '🔒 [No se pudo descifrar este mensaje con la clave actual]';
  }
}
