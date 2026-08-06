let searchTimeout = null;
let currentTrackId = null;
let spotifyPlayer = null;
let spotifyDeviceId = null;
let isPlaying = false;
let currentVolume = 0.8;
let allTracks = [];
let accessToken = null;
let currentOffset = 0;
let currentArtistOffset = 0;
let currentQuery = '';
let playlistCount = 0;

document.addEventListener('DOMContentLoaded', () => {
  setupSearch();
  setupUIHandlers();

  const urlParams = new URLSearchParams(window.location.search);
  const code = urlParams.get('code');

  if (code) {
    exchangeCodeForToken(code);
  } else if (localStorage.getItem('spotify_access_token')) {
    accessToken = localStorage.getItem('spotify_access_token');
    document.getElementById('login-overlay').classList.add('hidden');
  } else {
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

    window.history.replaceState({}, document.title, window.location.pathname);
    document.getElementById('login-overlay').classList.add('hidden');
    window.location.reload();
  } catch (err) {
    console.error('Lỗi lấy token:', err);
    localStorage.removeItem('spotify_access_token');
    window.location.href = window.location.pathname;
  }
}

async function fetchUserProfile() {
  if (!accessToken) return;
  try {
    const res = await axios.get("https://api.spotify.com/v1/me", {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const user = res.data;
    if (user.images && user.images.length > 0) {
      document.getElementById('user-avatar').src = user.images[0].url;
    }
  } catch (e) {
    console.error("Lỗi lấy thông tin User Avatar", e);
  }
}

window.onSpotifyWebPlaybackSDKReady = () => {
  if (!accessToken) return;

  fetchUserProfile(); // Fetch and render user avatar

  spotifyPlayer = new Spotify.Player({
    name: 'Phonia Web Player',
    getOAuthToken: cb => { cb(accessToken); },
    volume: currentVolume
  });

  spotifyPlayer.addListener('initialization_error', ({ message }) => { console.error(message); showToast("Lỗi khởi tạo SDK"); });
  spotifyPlayer.addListener('authentication_error', ({ message }) => {
    console.error(message);
    localStorage.removeItem('spotify_access_token');
    handleSpotifyLogin();
  });
  spotifyPlayer.addListener('account_error', ({ message }) => {
    console.error(message);
    showToast("Bạn cần tài khoản Spotify Premium để sử dụng tính năng phát nhạc!");
  });
  spotifyPlayer.addListener('playback_error', ({ message }) => { console.error(message); });

  spotifyPlayer.addListener('player_state_changed', state => {
    if (!state) return;

    isPlaying = !state.paused;
    updatePlayButtonUI(isPlaying);

    const track = state.track_window.current_track;
    if (track) {
      document.getElementById('player-title').textContent = track.name;
      document.getElementById('player-artist').textContent = track.artists.map(a => a.name).join(', ');
      
      const coverUrl = track.album.images.length > 0 ? track.album.images[0].url : 'https://via.placeholder.com/300';
      document.getElementById('player-cover').src = coverUrl;
      
      document.getElementById('td-cover').src = coverUrl;
      document.getElementById('td-artist-name').textContent = track.artists.map(a => a.name).join(', ');
      
      highlightActiveTrack(track.id);
    }
  });

  spotifyPlayer.addListener('ready', ({ device_id }) => {
    console.log('Ready with Device ID', device_id);
    spotifyDeviceId = device_id;

    currentQuery = SPOTIFY_CONFIG.DEFAULT_QUERY;
    fetchAndRender(currentQuery);
    setupPlayerControls();

    setInterval(() => {
      if (isPlaying && spotifyPlayer) {
        spotifyPlayer.getCurrentState().then(state => {
          if (!state) return;
          updateProgress(state.position, state.duration);
        });
      }
    }, 1000);
  });

  spotifyPlayer.addListener('not_ready', ({ device_id }) => {
    console.log('Device ID has gone offline', device_id);
  });

  spotifyPlayer.connect();
};

function updatePlayButtonUI(playing) {
  const icon = document.getElementById('play-icon');
  if (!icon) return;
  if (playing) {
    icon.classList.remove('fa-play');
    icon.classList.add('fa-pause');
  } else {
    icon.classList.remove('fa-pause');
    icon.classList.add('fa-play');
  }
}

function updateProgress(position, duration) {
  const percent = (position / duration) * 100;
  document.getElementById('progress-fill').style.width = `${percent}%`;
  document.getElementById('player-time-current').textContent = formatTime(position);
  document.getElementById('player-time-total').textContent = formatTime(duration);
}

function formatTime(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
}

function setupSearch() {
  const input = document.getElementById('input-search');
  const dropdown = document.getElementById('search-dropdown');
  if (!input || !dropdown) return;

  // Close dropdown when clicking outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrapper')) {
      dropdown.classList.remove('active');
    }
  });

  input.addEventListener('input', (e) => {
    const query = e.target.value.trim();
    if (searchTimeout) clearTimeout(searchTimeout);

    if (!query) {
      dropdown.classList.remove('active');
      return;
    }

    searchTimeout = setTimeout(() => {
      fetchSearchSuggestions(query);
    }, 400);
  });
}

