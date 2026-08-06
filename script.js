let searchTimeout = null;
let currentTrackId = null;
let currentAudio = new Audio(); // Global audio instance
let isPlaying = false;
let currentVolume = 0.8;
let allTracks = []; // Store current track list
let accessToken = null;

document.addEventListener('DOMContentLoaded', () => {
  setGreeting();
  setupScrollEffect();
  setupSearch();
  setupPlayerControls();
  initApp();
});

function setGreeting() {
  const hour = new Date().getHours();
  let greeting = 'Good evening';
  if (hour >= 5 && hour < 12) greeting = 'Good morning';
  else if (hour >= 12 && hour < 18) greeting = 'Good afternoon';
  
  const el = document.getElementById('hero-greeting');
  if (el) el.textContent = greeting;
}

// Change topbar background on scroll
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
  if (input) {
    input.focus();
  }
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
        fetchAndRender(SPOTIFY_CONFIG.DEFAULT_QUERY);
      }, 400);
      return;
    }

    searchTimeout = setTimeout(() => {
      updateSectionTitle(`Results for "${query}"`);
      fetchAndRender(query);
    }, 500);
  });
}

function updateSectionTitle(text) {
  const el = document.getElementById('section-title');
  if (el) el.textContent = text;
}

async function initApp() {
  currentAudio.volume = currentVolume;
  accessToken = await getSpotifyToken();
  if (accessToken) {
    await fetchAndRender(SPOTIFY_CONFIG.DEFAULT_QUERY);
  } else {
    renderError("Không thể xác thực Spotify API. Vui lòng kiểm tra Client ID & Secret.");
  }
}

