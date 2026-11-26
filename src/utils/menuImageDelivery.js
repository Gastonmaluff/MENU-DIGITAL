// Match Storage objects independently of their revocable download token.
export const getStorageImageKey = (source) => {
  try {
    const url = new URL(source);
    if (url.protocol !== 'https:' || url.hostname !== 'firebasestorage.googleapis.com') return '';
    const match = url.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
    return match ? `${match[1]}/${decodeURIComponent(match[2])}` : '';
  } catch {
    return '';
  }
};

export const resolveMenuImage = (source, { mode, variants, baseUrl }) => {
  if (mode === 'original') return source;
  const key = getStorageImageKey(source);
  const variant = key && Object.hasOwn(variants, key) ? variants[key] : '';
  if (!variant || !/^assets\/menu-optimized\/[a-f0-9]+\.webp$/.test(variant)) return source;
  return `${baseUrl.replace(/\/$/, '')}/${variant}`;
};