async function fetchSearchSuggestions(query) {
  if (!accessToken) return;
  try {
    const response = await axios.get("https://api.spotify.com/v1/search", {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: { q: query, type: "track", limit: 6, market: "VN" },
    });
    const tracks = response.data.tracks ? response.data.tracks.items : [];
    renderSearchDropdown(tracks);
  } catch (error) {
    console.error('Error fetching search suggestions:', error);
  }
}

function renderSearchDropdown(tracks) {
  const dropdown = document.getElementById('search-dropdown');
  dropdown.innerHTML = '';
  
  if (tracks.length === 0) {
    dropdown.innerHTML = '<div style="padding: 12px; color: var(--text-subdued); text-align: center;">No results found</div>';
  } else {
    tracks.forEach(track => {
      const imageUrl = track.album.images.length > 0 ? track.album.images[0].url : 'https://via.placeholder.com/100';
      const artistName = track.artists.map(a => a.name).join(', ');
      
      const item = document.createElement('div');
      item.className = 'search-dropdown-item';
      item.innerHTML = `
        <img src="${imageUrl}" alt="Cover">
        <div class="search-dropdown-info">
          <h4>${track.name}</h4>
          <p>${artistName}</p>
        </div>
      `;
      item.addEventListener('click', () => {
        handlePlayTrack(track.uri, track.id);
        dropdown.classList.remove('active');
        document.getElementById('input-search').value = '';
      });
      dropdown.appendChild(item);
    });
  }
  
  dropdown.classList.add('active');
}

function switchView(viewId, currentNavId) {
  document.querySelectorAll('.app-view').forEach(view => {
    view.classList.remove('active');
  });
  const targetView = document.getElementById(viewId);
  if (targetView) targetView.classList.add('active');

  document.querySelectorAll('.sidebar-nav .nav-item').forEach(nav => {
    nav.classList.remove('active');
  });
  
  if (currentNavId) {
    const navItem = document.getElementById(currentNavId);
    if (navItem) navItem.classList.add('active');
  }
}

