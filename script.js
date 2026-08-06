let searchTimeout = null;
let currentTrackId = null;
let spotifyPlayer = null;
let spotifyDeviceId = null;
let isPlaying = false;
let currentVolume = 0.8;
let allTracks = [];
let accessToken = null;
let currentOffset = 0;
let currentQuery = '';
let playlistCount = 0;

document.addEventListener('DOMContentLoaded', () => {
  setGreeting();
  setupScrollEffect();
  setupSearch();
  setupUIHandlers();

  // Check for OAuth Code in URL
  const urlParams = new URLSearchParams(window.location.search);
  const code = urlParams.get('code');

  if (code) {
    exchangeCodeForToken(code);
  } else if (localStorage.getItem('spotify_access_token')) {
    accessToken = localStorage.getItem('spotify_access_token');
    document.getElementById('login-overlay').classList.add('hidden');
    // SDK initialization will happen in onSpotifyWebPlaybackSDKReady
  } else {
    // Show login overlay
    document.getElementById('login-overlay').classList.remove('hidden');
    document.getElementById('btn-login').addEventListener('click', handleSpotifyLogin);
  }
});

function generateRandomString(length) {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  for (let i = 0; i < length; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}

async function generateCodeChallenge(codeVerifier) {
  const encoder = new TextEncoder();
  const data = encoder.encode(codeVerifier);
  const digest = await window.crypto.subtle.digest('SHA-256', data);

  return btoa(String.fromCharCode.apply(null, [...new Uint8Array(digest)]))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function handleSpotifyLogin() {
  const verifier = generateRandomString(128);
  localStorage.setItem('spotify_verifier', verifier);
  const challenge = await generateCodeChallenge(verifier);

  const scopes = SPOTIFY_CONFIG.SCOPES.join(' ');
  const url = `https://accounts.spotify.com/authorize?client_id=${SPOTIFY_CONFIG.CLIENT_ID}&response_type=code&redirect_uri=${encodeURIComponent(SPOTIFY_CONFIG.REDIRECT_URI)}&scope=${encodeURIComponent(scopes)}&code_challenge_method=S256&code_challenge=${challenge}&show_dialog=true`;
  window.location.href = url;
}

async function exchangeCodeForToken(code) {
  const verifier = localStorage.getItem('spotify_verifier');
  const body = new URLSearchParams({
    client_id: SPOTIFY_CONFIG.CLIENT_ID,
    grant_type: 'authorization_code',
    code: code,
    redirect_uri: SPOTIFY_CONFIG.REDIRECT_URI,
    code_verifier: verifier
  });

  try {
    const response = await axios.post('https://accounts.spotify.com/api/token', body, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });
    accessToken = response.data.access_token;
    localStorage.setItem('spotify_access_token', accessToken);

    // Xóa code khỏi URL để tránh fetch lỗi khi F5
    window.history.replaceState({}, document.title, window.location.pathname);
    document.getElementById('login-overlay').classList.add('hidden');

    // Tải lại trang để SDK nhận token
    window.location.reload();
  } catch (err) {
    console.error('Lỗi lấy token:', err);
    localStorage.removeItem('spotify_access_token');
    window.location.href = window.location.pathname; // Reset
  }
}

window.onSpotifyWebPlaybackSDKReady = () => {
  if (!accessToken) return;

  spotifyPlayer = new Spotify.Player({
    name: 'ArtistAutrian Web Player',
    getOAuthToken: cb => { cb(accessToken); },
    volume: currentVolume
  });

  // Error handling
  spotifyPlayer.addListener('initialization_error', ({ message }) => { console.error(message); renderError("Lỗi khởi tạo SDK"); });
  spotifyPlayer.addListener('authentication_error', ({ message }) => {
    console.error(message);
    localStorage.removeItem('spotify_access_token');
    handleSpotifyLogin();
  });
  spotifyPlayer.addListener('account_error', ({ message }) => {
    console.error(message);
    renderError("Bạn cần tài khoản Spotify Premium để sử dụng tính năng phát nhạc!");
  });
  spotifyPlayer.addListener('playback_error', ({ message }) => { console.error(message); });

  // Playback status updates
  spotifyPlayer.addListener('player_state_changed', state => {
    if (!state) return;

    isPlaying = !state.paused;
    updatePlayButtonUI(isPlaying);

    // Update track info
    const track = state.track_window.current_track;
    if (track) {
      document.getElementById('player-track-name').textContent = track.name;
      document.getElementById('player-artist-name').textContent = track.artists.map(a => a.name).join(', ');
      if (track.album.images.length > 0) {
        document.getElementById('player-art').src = track.album.images[0].url;
      }
    }
  });

  // Ready
  spotifyPlayer.addListener('ready', ({ device_id }) => {
    console.log('Ready with Device ID', device_id);
    spotifyDeviceId = device_id;

    // Once player is ready, fetch initial data
    currentQuery = SPOTIFY_CONFIG.DEFAULT_QUERY;
    fetchAndRender(currentQuery);

    setupPlayerControls();

    // Custom progress updater
    setInterval(() => {
      if (isPlaying && spotifyPlayer) {
        spotifyPlayer.getCurrentState().then(state => {
          if (!state) return;
          updateProgress(state.position, state.duration);
        });
      }
    }, 1000);
  });

  // Not Ready
  spotifyPlayer.addListener('not_ready', ({ device_id }) => {
    console.log('Device ID has gone offline', device_id);
  });

  spotifyPlayer.connect();
};

function setGreeting() {
  const hour = new Date().getHours();
  let greeting = 'Good evening';
  if (hour >= 5 && hour < 12) greeting = 'Good morning';
  else if (hour >= 12 && hour < 18) greeting = 'Good afternoon';

  const el = document.getElementById('hero-greeting');
  if (el) el.textContent = greeting;
}

function setupScrollEffect() {
  const scrollArea = document.getElementById('content-scroll');
  const topbar = document.getElementById('topbar');

  if (scrollArea && topbar) {
    scrollArea.addEventListener('scroll', () => {
      if (scrollArea.scrollTop > 50) {
        topbar.classList.add('scrolled');
      } else {
        topbar.classList.remove('scrolled');
      }
    });
  }
}

function focusSearch(e) {
  e.preventDefault();
  const input = document.getElementById('input-search');
  if (input) input.focus();
}

function setupSearch() {
  const input = document.getElementById('input-search');
  if (!input) return;

  input.addEventListener('input', (e) => {
    const query = e.target.value.trim();
    clearTimeout(searchTimeout);

    if (!query) {
      searchTimeout = setTimeout(() => {
        updateSectionTitle('Trending Now');
        currentQuery = SPOTIFY_CONFIG.DEFAULT_QUERY;
        fetchAndRender(currentQuery);
      }, 400);
      return;
    }

    searchTimeout = setTimeout(() => {
      updateSectionTitle(`Results for "${query}"`);
      currentQuery = query;
      fetchAndRender(query);
    }, 500);
  });
}

function updateSectionTitle(text) {
  const el = document.getElementById('section-title');
  if (el) el.textContent = text;
}

async function fetchAndRender(query, append = false) {
  const countBtn = document.getElementById('track-count');

  if (!append) {
    showSkeletons();
    currentOffset = 0;
  } else {
    if (countBtn) {
      countBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang tải...';
      countBtn.style.pointerEvents = 'none';
      countBtn.style.opacity = '0.7';
    }
  }

  try {
    let items = [];
    let fetchOffset = currentOffset;
    let remaining = SPOTIFY_CONFIG.TRACKS_LIMIT || 16;
    
    // Spotify currently restricts limit to 10 for some reason. We chunk the requests.
    while (remaining > 0) {
      const fetchLimit = Math.min(remaining, 10);
      const response = await axios.get("https://api.spotify.com/v1/search", {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: {
          q: query,
          type: "track",
          limit: fetchLimit,
          offset: fetchOffset,
          market: "VN"
        },
      });
      const fetched = response.data.tracks ? response.data.tracks.items : [];
      items = items.concat(fetched);
      
      if (fetched.length < fetchLimit) break;
      
      fetchOffset += fetchLimit;
      remaining -= fetchLimit;
    }
    let artists = [];
    let albums = [];

    if (currentOffset === 0) {
      // Fetch Artists
      const artistRes = await axios.get("https://api.spotify.com/v1/search", {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: { q: query, type: "artist", limit: 10, offset: 0, market: "VN" }
      });
      artists = artistRes.data.artists ? artistRes.data.artists.items : [];

      // Fetch Albums
      const albumRes = await axios.get("https://api.spotify.com/v1/search", {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: { q: query, type: "album", limit: 10, offset: 0, market: "VN" }
      });
      albums = albumRes.data.albums ? albumRes.data.albums.items : [];
    }

    if (append) {
      allTracks = [...allTracks, ...items];
    } else {
      allTracks = items;
    }

    renderContent(allTracks);

    if (currentOffset === 0) {
      renderArtists(artists);
      renderAlbums(albums);
    }
  } catch (error) {
    console.error('Error fetching tracks:', error);
    if (error.response && error.response.status === 401) {
      localStorage.removeItem('spotify_access_token');
      handleSpotifyLogin();
    } else {
      let debug = `Không thể tải nhạc. Lỗi: ${error.response?.data?.error?.message || error.message}`;
      if (error.config?.params) {
        debug += ` | Params: ${JSON.stringify(error.config.params)}`;
      }
      renderError(debug);
    }
  }
}

function showSkeletons() {
  const quickPicks = document.getElementById('quick-picks');
  const trackSection = document.getElementById('track-section');

  if (quickPicks) quickPicks.innerHTML = '';

  if (trackSection) {
    trackSection.innerHTML = `
      <div class="track-skeleton"></div>
      <div class="track-skeleton"></div>
      <div class="track-skeleton"></div>
      <div class="track-skeleton"></div>
      <div class="track-skeleton"></div>
      <div class="track-skeleton"></div>
    `;
  }
}

function renderContent(items) {
  const quickPicks = document.getElementById('quick-picks');
  const trackSection = document.getElementById('track-section');
  const countBtn = document.getElementById('track-count');

  if (!items || items.length === 0) {
    if (currentOffset === 0) {
      quickPicks.innerHTML = '';
      trackSection.innerHTML = `
        <div class="empty-state">
          <i class="fa-solid fa-compact-disc"></i>
          <h3>Không tìm thấy kết quả</h3>
          <p>Vui lòng thử tìm kiếm với từ khóa khác.</p>
        </div>`;
      if (countBtn) countBtn.style.display = 'none';
    }
    return;
  }

  if (countBtn) {
    if (items.length < SPOTIFY_CONFIG.TRACKS_LIMIT) {
      // Đã tải hết bài hát
      countBtn.style.display = 'none';
    } else {
      countBtn.style.display = 'block';
      countBtn.textContent = `Show more`;
      countBtn.style.pointerEvents = 'auto';
      countBtn.style.opacity = '1';
    }
  }

  // Nếu là lần đầu, lấy 6 bài cho Quick Picks
  if (currentOffset === 0) {
    const quickItems = items.slice(0, 6);
    quickPicks.innerHTML = '';
    quickItems.forEach(item => {
      const imageUrl = item.album.images[0] ? item.album.images[0].url : '';
      const name = item.name || 'Unknown';
      const card = document.createElement('div');
      card.className = 'quick-card';
      card.innerHTML = `
        <img src="${imageUrl}" alt="" loading="lazy">
        <div class="quick-card-info">${escapeHtml(name)}</div>
        <button class="play-btn">
          <i class="fa-solid fa-play"></i>
        </button>
      `;
      card.addEventListener('click', () => handlePlayTrack(item));
      quickPicks.appendChild(card);
    });

    // Grid cho phần còn lại
    trackSection.innerHTML = '';
    const gridItems = items.slice(6);
    renderGridItems(gridItems, trackSection);
  } else {
    // Nếu là load thêm (append), render thẳng vào Grid
    renderGridItems(items, trackSection);
  }
}

function renderGridItems(items, container) {
  items.forEach(item => {
    const imageUrl = item.album.images[0] ? item.album.images[0].url : '';
    const name = item.name || 'Unknown';
    const artist = item.artists ? item.artists.map(a => a.name).join(', ') : 'Unknown Artist';

    const card = document.createElement('div');
    card.className = 'track-card';
    card.innerHTML = `
      <img src="${imageUrl}" class="track-card-img" alt="" loading="lazy">
      <button class="play-btn">
        <i class="fa-solid fa-play"></i>
      </button>
      <h3>${escapeHtml(name)}</h3>
      <p>${escapeHtml(artist)}</p>
    `;

    card.addEventListener('click', () => handlePlayTrack(item));
    container.appendChild(card);
  });
}

function renderError(msg = "Đã xảy ra lỗi. Vui lòng thử lại sau.") {
  const trackSection = document.getElementById('track-section');
  if (trackSection) {
    trackSection.innerHTML = `
      <div class="empty-state">
        <i class="fa-solid fa-circle-exclamation" style="color: #e22134"></i>
        <h3>Lỗi tải dữ liệu</h3>
        <p>${escapeHtml(msg)}</p>
      </div>`;
  }
}

async function handlePlayTrack(item) {
  // Hiển thị trang chi tiết
  showTrackDetail(item);

  if (!spotifyDeviceId) {
    showToast("Không tìm thấy Web Player SDK Device.");
    return;
  }

  // If clicking same track, toggle play/pause via SDK
  if (currentTrackId === item.id) {
    if (spotifyPlayer) {
      spotifyPlayer.togglePlay();
    }
    return;
  }

  // New track via SDK
  currentTrackId = item.id;

  try {
    await axios.put(`https://api.spotify.com/v1/me/player/play?device_id=${spotifyDeviceId}`, {
      uris: [item.uri]
    }, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      }
    });
    isPlaying = true;
    updatePlayButtonUI(true);
  } catch (err) {
    console.error('Error playing track:', err);
    if (err.response?.status === 403) {
      showToast("Tài khoản của bạn phải là Premium để phát nhạc!");
    } else {
      showToast("Không thể phát bài hát này.");
    }
  }
}