async function getSpotifyToken() {
  try {
    const credentials = btoa(`${SPOTIFY_CONFIG.CLIENT_ID}:${SPOTIFY_CONFIG.CLIENT_SECRET}`);
    const response = await axios.post(
      'https://accounts.spotify.com/api/token',
      'grant_type=client_credentials',
      {
        headers: {
          Authorization: `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      }
    );
    return response.data.access_token;
  } catch (error) {
    console.error('Error getting Spotify token:', error);
    return null;
  }
}

async function fetchAndRender(query) {
  showSkeletons();
  
  if (!accessToken) {
    accessToken = await getSpotifyToken();
  }

  try {
    const response = await axios.get("https://api.spotify.com/v1/search", {
      headers: {
        Authorization: `Bearer ${accessToken}`
      },
      params: {
        q: query,
        type: "track",
        limit: SPOTIFY_CONFIG.TRACKS_LIMIT,
        market: "VN"
      },
    });

    allTracks = response.data.tracks.items || [];
    renderContent(allTracks);
  } catch (error) {
    if (error.response && error.response.status === 401) {
      // Token expired, refresh and retry
      accessToken = await getSpotifyToken();
      if (accessToken) return fetchAndRender(query);
    }
    console.error('Error fetching tracks:', error);
    renderError("Không thể tải nhạc. (Nếu bạn vừa mua Premium, có thể cần đợi 1 chút để Spotify cập nhật tài khoản)");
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
    quickPicks.innerHTML = '';
    trackSection.innerHTML = `
      <div class="empty-state">
        <i class="fa-solid fa-compact-disc"></i>
        <h3>Không tìm thấy kết quả</h3>
        <p>Vui lòng thử tìm kiếm với từ khóa khác.</p>
      </div>`;
    if (countBtn) countBtn.style.display = 'none';
    return;
  }

  if (countBtn) {
    countBtn.style.display = 'block';
    countBtn.textContent = `Show all (${items.length})`;
  }

  const quickItems = items.slice(0, 6);
  quickPicks.innerHTML = '';
  
  quickItems.forEach(item => {
    const imageUrl = item.album.images[0] ? item.album.images[0].url : '';
    const name = item.name || 'Unknown';
    const artist = item.artists ? item.artists.map(a => a.name).join(', ') : 'Unknown Artist';
    
    const card = document.createElement('div');
    card.className = 'quick-card';
    card.innerHTML = `
      <img src="${imageUrl}" alt="" loading="lazy">
      <div class="quick-card-info">${escapeHtml(name)}</div>
      <button class="play-btn">
        <i class="fa-solid fa-play"></i>
      </button>
    `;
    
    card.addEventListener('click', () => handlePlayTrack(item, imageUrl, name, artist));
    quickPicks.appendChild(card);
  });

  const gridItems = items.slice(6);
  trackSection.innerHTML = '';
  
  gridItems.forEach(item => {
    const imageUrl = item.album.images[0] ? item.album.images[0].url : '';
    const name = item.name || 'Unknown';
    const artist = item.artists ? item.artists.map(a => a.name).join(', ') : 'Unknown Artist';
    const hasPreview = !!item.preview_url;
    
    const card = document.createElement('div');
    card.className = 'track-card';
    card.innerHTML = `
      <img src="${imageUrl}" class="track-card-img" alt="" loading="lazy">
      ${!hasPreview ? '<div class="no-preview-badge">No audio</div>' : ''}
      <button class="play-btn">
        <i class="fa-solid fa-play"></i>
      </button>
      <h3>${escapeHtml(name)}</h3>
      <p>${escapeHtml(artist)}</p>
    `;
    
    card.addEventListener('click', () => handlePlayTrack(item, imageUrl, name, artist));
    trackSection.appendChild(card);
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


function handlePlayTrack(item, imageUrl, name, artist) {
  if (!item.preview_url) {
    showToast("Bài hát này chưa hỗ trợ nghe thử preview trên API.");
    return;
  }
  
  // If clicking same track, toggle play/pause
  if (currentTrackId === item.id) {
    togglePlayPause();
    return;
  }
  
  // New track
  currentTrackId = item.id;
  currentAudio.src = item.preview_url;
  currentAudio.play();
  isPlaying = true;
  updatePlayButtonUI(true);
  
  // Update Player Bar UI
  document.getElementById('player-art').src = imageUrl;
  document.getElementById('player-track-name').textContent = name;
  document.getElementById('player-artist-name').textContent = artist;
  
  // Update heart active state randomly for demo
  const heart = document.getElementById('player-heart');
  if (Math.random() > 0.5) {
    heart.classList.add('active');
    heart.innerHTML = '<i class="fa-solid fa-heart"></i>';
  } else {
    heart.classList.remove('active');
    heart.innerHTML = '<i class="fa-regular fa-heart"></i>';
  }
}

function setupPlayerControls() {
  const btnPlay = document.getElementById('btn-play');
  
  btnPlay.addEventListener('click', togglePlayPause);
  
  // Audio event listeners
  currentAudio.addEventListener('timeupdate', updateProgress);
  currentAudio.addEventListener('ended', () => {
    isPlaying = false;
    updatePlayButtonUI(false);
    resetProgress();
  });
  
  // Seek bar
  const progressWrap = document.getElementById('progress-wrap');
  progressWrap.addEventListener('click', (e) => {
    if (!currentAudio.src) return;
    const rect = progressWrap.getBoundingClientRect();
    const percent = (e.clientX - rect.left) / rect.width;
    currentAudio.currentTime = percent * currentAudio.duration;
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
    if (currentAudio.volume > 0) {
      setVolume(0);
    } else {
      setVolume(0.8);
    }
  });
}

function togglePlayPause() {
  if (!currentAudio.src) return;
  
  if (isPlaying) {
    currentAudio.pause();
    isPlaying = false;
  } else {
    currentAudio.play();
    isPlaying = true;
  }
  updatePlayButtonUI(isPlaying);
}

function updatePlayButtonUI(playing) {
  const btnPlay = document.getElementById('btn-play');
  if (playing) {
    btnPlay.innerHTML = '<i class="fa-solid fa-pause"></i>';
  } else {
    btnPlay.innerHTML = '<i class="fa-solid fa-play"></i>';
  }
}

function updateProgress() {
  const fill = document.getElementById('progress-fill');
  const thumb = document.getElementById('progress-thumb');
  const timeCurrent = document.getElementById('time-current');
  const timeTotal = document.getElementById('time-total');
  
  if (currentAudio.duration) {
    const percent = (currentAudio.currentTime / currentAudio.duration) * 100;
    fill.style.width = `${percent}%`;
    thumb.style.left = `${percent}%`;
    
    timeCurrent.textContent = formatTime(currentAudio.currentTime);
    timeTotal.textContent = formatTime(currentAudio.duration);
  }
}

function resetProgress() {
  document.getElementById('progress-fill').style.width = '0%';
  document.getElementById('progress-thumb').style.left = '0%';
  document.getElementById('time-current').textContent = '0:00';
}

function setVolume(percent) {
  currentVolume = percent;
  currentAudio.volume = percent;
  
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
  showToast('Opening Spotify...');
  window.open('https://open.spotify.com', '_blank');
}