function setupUIHandlers() {
  // Navigation Routing
  document.getElementById('nav-discover')?.addEventListener('click', () => switchView('view-discover', 'nav-discover'));
  document.getElementById('nav-trends')?.addEventListener('click', () => switchView('view-trends', 'nav-trends'));
  document.getElementById('nav-artist')?.addEventListener('click', () => switchView('view-artist', 'nav-artist'));
  
  // Coming Soon Views
  document.getElementById('nav-genres')?.addEventListener('click', () => switchView('view-coming-soon', 'nav-genres'));
  document.getElementById('nav-radio')?.addEventListener('click', () => switchView('view-coming-soon', 'nav-radio'));
  document.getElementById('nav-albums')?.addEventListener('click', () => switchView('view-coming-soon', 'nav-albums'));

  // View switchers ("Show all" buttons)
  const switchBtns = document.querySelectorAll('.btn-switch-view');
  switchBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
      const target = e.currentTarget.dataset.target;
      let navId = 'nav-discover';
      if (target === 'view-trends') navId = 'nav-trends';
      if (target === 'view-artist') navId = 'nav-artist';
      if (target) switchView(target, navId);
    });
  });

  // Track Detail overlay
  const playerCover = document.getElementById('player-cover');
  const trackDetailView = document.getElementById('track-detail-view');
  const btnCloseDetail = document.getElementById('btn-close-detail');

  if (playerCover && trackDetailView) {
    playerCover.addEventListener('click', () => {
      trackDetailView.classList.add('active');
    });
  }
  if (btnCloseDetail && trackDetailView) {
    btnCloseDetail.addEventListener('click', () => {
      trackDetailView.classList.remove('active');
    });
  }
  
  // Load More logic
  const btnLoadMoreTrends = document.getElementById('btn-load-more-trends');
  if (btnLoadMoreTrends) {
    btnLoadMoreTrends.addEventListener('click', () => {
      currentOffset += 10;
      fetchAndRender(currentQuery, true);
    });
  }

  const btnLoadMoreArtist = document.getElementById('btn-load-more-artist');
  if (btnLoadMoreArtist) {
    btnLoadMoreArtist.addEventListener('click', () => {
      currentArtistOffset += 4;
      fetchArtists(currentQuery, true);
    });
  }
}

async function fetchArtists(query, append = false) {
  if (!accessToken) return;
  if (!append) currentArtistOffset = 0;

  try {
    const artistRes = await axios.get("https://api.spotify.com/v1/search", {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: { q: query, type: "artist", limit: 4, offset: currentArtistOffset, market: "VN" }
    });
    const fetchedArtists = artistRes.data.artists ? artistRes.data.artists.items : [];
    renderArtists(fetchedArtists, append);
  } catch(e) {
    console.error("Error fetching artists", e);
  }
}

async function fetchAndRender(query, append = false) {
  if (!accessToken) return;

  if (!append) {
    currentOffset = 0;
    fetchArtists(query, false);
  }

  try {
    let items = [];
    let fetchOffset = currentOffset;
    let remaining = 10;
    
    while (remaining > 0) {
      const fetchLimit = Math.min(remaining, 10);
      const response = await axios.get("https://api.spotify.com/v1/search", {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: { q: query, type: "track", limit: fetchLimit, offset: fetchOffset, market: "VN" },
      });
      const fetched = response.data.tracks ? response.data.tracks.items : [];
      items = items.concat(fetched);
      if (fetched.length < fetchLimit) break;
      fetchOffset += fetchLimit;
      remaining -= fetchLimit;
    }

    if (append) {
      allTracks = [...allTracks, ...items];
    } else {
      allTracks = items;
    }

    renderDashboard(items, append);

  } catch (error) {
    console.error('Error fetching tracks:', error);
    if (error.response && error.response.status === 401) {
      localStorage.removeItem('spotify_access_token');
      handleSpotifyLogin();
    } else {
      showToast("Không thể tải nhạc. Vui lòng thử lại.");
    }
  }
}

function createPlaylistRow(track, orderNum) {
  const artistName = track.artists.map(a => a.name).join(', ');
  const time = formatTime(track.duration_ms);
  const order = (orderNum < 10) ? `0${orderNum}` : orderNum;
  
  const tr = document.createElement('tr');
  tr.className = 'playlist-row';
  tr.dataset.id = track.id;
  
  tr.innerHTML = `
    <td>
      <span class="index-num">${order}</span>
      <div class="wave-icon">
        <div class="wave-bar"></div>
        <div class="wave-bar"></div>
        <div class="wave-bar"></div>
      </div>
    </td>
    <td class="title-col">${track.name}</td>
    <td>${artistName}</td>
    <td>${time}</td>
  `;
  
  tr.addEventListener('click', () => handlePlayTrack(track.uri, track.id));
  return tr;
}