// UI Handlers for new features
function setupUIHandlers() {
  // Back button
  const btnBack = document.getElementById('btn-back');
  if (btnBack) {
    btnBack.addEventListener('click', () => {
      document.getElementById('home-view').classList.remove('hidden');
      document.getElementById('track-detail-view').classList.add('hidden');
      btnBack.disabled = true;
    });
  }

  // Create Playlist buttons
  document.querySelectorAll('.lib-btn, .promo-btn').forEach(btn => {
    if (btn.textContent.includes('Create playlist') || btn.title === 'Create playlist') {
      btn.addEventListener('click', createPlaylist);
    }
  });

  // Browse podcasts
  const browseBtn = document.getElementById('btn-browse-podcasts');
  if (browseBtn) {
    browseBtn.addEventListener('click', () => {
      document.getElementById('input-search').value = 'podcast';
      currentQuery = 'podcast';
      updateSectionTitle(`Results for "podcast"`);
      fetchAndRender('podcast');
      showToast('Đang tìm kiếm podcasts...');
    });
  }

  // Show all button
  const showAllBtn = document.getElementById('track-count');
  if (showAllBtn) {
    showAllBtn.addEventListener('click', () => {
      currentOffset += SPOTIFY_CONFIG.TRACKS_LIMIT;
      fetchAndRender(currentQuery, true);
    });
  }
}

