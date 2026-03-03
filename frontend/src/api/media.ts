export const mediaApi = {
  upload: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);

    const token = localStorage.getItem('session_token');
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const response = await fetch('/api/upload/media', {
      method: 'POST',
      headers,
      body: formData,
    });

    const data = await response.json() as { media_url: string; media_type: 'image' | 'video' | 'file' };
    if (!response.ok) {
      throw new Error((data as unknown as { error?: { message?: string } }).error?.message || 'Upload failed');
    }

    return data;
  },
};
