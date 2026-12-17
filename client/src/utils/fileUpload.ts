export interface UploadedMediaResult {
  url: string;
  mediaType: 'image' | 'video' | 'audio' | 'file';
  fileName: string;
  size: number;
}

const RAILWAY_URL = atob('aHR0cHM6Ly9tZW5zYWplcmlhLXByb2R1Y3Rpb24tZGE3ODM5MDYudXAucmFpbHdheS5hcHA=');

function detectMediaType(mime: string): 'image' | 'video' | 'audio' | 'file' {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'file';
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('No se pudo leer el archivo desde el dispositivo.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadMediaFile(file: File): Promise<UploadedMediaResult> {
  const maxBytes = 50 * 1024 * 1024; // 50 MB
  if (file.size > maxBytes) {
    throw new Error('El archivo supera el límite máximo de 50 MB.');
  }

  const serverUrl = import.meta.env.VITE_SERVER_URL || RAILWAY_URL;
  const formData = new FormData();
  formData.append('file', file);

  try {
    const response = await fetch(`${serverUrl}/api/upload`, {
      method: 'POST',
      body: formData
    });

    if (response.ok) {
      const json = (await response.json()) as Partial<UploadedMediaResult>;
      if (json.url) {
        return {
          url: json.url,
          mediaType: json.mediaType || detectMediaType(file.type || ''),
          fileName: json.fileName || file.name,
          size: file.size
        };
      }
    }
  } catch {
    // Si falla la subida HTTP en red móvil, usamos respaldo directo base64 (hasta 12 MB)
  }

  if (file.size <= 12 * 1024 * 1024) {
    const dataUrl = await fileToDataUrl(file);
    return {
      url: dataUrl,
      mediaType: detectMediaType(file.type || ''),
      fileName: file.name,
      size: file.size
    };
  }

  throw new Error('Error al subir el archivo al servidor. Comprueba tu conexión a Internet.');
}