function renderArtists(artists) {
  const container = document.getElementById('artists-container');
  const section = document.getElementById('artist-section');
  if (!artists || artists.length === 0) {
    container.style.display = 'none';
    return;
  }
  container.style.display = 'block';
  section.innerHTML = '';

  const items = artists.slice(0, 10);
  items.forEach(artist => {
    const imageUrl = artist.images && artist.images.length > 0 ? artist.images[0].url : 'https://via.placeholder.com/150';
    const card = document.createElement('div');
    card.className = 'track-card artist-card';
    card.innerHTML = `
      <img src="${imageUrl}" class="track-card-img" alt="" loading="lazy">
      <h3>${escapeHtml(artist.name)}</h3>
      <p>Nghệ sĩ</p>
    `;
    section.appendChild(card);
  });
}

function renderAlbums(albums) {
  const container = document.getElementById('albums-container');
  const section = document.getElementById('album-section');
  if (!albums || albums.length === 0) {
    container.style.display = 'none';
    return;
  }
  container.style.display = 'block';
  section.innerHTML = '';

  const items = albums.slice(0, 10);
  items.forEach(album => {
    const imageUrl = album.images && album.images.length > 0 ? album.images[0].url : 'https://via.placeholder.com/150';
    const artistName = album.artists ? album.artists.map(a => a.name).join(', ') : '';
    const card = document.createElement('div');
    card.className = 'track-card';
    card.innerHTML = `
      <img src="${imageUrl}" class="track-card-img" alt="" loading="lazy">
      <h3>${escapeHtml(album.name)}</h3>
      <p>${escapeHtml(artistName)}</p>
    `;
    section.appendChild(card);
  });
}

