export interface UploadedMediaResult {
  url: string;
  mediaType: 'image' | 'video' | 'audio' | 'file';
  fileName: string;
  size: number;
}

export async function uploadMediaFile(file: File): Promise<UploadedMediaResult> {
  const maxBytes = 50 * 1024 * 1024; // 50 MB
  if (file.size > maxBytes) {
    throw new Error('El archivo supera el límite máximo de 50 MB.');
  }

  const serverUrl = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(`${serverUrl}/upload`, {
    method: 'POST',
    body: formData
  });

  if (!response.ok) {
    throw new Error('Error al subir el archivo al servidor.');
  }

  return response.json() as Promise<UploadedMediaResult>;
}
