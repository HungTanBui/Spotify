// Tự động detect URL hiện tại
function getCurrentURL() {
  if (typeof window !== "undefined") {
    // Bao gồm cả pathname để redirect chuẩn xác về /index.html
    return window.location.origin + window.location.pathname;
  }
  return "http://127.0.0.1:5500/index.html";
}

// Spotify API Configuration
const SPOTIFY_CONFIG = {
  CLIENT_ID: "424dc89a8f504c39a07c3d06946160d5",
  // Xóa CLIENT_SECRET vì Implicit Grant Flow không dùng đến nó ở Frontend
  DEFAULT_QUERY: "hoyomix",
  TRACKS_LIMIT: 16,
  SCOPES: [
    "streaming",
    "user-read-email",
    "user-read-private",
    "playlist-modify-public",
    "playlist-modify-private"
  ],
  get REDIRECT_URI() {
    return getCurrentURL();
  }
};

console.log(`
🎵 SPORTIFY WEB PLAYER
📝 Cấu hình OAuth:
- Client ID: ✅
- Redirect URI: ${SPOTIFY_CONFIG.REDIRECT_URI}
`);