function showTrackDetail(track) {
  document.getElementById('home-view').classList.add('hidden');
  document.getElementById('track-detail-view').classList.remove('hidden');
  document.getElementById('btn-back').disabled = false;

  const coverUrl = track.album.images && track.album.images.length > 0 ? track.album.images[0].url : '';
  document.getElementById('detail-cover').src = coverUrl;
  document.getElementById('detail-title').textContent = track.name;

  const artistsNames = track.artists ? track.artists.map(a => a.name).join(', ') : 'Unknown Artist';
  document.getElementById('detail-artists').textContent = artistsNames;
  document.getElementById('detail-year').textContent = track.album.release_date ? track.album.release_date.split('-')[0] : '2026';
  document.getElementById('detail-duration').textContent = formatTime(track.duration_ms / 1000);

  const hues = [0, 20, 40, 120, 200, 280, 320];
  const randHue = hues[Math.floor(Math.random() * hues.length)];
  document.querySelector('.track-detail-header').style.background = `linear-gradient(transparent, rgba(0,0,0,0.5)), hsl(${randHue}, 50%, 20%)`;

  const detailArtistsColumn = document.getElementById('detail-artists-column');
  if (detailArtistsColumn && track.artists) {
    detailArtistsColumn.innerHTML = '';
    track.artists.forEach(artist => {
      const card = document.createElement('div');
      card.className = 'artist-circle-card';
      card.innerHTML = `
        <img src="https://via.placeholder.com/80" class="artist-circle-img" alt="">
        <div class="artist-circle-info">
          <span class="artist-circle-subtitle">Nghệ sĩ</span>
          <span class="artist-circle-title">${escapeHtml(artist.name)}</span>
        </div>
      `;
      detailArtistsColumn.appendChild(card);

      if (accessToken) {
        axios.get(`https://api.spotify.com/v1/artists/${artist.id}`, {
          headers: { Authorization: `Bearer ${accessToken}` }
        }).then(res => {
          if (res.data.images && res.data.images.length > 0) {
            card.querySelector('img').src = res.data.images[0].url;
          }
        }).catch(err => console.error(err));
      }
    });
  }

  const detailPlayBtn = document.getElementById('detail-play-btn');
  const newPlayBtn = detailPlayBtn.cloneNode(true);
  detailPlayBtn.parentNode.replaceChild(newPlayBtn, detailPlayBtn);

  newPlayBtn.addEventListener('click', () => {
    if (spotifyPlayer) spotifyPlayer.togglePlay();
  });
}