function renderDashboard(newTracks, append) {
  const discoverGrid = document.getElementById('discover-grid');
  const playlistTbody = document.getElementById('playlist-tbody');
  const fullTrendsGrid = document.getElementById('full-trends-grid');
  
  if (!append) {
    discoverGrid.innerHTML = '';
    playlistTbody.innerHTML = '';
    fullTrendsGrid.innerHTML = '';
    
    const discoverTracks = newTracks.slice(0, 4);
    discoverTracks.forEach(track => {
      const card = createDiscoverCard(track);
      discoverGrid.appendChild(card);
    });
  }

  const playlistTracks = append ? newTracks : newTracks.slice(4);
  const currentCount = playlistTbody.children.length;
  
  playlistTracks.forEach((track, index) => {
    const orderNum = currentCount + index + 1;
    // Append to dashboard playlist table
    const tr1 = createPlaylistRow(track, orderNum);
    playlistTbody.appendChild(tr1);
    
    // Append to Full Trends Grid
    const card2 = createDiscoverCard(track);
    fullTrendsGrid.appendChild(card2);
  });

  if (currentTrackId) {
    highlightActiveTrack(currentTrackId);
  }
}

function createDiscoverCard(track) {
  const imageUrl = track.album.images.length > 0 ? track.album.images[0].url : 'https://via.placeholder.com/300';
  const artistName = track.artists.map(a => a.name).join(', ');
  
  const card = document.createElement('div');
  card.className = 'discover-card';
  card.innerHTML = `
    <img src="${imageUrl}" alt="Cover" />
    <div class="card-glass">
      <div class="card-info">
        <h3>${track.name}</h3>
        <p>${artistName}</p>
      </div>
      <button class="card-play-btn"><i class="fa-solid fa-play"></i></button>
    </div>
  `;
  card.addEventListener('click', () => handlePlayTrack(track.uri, track.id));
  return card;
}

function renderArtists(artists, append) {
  const artistList = document.getElementById('artist-list');
  const fullArtistGrid = document.getElementById('full-artist-grid');
  
  if (!append) {
    artistList.innerHTML = '';
    fullArtistGrid.innerHTML = '';
  }
  
  const currentCount = artistList.children.length;
  
  artists.forEach((artist, index) => {
    const avatarUrl = artist.images.length > 0 ? artist.images[0].url : 'https://via.placeholder.com/150';
    const order = `#${currentCount + index + 1}`;
    
    // 1. Artist List (Dashboard)
    const elList = document.createElement('div');
    elList.className = 'artist-item';
    elList.innerHTML = `
      <div class="artist-item-left">
        <span class="artist-rank">${order}</span>
        <img src="${avatarUrl}" alt="${artist.name}" />
        <span class="artist-name">${artist.name}</span>
      </div>
      <i class="fa-solid fa-chevron-right"></i>
    `;
    artistList.appendChild(elList);

    // 2. Artist Grid (Full Artist View)
    const elGrid = document.createElement('div');
    elGrid.className = 'artist-grid-card';
    elGrid.innerHTML = `
      <img src="${avatarUrl}" alt="${artist.name}" />
      <h4>${artist.name}</h4>
    `;
    fullArtistGrid.appendChild(elGrid);
  });
}

function highlightActiveTrack(id) {
  currentTrackId = id;
  const rows = document.querySelectorAll('.playlist-row');
  rows.forEach(row => {
    if (row.dataset.id === id) {
      row.classList.add('active');
    } else {
      row.classList.remove('active');
    }
  });
}