async function createPlaylist() {
  if (!accessToken) return;
  playlistCount++;

  try {
    // Sử dụng endpoint mới: POST /me/playlists
    const res = await axios.post(`https://api.spotify.com/v1/me/playlists`, {
      name: `ArtistAutrian Playlist #${playlistCount}`,
      description: "Tạo từ ArtistAutrian Web Player",
      public: false
    }, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    // Append to UI
    const playlistContainer = document.getElementById('user-playlists');
    if (playlistContainer) {
      const pl = document.createElement('div');
      pl.className = 'library-title';
      pl.style.marginTop = '12px';
      pl.style.fontSize = '14px';
      pl.innerHTML = `<i class="fa-solid fa-music"></i> <span>${escapeHtml(res.data.name)}</span>`;
      playlistContainer.appendChild(pl);
    }

    showToast("Đã tạo playlist thành công trên Spotify!");
  } catch (err) {
    console.error(err);
    showToast("Không thể tạo playlist (Cần quyền tương ứng).");
  }
}

function setupPlayerControls() {
  const btnPlay = document.getElementById('btn-play');
  btnPlay.addEventListener('click', () => {
    if (spotifyPlayer) spotifyPlayer.togglePlay();
  });

  document.getElementById('btn-next').addEventListener('click', () => {
    if (spotifyPlayer) spotifyPlayer.nextTrack();
  });

  document.getElementById('btn-prev').addEventListener('click', () => {
    if (spotifyPlayer) spotifyPlayer.previousTrack();
  });

  // Seek bar
  const progressWrap = document.getElementById('progress-wrap');
  progressWrap.addEventListener('click', (e) => {
    if (!spotifyPlayer) return;
    const rect = progressWrap.getBoundingClientRect();
    const percent = (e.clientX - rect.left) / rect.width;

    spotifyPlayer.getCurrentState().then(state => {
      if (!state) return;
      spotifyPlayer.seek(percent * state.duration);
    });
  });

  // Volume bar
  const volumeWrap = document.querySelector('.volume-bar-wrap');
  volumeWrap.addEventListener('click', (e) => {
    const rect = volumeWrap.getBoundingClientRect();
    const percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setVolume(percent);
  });

  // Mute button
  const btnMute = document.getElementById('btn-mute');
  btnMute.addEventListener('click', () => {
    if (currentVolume > 0) {
      setVolume(0);
    } else {
      setVolume(0.8);
    }
  });
}

function updatePlayButtonUI(playing) {
  const btnPlay = document.getElementById('btn-play');
  if (playing) {
    btnPlay.innerHTML = '<i class="fa-solid fa-pause"></i>';
  } else {
    btnPlay.innerHTML = '<i class="fa-solid fa-play"></i>';
  }
}

function updateProgress(position, duration) {
  const fill = document.getElementById('progress-fill');
  const thumb = document.getElementById('progress-thumb');
  const timeCurrent = document.getElementById('time-current');
  const timeTotal = document.getElementById('time-total');

  if (duration) {
    const percent = (position / duration) * 100;
    fill.style.width = `${percent}%`;
    thumb.style.left = `${percent}%`;

    timeCurrent.textContent = formatTime(position / 1000);
    timeTotal.textContent = formatTime(duration / 1000);
  }
}

function resetProgress() {
  document.getElementById('progress-fill').style.width = '0%';
  document.getElementById('progress-thumb').style.left = '0%';
  document.getElementById('time-current').textContent = '0:00';
}

function setVolume(percent) {
  currentVolume = percent;
  if (spotifyPlayer) {
    spotifyPlayer.setVolume(percent);
  }

  document.getElementById('volume-fill').style.width = `${percent * 100}%`;
  document.getElementById('volume-thumb').style.left = `${percent * 100}%`;

  const icon = document.querySelector('#btn-mute i');
  if (percent === 0) {
    icon.className = 'fa-solid fa-volume-xmark';
  } else if (percent < 0.5) {
    icon.className = 'fa-solid fa-volume-low';
  } else {
    icon.className = 'fa-solid fa-volume-high';
  }
}

function formatTime(seconds) {
  if (isNaN(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// ============================================================
// UTILS
// ============================================================
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => toast.remove(), 3000);
}

function handleLogin() {
  window.open('https://open.spotify.com', '_blank');
}

function scrollSlider(containerId, direction) {
  const container = document.getElementById(containerId);
  if (container) {
    // Scroll 1 card width + gap = approx 200px
    const scrollAmount = container.clientWidth * 0.8;
    container.scrollBy({ left: scrollAmount * direction, behavior: 'smooth' });
  }
}