function handlePlayTrack(uri, trackId) {
  if (!spotifyDeviceId || !accessToken) {
    showToast("Player chưa sẵn sàng hoặc yêu cầu Premium!");
    return;
  }

  axios.put(`https://api.spotify.com/v1/me/player/play?device_id=${spotifyDeviceId}`, {
    uris: [uri]
  }, {
    headers: { Authorization: `Bearer ${accessToken}` }
  }).then(() => {
    isPlaying = true;
    updatePlayButtonUI(true);
    currentTrackId = trackId;
    highlightActiveTrack(trackId);
    
    fetchArtistForDetail(trackId);
  }).catch(err => {
    console.error("Lỗi Play:", err);
    showToast("Không thể phát nhạc (Cần Premium)");
  });
}

async function fetchArtistForDetail(trackId) {
  try {
    const trackRes = await axios.get(`https://api.spotify.com/v1/tracks/${trackId}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const artistId = trackRes.data.artists[0].id;
    const artistRes = await axios.get(`https://api.spotify.com/v1/artists/${artistId}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    
    const avatarUrl = artistRes.data.images.length > 0 ? artistRes.data.images[0].url : 'https://via.placeholder.com/150';
    document.getElementById('td-artist-avatar').src = avatarUrl;
  } catch(e) {
    console.log("Could not fetch artist info", e);
  }
}

function setupPlayerControls() {
  document.getElementById('btn-play-pause')?.addEventListener('click', () => {
    if (!spotifyPlayer) return;
    spotifyPlayer.togglePlay().then(() => {
      console.log('Toggled playback!');
    });
  });

  document.getElementById('btn-next')?.addEventListener('click', () => {
    if (!spotifyPlayer) return;
    spotifyPlayer.nextTrack().then(() => {
      console.log('Skipped to next track!');
    });
  });

  document.getElementById('btn-prev')?.addEventListener('click', () => {
    if (!spotifyPlayer) return;
    spotifyPlayer.previousTrack().then(() => {
      console.log('Skipped to previous track!');
    });
  });

  document.getElementById('progress-bar')?.addEventListener('click', function(e) {
    if (!spotifyPlayer) return;
    spotifyPlayer.getCurrentState().then(state => {
      if (!state) return;
      const rect = this.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const percent = clickX / rect.width;
      const seekTime = state.duration * percent;
      spotifyPlayer.seek(seekTime);
    });
  });

  document.getElementById('volume-bar')?.addEventListener('click', function(e) {
    if (!spotifyPlayer) return;
    const rect = this.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const percent = Math.max(0, Math.min(1, clickX / rect.width));
    currentVolume = percent;
    spotifyPlayer.setVolume(currentVolume).then(() => {
      document.getElementById('volume-fill').style.width = `${percent * 100}%`;
      updateVolumeIcon(percent);
    });
  });

  document.getElementById('volume-icon')?.addEventListener('click', () => {
    if (!spotifyPlayer) return;
    if (document.getElementById('volume-fill').style.width === '0%') {
      currentVolume = 0.8;
      spotifyPlayer.setVolume(currentVolume).then(() => {
        document.getElementById('volume-fill').style.width = '80%';
        updateVolumeIcon(0.8);
      });
    } else {
      spotifyPlayer.setVolume(0).then(() => {
        document.getElementById('volume-fill').style.width = '0%';
        updateVolumeIcon(0);
      });
    }
  });
}

function updateVolumeIcon(vol) {
  const icon = document.getElementById('volume-icon');
  if (!icon) return;
  icon.className = '';
  if (vol === 0) icon.className = 'fa-solid fa-volume-xmark';
  else if (vol < 0.5) icon.className = 'fa-solid fa-volume-low';
  else icon.className = 'fa-solid fa-volume-high';
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(20px)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => {
      if(container.contains(toast)) container.removeChild(toast);
    }, 300);
  }, 3000);
}
