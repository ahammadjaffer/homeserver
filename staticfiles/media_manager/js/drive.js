/* NitroStream Drive — SPA File Manager */
'use strict';

// ─── STATE ─────────────────────────────────────────────────────────────────
const State = {
  currentSection: 'my_drive', // 'my_drive' | 'shared_users' | 'shared_user_contents' | 'shared_folder_contents'
  currentFolderId: null,
  sharedUserId: null,
  sharedUserName: '',
  sharedUsers: [],
  breadcrumbs: [{ id: null, name: 'My Drive' }],
  folders: [],
  files: [],
  viewMode: localStorage.getItem('ns_view') || 'grid',  // 'grid' | 'list'
  searchQuery: '',
  folderTree: [],
  uploadQueue: [],
  totalUploadBytes: 0,
  uploadedBytes: 0,
  uploadStartTime: 0,
  completedUploads: 0,
  lightboxIndex: -1,
  lightboxList: [],
  currentPage: 1,
  hasMore: false,
  isLoadingMore: false,
  totalFilesCount: 0,
  activeRequestId: 0,
};

const MAX_CONCURRENT = 3;
const PAGE_SIZE = 60;
let _infiniteScrollObserver = null;

// ─── UTILITIES ──────────────────────────────────────────────────────────────
function debounce(fn, delay = 300) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

function createElementFromHtml(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  return tpl.content.firstChild;
}

function resetSearchInput() {
  State.searchQuery = '';
  const inp = document.querySelector('.topbar-search input');
  if (inp) inp.value = '';
}

function buildPagedUrl(baseUrl, page = 1) {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(PAGE_SIZE),
  });
  const q = State.searchQuery.trim();
  if (q) params.set('search', q);
  return `${baseUrl}?${params.toString()}`;
}

function currentContentsBaseUrl() {
  if (State.currentSection === 'shared_user_contents' && State.sharedUserId != null) {
    return `/api/shared-with-me/users/${State.sharedUserId}/contents/`;
  }
  if (State.currentSection === 'shared_folder_contents' && State.currentFolderId != null) {
    return `/api/shared-with-me/folders/${State.currentFolderId}/contents/`;
  }
  return State.currentFolderId == null
    ? '/api/folders/contents/'
    : `/api/folders/${State.currentFolderId}/contents/`;
}

function disconnectInfiniteScroll() {
  if (_infiniteScrollObserver) {
    _infiniteScrollObserver.disconnect();
    _infiniteScrollObserver = null;
  }
}
function csrfToken() {
  return window.CSRF_TOKEN || document.querySelector('[name=csrfmiddlewaretoken]')?.value || '';
}

function formatBytes(b) {
  if (b === 0) return '0 B';
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
  if (b < 1073741824) return (b / 1048576).toFixed(1) + ' MB';
  return (b / 1073741824).toFixed(2) + ' GB';
}

function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function toast(msg, type = 'info') {
  const c = document.getElementById('toast-container');
  if (!c) return;
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  c.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

async function apiGet(url) {
  const r = await fetch(url, { headers: { 'X-CSRFToken': csrfToken() } });
  return r.json();
}

async function apiPost(url, body = {}) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken() },
    body: JSON.stringify(body),
  });
  return r.json();
}

// ─── FILE ICONS ─────────────────────────────────────────────────────────────
function fileIconSvg(iconType, cssClass = '') {
  const icons = {
    image: `<svg class="icon-image ${cssClass}" viewBox="0 0 24 24"><path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/></svg>`,
    video: `<svg class="icon-video ${cssClass}" viewBox="0 0 24 24"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"/></svg>`,
    audio: `<svg class="icon-audio ${cssClass}" viewBox="0 0 24 24"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>`,
    pdf:   `<svg class="icon-pdf ${cssClass}" viewBox="0 0 24 24"><path d="M20 2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-8.5 7.5c0 .83-.67 1.5-1.5 1.5H9v2H7.5V7H10c.83 0 1.5.67 1.5 1.5v1zm5 2c0 .83-.67 1.5-1.5 1.5h-2.5V7H15c.83 0 1.5.67 1.5 1.5v3zm4-3H19v1h1.5V11H19v2h-1.5V7h3v1.5z"/></svg>`,
    file:  `<svg class="icon-file ${cssClass}" viewBox="0 0 24 24"><path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>`,
    folder:`<svg viewBox="0 0 24 24" style="fill:var(--folder-color);width:52px;height:52px"><path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>`,
  };
  return icons[iconType] || icons.file;
}

// ─── NAVIGATION SWITCHING (MY DRIVE / SHARED DRIVE) ─────────────────────────
async function switchToMyDrive() {
  resetSearchInput();
  State.currentSection = 'my_drive';
  document.getElementById('nav-my-drive')?.classList.add('active');
  document.getElementById('nav-shared-drive')?.classList.remove('active');
  await loadFolder(null);
}

async function switchToSharedDrive() {
  State.currentSection = 'shared_users';
  document.getElementById('nav-shared-drive')?.classList.add('active');
  document.getElementById('nav-my-drive')?.classList.remove('active');
  closeSidebar();
  await loadSharedUsers();
}

// ─── SIDEBAR TOGGLE FOR MOBILE ──────────────────────────────────────────────
function toggleSidebar() {
  document.querySelector('.sidebar')?.classList.toggle('open');
  document.getElementById('sidebar-backdrop')?.classList.toggle('active');
}

function closeSidebar() {
  document.querySelector('.sidebar')?.classList.remove('open');
  document.getElementById('sidebar-backdrop')?.classList.remove('active');
}

// ─── LOAD FOLDER CONTENTS ───────────────────────────────────────────────────
async function loadFolder(folderId, opts = {}) {
  closeSidebar();
  const isNewFolder = State.currentSection !== 'my_drive' || State.currentFolderId !== folderId;
  if (isNewFolder && !opts.preserveSearch) {
    resetSearchInput();
  }

  State.currentSection = 'my_drive';
  State.currentFolderId = folderId;
  State.currentPage = 1;
  State.hasMore = false;
  State.isLoadingMore = false;
  document.getElementById('nav-my-drive')?.classList.add('active');
  document.getElementById('nav-shared-drive')?.classList.remove('active');

  const baseUrl = folderId == null
    ? '/api/folders/contents/'
    : `/api/folders/${folderId}/contents/`;

  const requestId = ++State.activeRequestId;
  disconnectInfiniteScroll();

  const data = await apiGet(buildPagedUrl(baseUrl, 1));
  if (requestId !== State.activeRequestId) return;
  if (!data.success) { toast('Failed to load folder', 'error'); return; }

  State.breadcrumbs = data.breadcrumbs;
  State.folders = data.folders || [];
  State.files = data.files || [];
  State.currentPage = data.page || 1;
  State.hasMore = Boolean(data.has_more);
  State.totalFilesCount = typeof data.total_count === 'number' ? data.total_count : State.files.length;

  renderBreadcrumbs();
  renderContents();
  renderSidebarTree();
  updateToolbarCount();

  if (!opts.preserveScroll) {
    const area = document.getElementById('files-area');
    if (area) area.scrollTop = 0;
  }
}

// ─── LOAD SHARED DRIVE (SHARED WITH ME) ─────────────────────────────────────
async function loadSharedUsers() {
  closeSidebar();
  resetSearchInput();
  disconnectInfiniteScroll();
  const requestId = ++State.activeRequestId;
  const data = await apiGet('/api/shared-with-me/users/');
  if (requestId !== State.activeRequestId) return;
  if (!data.success) { toast('Failed to load shared drives', 'error'); return; }

  State.currentSection = 'shared_users';
  State.sharedUsers = data.users || [];
  State.sharedUserId = null;
  State.sharedUserName = '';
  State.currentFolderId = null;
  State.breadcrumbs = [{ id: null, name: 'Shared Drive', type: 'shared_root' }];
  State.folders = [];
  State.files = [];
  State.currentPage = 1;
  State.hasMore = false;
  State.isLoadingMore = false;
  State.totalFilesCount = 0;

  renderBreadcrumbs();
  renderSharedUsers();
  updateToolbarCount();
}

function renderSharedUsers() {
  const area = document.getElementById('files-area');
  if (!area) return;

  const q = State.searchQuery.toLowerCase();
  const filteredUsers = State.sharedUsers.filter(u => u.username.toLowerCase().includes(q));

  if (filteredUsers.length === 0) {
    area.innerHTML = `<div class="empty-state">
      <svg viewBox="0 0 24 24"><path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/></svg>
      <p>${State.searchQuery ? 'No shared drives match your search.' : 'No shared drives yet. When other users share files or folders with you, they will appear here.'}</p>
    </div>`;
    return;
  }

  let html = '';
  if (State.viewMode === 'grid') {
    html += `<div class="section-heading">Users Who Shared With You</div><div class="file-grid">`;
    filteredUsers.forEach(u => {
      html += `<div class="file-card shared-user-card" onclick="loadSharedUserContents(${u.id}, '${escAttr(u.username)}')">
        <div class="card-thumb shared-user-thumb">
          <div class="shared-user-avatar">${esc(u.username.slice(0, 1).toUpperCase())}</div>
        </div>
        <div class="card-info">
          <div class="card-name" title="${escAttr(u.username)}">${esc(u.username)}</div>
          <div class="card-meta">${u.total_items} shared item${u.total_items !== 1 ? 's' : ''}</div>
        </div>
      </div>`;
    });
    html += `</div>`;
  } else {
    html += `<div class="section-heading" style="display:flex;gap:8px;padding:8px 12px;margin-top:8px;">
      <span style="flex:1">User</span>
      <span style="width:120px;text-align:right">Shared Items</span>
    </div><div class="file-list">`;
    filteredUsers.forEach(u => {
      html += `<div class="list-item shared-user-card" onclick="loadSharedUserContents(${u.id}, '${escAttr(u.username)}')">
        <div class="list-icon">
          <div class="shared-user-avatar-sm">${esc(u.username.slice(0, 1).toUpperCase())}</div>
        </div>
        <div class="list-name">${esc(u.username)}</div>
        <div class="list-size" style="width:120px">${u.total_items} item${u.total_items !== 1 ? 's' : ''}</div>
      </div>`;
    });
    html += `</div>`;
  }

  area.innerHTML = html;
}

async function loadSharedUserContents(userId, username, opts = {}) {
  closeSidebar();
  const isNewTarget = State.currentSection !== 'shared_user_contents' || State.sharedUserId !== userId;
  if (isNewTarget && !opts.preserveSearch) {
    resetSearchInput();
  }

  State.currentSection = 'shared_user_contents';
  State.sharedUserId = userId;
  State.sharedUserName = username;
  State.currentFolderId = null;
  State.currentPage = 1;
  State.hasMore = false;
  State.isLoadingMore = false;

  const requestId = ++State.activeRequestId;
  disconnectInfiniteScroll();

  const data = await apiGet(buildPagedUrl(`/api/shared-with-me/users/${userId}/contents/`, 1));
  if (requestId !== State.activeRequestId) return;
  if (!data.success) { toast('Failed to load shared contents', 'error'); return; }

  State.breadcrumbs = data.breadcrumbs;
  State.folders = data.folders || [];
  State.files = data.files || [];
  State.currentPage = data.page || 1;
  State.hasMore = Boolean(data.has_more);
  State.totalFilesCount = typeof data.total_count === 'number' ? data.total_count : State.files.length;

  renderBreadcrumbs();
  renderContents();
  updateToolbarCount();

  if (!opts.preserveScroll) {
    const area = document.getElementById('files-area');
    if (area) area.scrollTop = 0;
  }
}

async function loadSharedFolderContents(folderId, opts = {}) {
  closeSidebar();
  const isNewFolder = State.currentSection !== 'shared_folder_contents' || State.currentFolderId !== folderId;
  if (isNewFolder && !opts.preserveSearch) {
    resetSearchInput();
  }

  State.currentSection = 'shared_folder_contents';
  State.currentFolderId = folderId;
  State.currentPage = 1;
  State.hasMore = false;
  State.isLoadingMore = false;

  const requestId = ++State.activeRequestId;
  disconnectInfiniteScroll();

  const data = await apiGet(buildPagedUrl(`/api/shared-with-me/folders/${folderId}/contents/`, 1));
  if (requestId !== State.activeRequestId) return;
  if (!data.success) { toast('Failed to load shared folder', 'error'); return; }

  State.breadcrumbs = data.breadcrumbs;
  State.folders = data.folders || [];
  State.files = data.files || [];
  State.currentPage = data.page || 1;
  State.hasMore = Boolean(data.has_more);
  State.totalFilesCount = typeof data.total_count === 'number' ? data.total_count : State.files.length;

  renderBreadcrumbs();
  renderContents();
  updateToolbarCount();

  if (!opts.preserveScroll) {
    const area = document.getElementById('files-area');
    if (area) area.scrollTop = 0;
  }
}

// ─── RENDER BREADCRUMBS ──────────────────────────────────────────────────────
function renderBreadcrumbs() {
  const bar = document.getElementById('breadcrumb-bar');
  if (!bar) return;
  bar.innerHTML = State.breadcrumbs.map((bc, i) => {
    const isLast = i === State.breadcrumbs.length - 1;
    const sep = i > 0 ? `<span class="bc-sep">/</span>` : '';
    let clickHandler = '';
    if (!isLast) {
      if (bc.type === 'shared_root') {
        clickHandler = 'loadSharedUsers()';
      } else if (bc.type === 'shared_user') {
        clickHandler = `loadSharedUserContents(${bc.id}, '${escAttr(bc.name)}')`;
      } else if (State.currentSection.startsWith('shared_') && bc.id != null) {
        clickHandler = `loadSharedFolderContents(${bc.id})`;
      } else {
        clickHandler = `loadFolder(${JSON.stringify(bc.id)})`;
      }
    }
    return `${sep}<span class="bc-item ${isLast ? 'active' : ''}" 
      ${clickHandler ? `onclick="${clickHandler}"` : ''}>${esc(bc.name)}</span>`;
  }).join('');
}

// ─── RENDER FILE GRID / LIST (DOCUMENTFRAGMENT + INFINITE SCROLL) ───────────
function getSkeletonHtml() {
  if (State.viewMode === 'grid') {
    const cards = Array.from({ length: 6 }, () => `
      <div class="loading-skeleton skeleton-card">
        <div class="skeleton-thumb"></div>
        <div class="skeleton-info">
          <div class="skeleton-line"></div>
          <div class="skeleton-line short"></div>
        </div>
      </div>`).join('');
    return `<div class="skeleton-grid">${cards}</div>`;
  }
  const rows = Array.from({ length: 4 }, () => `
    <div class="loading-skeleton skeleton-row">
      <div class="skeleton-line"></div>
    </div>`).join('');
  return `<div class="skeleton-list">${rows}</div>`;
}

function renderContents() {
  if (State.currentSection === 'shared_users') {
    disconnectInfiniteScroll();
    renderSharedUsers();
    return;
  }

  const area = document.getElementById('files-area');
  if (!area) return;

  disconnectInfiniteScroll();

  const folders = State.folders;
  const files = State.files;

  if (folders.length === 0 && files.length === 0) {
    const emptyMsg = State.searchQuery.trim()
      ? 'No results found.'
      : (State.currentSection.startsWith('shared_')
          ? 'No files or folders shared in this location.'
          : 'This folder is empty. Upload files or create a folder to get started.');
    const emptyNode = createElementFromHtml(`<div class="empty-state">
      <svg viewBox="0 0 24 24"><path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>
      <p>${emptyMsg}</p>
    </div>`);
    area.replaceChildren(emptyNode);
    return;
  }

  const frag = document.createDocumentFragment();

  if (State.viewMode === 'grid') {
    if (folders.length) {
      frag.appendChild(createElementFromHtml('<div class="section-heading">Folders</div>'));
      const folderGrid = document.createElement('div');
      folderGrid.className = 'file-grid';
      const folderFrag = document.createDocumentFragment();
      folders.forEach(f => folderFrag.appendChild(createElementFromHtml(renderFolderCard(f))));
      folderGrid.appendChild(folderFrag);
      frag.appendChild(folderGrid);
    }
    if (files.length) {
      frag.appendChild(createElementFromHtml('<div class="section-heading">Files</div>'));
      const fileGrid = document.createElement('div');
      fileGrid.className = 'file-grid';
      fileGrid.id = 'files-items-container';
      const fileFrag = document.createDocumentFragment();
      files.forEach(f => fileFrag.appendChild(createElementFromHtml(renderFileCard(f))));
      fileGrid.appendChild(fileFrag);
      frag.appendChild(fileGrid);
    }
  } else {
    // List view — header row
    frag.appendChild(createElementFromHtml(`<div class="section-heading" style="display:flex;gap:8px;padding:8px 12px;margin-top:8px;">
      <span style="flex:1">Name</span>
      <span style="width:80px;text-align:right">Size</span>
      <span style="width:120px;text-align:right">Modified</span>
      <span style="width:36px"></span>
    </div>`));
    const listWrap = document.createElement('div');
    listWrap.className = 'file-list';
    listWrap.id = 'files-items-container';
    const listFrag = document.createDocumentFragment();
    folders.forEach(f => listFrag.appendChild(createElementFromHtml(renderFolderListItem(f))));
    files.forEach(f => listFrag.appendChild(createElementFromHtml(renderFileListItem(f))));
    listWrap.appendChild(listFrag);
    frag.appendChild(listWrap);
  }

  if (State.hasMore) {
    const sentinel = document.createElement('div');
    sentinel.id = 'load-sentinel';
    sentinel.className = 'load-sentinel';
    frag.appendChild(sentinel);
  }

  area.replaceChildren(frag);

  if (State.hasMore) {
    setupInfiniteScroll();
  }
}

function appendFiles(newFiles) {
  if (!newFiles || !newFiles.length) return;
  const container = document.getElementById('files-items-container');
  if (!container) {
    renderContents();
    return;
  }

  const frag = document.createDocumentFragment();
  if (State.viewMode === 'grid') {
    newFiles.forEach(f => frag.appendChild(createElementFromHtml(renderFileCard(f))));
  } else {
    newFiles.forEach(f => frag.appendChild(createElementFromHtml(renderFileListItem(f))));
  }
  container.appendChild(frag);
}

async function loadMoreFiles() {
  if (!State.hasMore || State.isLoadingMore || State.currentSection === 'shared_users') return;

  const requestId = State.activeRequestId;
  const nextPage = State.currentPage + 1;
  State.isLoadingMore = true;

  const sentinel = document.getElementById('load-sentinel');
  if (sentinel) sentinel.innerHTML = getSkeletonHtml();

  try {
    const data = await apiGet(buildPagedUrl(currentContentsBaseUrl(), nextPage));
    if (requestId !== State.activeRequestId) return;
    if (!data.success) {
      toast('Failed to load more files', 'error');
      return;
    }

    const existingIds = new Set(State.files.map(f => f.id));
    const newFiles = (data.files || []).filter(f => !existingIds.has(f.id));
    State.files = State.files.concat(newFiles);
    State.currentPage = data.page || nextPage;
    State.hasMore = Boolean(data.has_more);
    if (typeof data.total_count === 'number') {
      State.totalFilesCount = data.total_count;
    }

    appendFiles(newFiles);
    updateToolbarCount();

    const updatedSentinel = document.getElementById('load-sentinel');
    if (updatedSentinel) {
      if (State.hasMore) {
        updatedSentinel.innerHTML = '';
        if (_infiniteScrollObserver) {
          _infiniteScrollObserver.unobserve(updatedSentinel);
          _infiniteScrollObserver.observe(updatedSentinel);
        }
      } else {
        disconnectInfiniteScroll();
        updatedSentinel.remove();
      }
    }
  } catch (err) {
    if (requestId === State.activeRequestId) {
      toast('Network error loading more files', 'error');
    }
  } finally {
    if (requestId === State.activeRequestId) {
      State.isLoadingMore = false;
      const s = document.getElementById('load-sentinel');
      if (s && State.hasMore) s.innerHTML = '';
    }
  }
}

function setupInfiniteScroll() {
  disconnectInfiniteScroll();
  const area = document.getElementById('files-area');
  const sentinel = document.getElementById('load-sentinel');
  if (!sentinel || !('IntersectionObserver' in window)) return;

  _infiniteScrollObserver = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      loadMoreFiles();
    }
  }, {
    root: area || null,
    rootMargin: '400px 0px',
    threshold: 0.01,
  });

  _infiniteScrollObserver.observe(sentinel);
}

function renderFolderCard(f) {
  const isShared = State.currentSection.startsWith('shared_');
  const dblClickAction = isShared ? `loadSharedFolderContents(${f.id})` : `loadFolder(${f.id})`;
  const clickAction = `handleCardClick(event,'folder',${f.id},'${escAttr(f.name)}')`;

  return `<div class="file-card folder-card" 
      ondblclick="${dblClickAction}"
      oncontextmenu="showContextMenu(event,'folder',${f.id},'${escAttr(f.name)}')" 
      onclick="${clickAction}">
    <div class="card-thumb">${fileIconSvg('folder')}</div>
    <div class="card-info">
      <div class="card-name" title="${escAttr(f.name)}">${esc(f.name)}</div>
      <div class="card-meta">${f.file_count} item${f.file_count !== 1 ? 's' : ''}</div>
    </div>
    <button class="card-menu-btn" onclick="event.stopPropagation();showContextMenu(event,'folder',${f.id},'${escAttr(f.name)}')">
      <svg viewBox="0 0 24 24"><path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>
    </button>
  </div>`;
}

function renderFileCard(f) {
  const ext = f.filename.split('.').pop().toUpperCase().slice(0, 5);
  const isVideo = f.icon_type === 'video' || (f.mime_type && f.mime_type.startsWith('video/'));
  const hasPreview = Boolean(f.preview_url);

  let thumbInner = '';
  if (f.thumbnail_url) {
    thumbInner += `<img class="thumb-img" src="${f.thumbnail_url}" alt="${escAttr(f.filename)}" loading="lazy" decoding="async">`;
  } else {
    thumbInner += `<div class="file-icon-wrap">${fileIconSvg(f.icon_type)}<span>${ext}</span></div>`;
  }

  if (isVideo && hasPreview) {
    thumbInner += `<img class="preview-img" alt="Preview" style="display:none;" loading="lazy" decoding="async">`;
  }

  const badgeIcon = isVideo ? `<svg class="badge-mini-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>` : '';
  const badgeClass = isVideo ? 'type-badge badge-video' : 'type-badge';

  return `<div class="file-card ${isVideo ? 'video-card' : ''}"
      data-file-id="${f.id}"
      data-is-video="${isVideo ? 'true' : 'false'}"
      data-preview-url="${escAttr(f.preview_url || '')}"
      onclick="handleFileClick(event,${f.id},'${escAttr(f.filename)}','${escAttr(f.mime_type)}','${escAttr(f.stream_url)}')"
      oncontextmenu="showContextMenu(event,'file',${f.id},'${escAttr(f.filename)}')">
    <div class="card-thumb">
      ${thumbInner}
      <span class="${badgeClass}">${badgeIcon}${ext}</span>
    </div>
    <div class="card-info">
      <div class="card-name" title="${escAttr(f.filename)}">${esc(f.filename)}</div>
      <div class="card-meta">${formatBytes(f.file_size)}</div>
    </div>
    <button class="card-menu-btn" onclick="event.stopPropagation();showContextMenu(event,'file',${f.id},'${escAttr(f.filename)}')">
      <svg viewBox="0 0 24 24"><path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>
    </button>
  </div>`;
}

function renderFolderListItem(f) {
  const isShared = State.currentSection.startsWith('shared_');
  const dblClickAction = isShared ? `loadSharedFolderContents(${f.id})` : `loadFolder(${f.id})`;

  return `<div class="list-item" ondblclick="${dblClickAction}"
      oncontextmenu="showContextMenu(event,'folder',${f.id},'${escAttr(f.name)}')">
    <div class="list-icon">${fileIconSvg('folder','').replace('width:52px;height:52px','').replace('52px','22px')}</div>
    <div class="list-name">${esc(f.name)}</div>
    <div class="list-size">${f.file_count} items</div>
    <div class="list-date">${formatDate(f.created_at)}</div>
    <div class="list-actions">
      <button class="list-menu-btn" onclick="event.stopPropagation();showContextMenu(event,'folder',${f.id},'${escAttr(f.name)}')">
        <svg viewBox="0 0 24 24"><path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>
      </button>
    </div>
  </div>`;
}

function renderFileListItem(f) {
  return `<div class="list-item"
      onclick="handleFileClick(event,${f.id},'${escAttr(f.filename)}','${escAttr(f.mime_type)}','${escAttr(f.stream_url)}')"
      oncontextmenu="showContextMenu(event,'file',${f.id},'${escAttr(f.filename)}')">
    <div class="list-icon">${fileIconSvg(f.icon_type,'').replace('width:52px;height:52px','').replace('52px','22px')}</div>
    <div class="list-name" title="${escAttr(f.filename)}">${esc(f.filename)}</div>
    <div class="list-size">${formatBytes(f.file_size)}</div>
    <div class="list-date">${formatDate(f.created_at)}</div>
    <div class="list-actions">
      <button class="list-menu-btn" onclick="event.stopPropagation();showContextMenu(event,'file',${f.id},'${escAttr(f.filename)}')">
        <svg viewBox="0 0 24 24"><path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>
      </button>
    </div>
  </div>`;
}

function updateToolbarCount() {
  const el = document.getElementById('toolbar-count');
  if (!el) return;
  if (State.currentSection === 'shared_users') {
    el.textContent = `${State.sharedUsers.length} user${State.sharedUsers.length !== 1 ? 's' : ''}`;
  } else {
    const fileCount = typeof State.totalFilesCount === 'number' ? State.totalFilesCount : State.files.length;
    el.textContent = `${State.folders.length} folder${State.folders.length !== 1 ? 's' : ''}, ${fileCount.toLocaleString()} file${fileCount !== 1 ? 's' : ''}`;
  }
}

// ─── SIDEBAR FOLDER TREE ─────────────────────────────────────────────────────
async function loadSidebarTree() {
  const data = await apiGet('/api/folders/tree/');
  if (data.success) { State.folderTree = data.tree; renderSidebarTree(); }
}

function renderSidebarTree() {
  const el = document.getElementById('sidebar-tree');
  if (!el) return;
  const html = buildTreeHtml(State.folderTree, 0);
  el.innerHTML = html || `<div style="padding:8px 22px;font-size:0.78rem;color:var(--text-muted)">No folders yet</div>`;
}

function buildTreeHtml(nodes, depth) {
  return nodes.map(f => {
    const active = State.currentFolderId === f.id ? 'active' : '';
    const sub = (f.subfolders && f.subfolders.length)
      ? `<div class="tree-sub">${buildTreeHtml(f.subfolders, depth + 1)}</div>` : '';
    return `<div class="tree-item ${active}" style="padding-left:${10 + depth*10}px"
        onclick="loadFolder(${f.id})">
      <svg viewBox="0 0 24 24"><path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>
      <span class="tree-item-name">${esc(f.name)}</span>
      <span class="tree-item-count">${f.file_count}</span>
    </div>${sub}`;
  }).join('');
}

// ─── CARD CLICK HANDLING ─────────────────────────────────────────────────────
function handleCardClick(event, type, id, name) {
  if (type === 'folder') {
    if (window.innerWidth <= 768) {
      if (State.currentSection.startsWith('shared_')) {
        loadSharedFolderContents(id);
      } else {
        loadFolder(id);
      }
    }
  }
}

function handleFileClick(event, id, filename, mimeType, streamUrl) {
  if (mimeType && (mimeType.startsWith('image/') || mimeType.startsWith('video/'))) {
    openMediaLightbox(id);
  } else {
    window.open(streamUrl, '_blank');
  }
}

// ─── CONTEXT MENU ────────────────────────────────────────────────────────────
let _ctx = { type: null, id: null, name: null };

function showContextMenu(event, type, id, name) {
  event.preventDefault();
  event.stopPropagation();
  _ctx = { type, id, name };

  const menu = document.getElementById('context-menu');
  if (!menu) return;

  const isShared = State.currentSection.startsWith('shared_');

  // Build items
  let items = '';
  if (isShared) {
    if (type === 'folder') {
      items = `
        <div class="ctx-item" onclick="ctxOpen()">
          <svg viewBox="0 0 24 24"><path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>Open
        </div>`;
    } else {
      items = `
        <div class="ctx-item" onclick="ctxOpenFile()">
          <svg viewBox="0 0 24 24"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zm0 12.5c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>Open / Preview
        </div>
        <div class="ctx-item" onclick="ctxDownloadFile()">
          <svg viewBox="0 0 24 24"><path d="M12 16l-5-5h3V4h4v7h3l-5 5zm9 4H3v-2h18v2z"/></svg>Download
        </div>`;
    }
  } else {
    if (type === 'folder') {
      items = `
        <div class="ctx-item" onclick="ctxOpen()">
          <svg viewBox="0 0 24 24"><path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>Open
        </div>
        <div class="ctx-item" onclick="ctxShare()">
          <svg viewBox="0 0 24 24"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z"/></svg>Share / Link
        </div>
        <div class="ctx-item" onclick="ctxRenameFolder()">
          <svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>Rename
        </div>
        <div class="ctx-divider"></div>
        <div class="ctx-item danger" onclick="ctxDeleteFolder()">
          <svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>Delete
        </div>`;
    } else {
      items = `
        <div class="ctx-item" onclick="ctxOpenFile()">
          <svg viewBox="0 0 24 24"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zm0 12.5c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>Open / Preview
        </div>
        <div class="ctx-item" onclick="ctxShare()">
          <svg viewBox="0 0 24 24"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z"/></svg>Share / Link
        </div>
        <div class="ctx-item" onclick="ctxDownloadFile()">
          <svg viewBox="0 0 24 24"><path d="M12 16l-5-5h3V4h4v7h3l-5 5zm9 4H3v-2h18v2z"/></svg>Download
        </div>
        <div class="ctx-item" onclick="ctxRenameFile()">
          <svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>Rename
        </div>
        <div class="ctx-item" onclick="ctxMoveFile()">
          <svg viewBox="0 0 24 24"><path d="M20 6h-8l-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 12H4V8h16v10z"/></svg>Move to…
        </div>
        <div class="ctx-divider"></div>
        <div class="ctx-item danger" onclick="ctxDeleteFile()">
          <svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>Delete
        </div>`;
    }
  }

  menu.innerHTML = items;
  menu.classList.add('open');

  // Position
  const x = Math.min(event.clientX, window.innerWidth - 200);
  const y = Math.min(event.clientY, window.innerHeight - 240);
  menu.style.left = x + 'px';
  menu.style.top  = y + 'px';
}

function hideContextMenu() {
  const menu = document.getElementById('context-menu');
  if (menu) menu.classList.remove('open');
}

// Context menu actions
function ctxOpen() {
  hideContextMenu();
  if (_ctx.type === 'folder') {
    if (State.currentSection.startsWith('shared_')) {
      loadSharedFolderContents(_ctx.id);
    } else {
      loadFolder(_ctx.id);
    }
  }
}
function ctxOpenFile()    {
  const file = State.files.find(f => f.id === _ctx.id);
  if (file) handleFileClick(null, file.id, file.filename, file.mime_type, file.stream_url);
  hideContextMenu();
}
function ctxDownloadFile() {
  const file = State.files.find(f => f.id === _ctx.id);
  if (file) {
    const a = document.createElement('a');
    a.href = file.stream_url; a.download = file.filename; a.click();
  }
  hideContextMenu();
}

function ctxShare() {
  hideContextMenu();
  openShareModal(_ctx.type, _ctx.id, _ctx.name);
}

function ctxRenameFolder() {
  hideContextMenu();
  showModal('rename-modal');
  const inp = document.getElementById('rename-input');
  if (inp) { inp.value = _ctx.name; inp.focus(); inp.select(); }
  document.getElementById('rename-confirm').onclick = async () => {
    const newName = document.getElementById('rename-input').value.trim();
    if (!newName) return;
    const data = await apiPost(`/api/folders/${_ctx.id}/rename/`, { name: newName });
    hideModal('rename-modal');
    if (data.success) { toast('Folder renamed'); await loadFolder(State.currentFolderId); await loadSidebarTree(); }
    else toast(data.error || 'Rename failed', 'error');
  };
}

function ctxRenameFile() {
  hideContextMenu();
  showModal('rename-modal');
  const inp = document.getElementById('rename-input');
  if (inp) { inp.value = _ctx.name; inp.focus(); inp.select(); }
  document.getElementById('rename-confirm').onclick = async () => {
    const newName = document.getElementById('rename-input').value.trim();
    if (!newName) return;
    const data = await apiPost(`/api/files/${_ctx.id}/rename/`, { filename: newName });
    hideModal('rename-modal');
    if (data.success) { toast('File renamed'); await loadFolder(State.currentFolderId); }
    else toast(data.error || 'Rename failed', 'error');
  };
}

async function ctxDeleteFolder() {
  hideContextMenu();
  if (!confirm(`Delete folder "${_ctx.name}" and all its contents? This cannot be undone.`)) return;
  const data = await apiPost(`/api/folders/${_ctx.id}/delete/`);
  if (data.success) { toast('Folder deleted'); await loadFolder(State.currentFolderId); await loadSidebarTree(); }
  else toast(data.error || 'Delete failed', 'error');
}

async function ctxDeleteFile() {
  hideContextMenu();
  if (!confirm(`Delete "${_ctx.name}"? This cannot be undone.`)) return;
  const data = await apiPost(`/api/files/${_ctx.id}/delete/`);
  if (data.success) { toast('File deleted'); await loadFolder(State.currentFolderId); updateQuota(); }
  else toast(data.error || 'Delete failed', 'error');
}

function ctxMoveFile() {
  hideContextMenu();
  showMoveModal(_ctx.id, _ctx.name);
}

// ─── MOVE MODAL ──────────────────────────────────────────────────────────────
let _moveSelectedFolderId = null;

function showMoveModal(fileId, fileName) {
  _moveSelectedFolderId = null;
  const list = document.getElementById('folder-picker-list');
  if (!list) return;

  // Flatten folder tree for picking
  const all = [];
  const flatten = (nodes, depth) => nodes.forEach(f => {
    all.push({ id: f.id, name: f.name, depth });
    if (f.subfolders && f.subfolders.length) flatten(f.subfolders, depth + 1);
  });
  // Root option
  all.push({ id: null, name: 'My Drive (root)', depth: 0 });
  flatten(State.folderTree, 0);

  list.innerHTML = all.map(f => `
    <div class="folder-pick-item" onclick="selectMoveTarget(this, ${JSON.stringify(f.id)})" style="padding-left:${14 + (f.depth||0)*12}px">
      <svg viewBox="0 0 24 24" style="width:15px;height:15px;fill:var(--folder-color);flex-shrink:0"><path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>
      ${esc(f.name)}
    </div>
  `).join('');

  showModal('move-modal');

  document.getElementById('move-confirm').onclick = async () => {
    const data = await apiPost(`/api/files/${fileId}/move/`, { folder_id: _moveSelectedFolderId });
    hideModal('move-modal');
    if (data.success) { toast('File moved'); await loadFolder(State.currentFolderId); await loadSidebarTree(); }
    else toast(data.error || 'Move failed', 'error');
  };
}

function selectMoveTarget(el, folderId) {
  document.querySelectorAll('.folder-pick-item').forEach(i => i.classList.remove('selected'));
  el.classList.add('selected');
  _moveSelectedFolderId = folderId;
}

// ─── NEW FOLDER ──────────────────────────────────────────────────────────────
function createFolderPrompt() {
  if (State.currentSection.startsWith('shared_')) {
    toast('Creating folders is only allowed in My Drive.', 'error');
    return;
  }
  showModal('rename-modal');
  const inp = document.getElementById('rename-input');
  const title = document.getElementById('rename-modal-title');
  if (title) title.textContent = 'New Folder';
  if (inp) { inp.value = 'Untitled Folder'; inp.focus(); inp.select(); }
  document.getElementById('rename-confirm').onclick = async () => {
    const name = document.getElementById('rename-input').value.trim();
    if (!name) return;
    const data = await apiPost('/api/folders/create/', { name, parent_id: State.currentFolderId });
    hideModal('rename-modal');
    if (title) title.textContent = 'Rename';
    if (data.success) { toast('Folder created'); await loadFolder(State.currentFolderId); await loadSidebarTree(); }
    else toast(data.error || 'Failed to create folder', 'error');
  };
}

// ─── MODAL HELPERS ───────────────────────────────────────────────────────────
function showModal(id) { document.getElementById(id)?.classList.add('active'); }
function hideModal(id) { document.getElementById(id)?.classList.remove('active'); }

// ─── UPLOAD ──────────────────────────────────────────────────────────────────
function openUploadPanel() {
  if (State.currentSection.startsWith('shared_')) {
    switchToMyDrive();
  }
  document.getElementById('upload-panel').classList.add('open');
}
function closeUploadPanel() {
  document.getElementById('upload-panel').classList.remove('open');
}

function triggerFileInput() {
  document.getElementById('file-input').click();
}

function onFilesSelected(files) {
  if (!files || files.length === 0) return;
  openUploadPanel();

  const quotaBytes = (window.USER_STORAGE_QUOTA_MB || 5000) * 1048576;
  const usedBytes  = window.USER_USED_BYTES || 0;
  const totalNew   = Array.from(files).reduce((a, f) => a + f.size, 0);

  if (totalNew > quotaBytes - usedBytes) {
    toast(`Not enough storage. Needs ${formatBytes(totalNew)}, available ${formatBytes(quotaBytes - usedBytes)}.`, 'error');
    return;
  }

  State.uploadQueue = Array.from(files).map((file, idx) => ({
    id: idx, file, status: 'pending', uploadedBytes: 0
  }));
  State.totalUploadBytes = totalNew;
  State.uploadedBytes = 0;
  State.completedUploads = 0;
  State.uploadStartTime = Date.now();

  renderQueue();
  document.getElementById('upload-progress-section').style.display = 'block';
  processUploads();
}

function renderQueue() {
  const el = document.getElementById('upload-queue');
  if (!el) return;
  el.innerHTML = State.uploadQueue.map(item => `
    <div class="queue-item">
      <span class="queue-fname">${esc(item.file.name)}</span>
      <span class="queue-badge badge-pending" id="ubadge-${item.id}">Pending</span>
    </div>
  `).join('');
}

function setBadge(id, text, cls) {
  const el = document.getElementById(`ubadge-${id}`);
  if (el) { el.textContent = text; el.className = `queue-badge ${cls}`; }
}

function processUploads() {
  const active  = State.uploadQueue.filter(i => i.status === 'uploading').length;
  const pending = State.uploadQueue.filter(i => i.status === 'pending');
  if (active < MAX_CONCURRENT && pending.length) {
    uploadFile(pending[0]);
    processUploads();
  }
}

function uploadFile(item) {
  item.status = 'uploading';
  setBadge(item.id, 'Uploading…', 'badge-uploading');

  const fd = new FormData();
  fd.append('file', item.file);
  if (State.currentFolderId != null) fd.append('folder_id', State.currentFolderId);

  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/files/upload/', true);
  xhr.setRequestHeader('X-CSRFToken', csrfToken());

  let prev = 0;
  xhr.upload.onprogress = e => {
    if (e.lengthComputable) {
      State.uploadedBytes += e.loaded - prev;
      prev = e.loaded;
      updateUploadProgress();
    }
  };

  xhr.onload = async () => {
    State.completedUploads++;
    if (xhr.status === 200 || xhr.status === 201) {
      const res = JSON.parse(xhr.responseText);
      if (res.success) {
        setBadge(item.id, 'Done', 'badge-done');
        item.status = 'done';
        // Update used bytes globally
        window.USER_USED_BYTES = (window.USER_USED_BYTES || 0) + item.file.size;
        updateQuota();
      } else {
        setBadge(item.id, 'Failed', 'badge-failed');
        item.status = 'failed';
        toast(`Upload failed: ${res.error || 'Unknown error'}`, 'error');
      }
    } else {
      setBadge(item.id, 'Failed', 'badge-failed');
      item.status = 'failed';
    }
    onUploadComplete();
  };

  xhr.onerror = () => {
    item.status = 'failed';
    setBadge(item.id, 'Failed', 'badge-failed');
    State.completedUploads++;
    onUploadComplete();
  };

  xhr.send(fd);
}

function updateUploadProgress() {
  const pct = Math.min(100, Math.round((State.uploadedBytes / State.totalUploadBytes) * 100));
  const fill = document.getElementById('upload-bar-fill');
  const pctEl = document.getElementById('upload-pct');
  const summEl = document.getElementById('upload-summary');
  if (fill) fill.style.width = pct + '%';
  if (pctEl) pctEl.textContent = pct + '%';
  if (summEl) summEl.textContent = `${State.completedUploads} / ${State.uploadQueue.length} files`;

  const elapsed = (Date.now() - State.uploadStartTime) / 1000;
  if (elapsed > 0) {
    const speed = (State.uploadedBytes / 1048576 / elapsed).toFixed(1);
    const rem = State.totalUploadBytes - State.uploadedBytes;
    const eta = Math.round(rem / (State.uploadedBytes / elapsed));
    const speedEl = document.getElementById('upload-speed');
    const etaEl   = document.getElementById('upload-eta');
    if (speedEl) speedEl.textContent = `${speed} MB/s`;
    if (etaEl && isFinite(eta)) etaEl.textContent = `ETA: ${eta}s`;
  }
}

async function onUploadComplete() {
  processUploads();
  if (State.completedUploads === State.uploadQueue.length) {
    const summEl = document.getElementById('upload-summary');
    if (summEl) summEl.textContent = `🎉 All ${State.uploadQueue.length} file(s) uploaded!`;
    await loadFolder(State.currentFolderId);
  }
}

// ─── QUOTA BAR ───────────────────────────────────────────────────────────────
function updateQuota() {
  const used  = window.USER_USED_BYTES || 0;
  const quota = (window.USER_STORAGE_QUOTA_MB || 5000) * 1048576;
  const pct   = Math.min(100, (used / quota) * 100).toFixed(1);
  const fill  = document.getElementById('sidebar-quota-fill');
  const label = document.getElementById('sidebar-quota-label');
  if (fill)  fill.style.width = pct + '%';
  if (label) label.textContent = `${formatBytes(used)} of ${formatBytes(quota)} used`;
}

// ─── LIGHTBOX (GALLERY VIEWER & SWIPE GESTURES) ───────────────────────────
function getLightboxMediaList() {
  const q = State.searchQuery.toLowerCase();
  return State.files.filter(f => {
    const matchesSearch = !q || f.filename.toLowerCase().includes(q);
    const isMedia = f.mime_type && (f.mime_type.startsWith('image/') || f.mime_type.startsWith('video/'));
    return matchesSearch && isMedia;
  });
}

function openMediaLightbox(fileId) {
  const list = getLightboxMediaList();
  State.lightboxList = list;
  let idx = list.findIndex(f => f.id === fileId);
  if (idx === -1) {
    const fallback = State.files.find(f => f.id === fileId);
    if (fallback) {
      State.lightboxList = [fallback];
      idx = 0;
    } else {
      return;
    }
  }
  showLightboxItem(idx);
}

function openImageLightbox(src, filename) {
  const file = State.files.find(f => f.stream_url === src || f.filename === filename);
  if (file) {
    openMediaLightbox(file.id);
  } else {
    State.lightboxList = [{ filename, stream_url: src, mime_type: 'image/jpeg' }];
    showLightboxItem(0);
  }
}

function openVideoLightbox(src, filename) {
  const file = State.files.find(f => f.stream_url === src || f.filename === filename);
  if (file) {
    openMediaLightbox(file.id);
  } else {
    State.lightboxList = [{ filename, stream_url: src, mime_type: 'video/mp4' }];
    showLightboxItem(0);
  }
}

function showLightboxItem(index) {
  const list = State.lightboxList;
  if (!list || list.length === 0) return;

  if (index < 0) index = list.length - 1;
  if (index >= list.length) index = 0;

  State.lightboxIndex = index;
  const file = list[index];

  const lb = document.getElementById('lightbox');
  const img = document.getElementById('lightbox-img');
  const vid = document.getElementById('lightbox-video');
  const dl  = document.getElementById('lightbox-dl');
  const cap = document.getElementById('lightbox-caption');
  const counter = document.getElementById('lightbox-counter');
  const prevBtn = document.getElementById('lightbox-prev-btn');
  const nextBtn = document.getElementById('lightbox-next-btn');

  if (!lb) return;

  const isVideo = file.mime_type && file.mime_type.startsWith('video/');
  if (isVideo) {
    if (img) { img.src = ''; img.style.display = 'none'; }
    if (vid) {
      vid.src = file.stream_url;
      vid.style.display = 'block';
      vid.play().catch(() => {});
    }
  } else {
    if (vid) { vid.pause(); vid.src = ''; vid.style.display = 'none'; }
    if (img) {
      img.src = file.stream_url;
      img.style.display = 'block';
    }
  }

  if (cap) cap.textContent = file.filename;
  if (dl)  { dl.href = file.stream_url; dl.download = file.filename; }
  
  if (counter) {
    counter.textContent = list.length > 1 ? `${index + 1} / ${list.length}` : '';
    counter.style.display = list.length > 1 ? 'inline-block' : 'none';
  }

  if (prevBtn) prevBtn.style.display = list.length > 1 ? 'flex' : 'none';
  if (nextBtn) nextBtn.style.display = list.length > 1 ? 'flex' : 'none';

  lb.classList.add('active');
}

function lightboxPrev() {
  if (State.lightboxList && State.lightboxList.length > 1) {
    showLightboxItem(State.lightboxIndex - 1);
  }
}

function lightboxNext() {
  if (State.lightboxList && State.lightboxList.length > 1) {
    showLightboxItem(State.lightboxIndex + 1);
  }
}

function closeLightbox() {
  const lb  = document.getElementById('lightbox');
  const img = document.getElementById('lightbox-img');
  const vid = document.getElementById('lightbox-video');
  if (lb)  lb.classList.remove('active');
  if (img) { img.src = ''; img.style.display = 'none'; }
  if (vid) { vid.pause(); vid.src = ''; vid.style.display = 'none'; }
  State.lightboxIndex = -1;
  State.lightboxList = [];
}

// Touch swipe gestures for mobile
let _lbTouchStartX = 0;
let _lbTouchStartY = 0;
let _lbTouchDeltaX = 0;
let _lbTouchDeltaY = 0;
let _lbIsSwiping = false;

function initLightboxSwipeGestures() {
  const lb = document.getElementById('lightbox');
  if (!lb) return;

  lb.addEventListener('touchstart', e => {
    if (!lb.classList.contains('active')) return;
    if (e.touches.length === 1) {
      _lbTouchStartX = e.touches[0].clientX;
      _lbTouchStartY = e.touches[0].clientY;
      _lbTouchDeltaX = 0;
      _lbTouchDeltaY = 0;
      _lbIsSwiping = true;
    }
  }, { passive: true });

  lb.addEventListener('touchmove', e => {
    if (!_lbIsSwiping || e.touches.length !== 1) return;
    _lbTouchDeltaX = e.touches[0].clientX - _lbTouchStartX;
    _lbTouchDeltaY = e.touches[0].clientY - _lbTouchStartY;
  }, { passive: true });

  lb.addEventListener('touchend', () => {
    if (!_lbIsSwiping) return;
    _lbIsSwiping = false;

    // Trigger if horizontal movement exceeds 40px and is primarily horizontal
    if (Math.abs(_lbTouchDeltaX) > 40 && Math.abs(_lbTouchDeltaX) > Math.abs(_lbTouchDeltaY) * 1.1) {
      if (_lbTouchDeltaX < 0) {
        // Drag left -> Next image
        lightboxNext();
      } else {
        // Drag right -> Previous image
        lightboxPrev();
      }
    }
  }, { passive: true });
}

// ─── SHARE MODAL & GRANULAR ACCESS CONTROL ──────────────────────────────────
let _shareCtx = { type: null, id: null, name: '', mode: 'private', url: '', users: [] };
let _userSearchTimer = null;

async function openShareModal(type, id, name) {
  _shareCtx = { type, id, name, mode: 'private', url: '', users: [] };
  const titleEl = document.getElementById('share-modal-title');
  const descEl  = document.getElementById('share-modal-desc');
  if (titleEl) titleEl.textContent = `Share "${name}"`;
  if (descEl)  descEl.textContent  = `Manage access settings for ${type === 'folder' ? 'folder' : 'file'}.`;

  const searchInp = document.getElementById('share-user-search');
  if (searchInp) searchInp.value = '';
  hideUserAutocomplete();

  showModal('share-modal');

  // Fetch current status from backend
  const data = await apiGet(`/api/shares/status/?type=${type}&id=${id}`);
  if (data.success) {
    _shareCtx.mode  = data.share_mode || (data.is_shared ? 'link' : 'private');
    _shareCtx.url   = data.share_url;
    _shareCtx.users = data.shared_users || [];
    renderShareModalUI();
  } else {
    toast(data.error || 'Failed to fetch share status', 'error');
  }
}

function selectShareMode(mode) {
  _shareCtx.mode = mode;
  renderShareModalUI();
}

function renderShareModalUI() {
  const mode = _shareCtx.mode;
  ['private', 'restricted', 'link'].forEach(m => {
    const card  = document.getElementById(`card-mode-${m}`);
    const radio = document.getElementById(`radio-mode-${m}`);
    if (card)  card.classList.toggle('selected', mode === m);
    if (radio) radio.checked = (mode === m);
  });

  const restrictedSec = document.getElementById('share-restricted-section');
  if (restrictedSec) restrictedSec.style.display = (mode === 'restricted') ? 'block' : 'none';

  const urlBox = document.getElementById('share-url-container');
  const urlInp = document.getElementById('share-url-input');
  if (mode === 'private') {
    if (urlBox) urlBox.style.display = 'none';
    if (urlInp) urlInp.value = '';
  } else {
    if (urlBox) urlBox.style.display = 'flex';
    if (urlInp) urlInp.value = _shareCtx.url;
  }

  renderUserChips();
}

function renderUserChips() {
  const container = document.getElementById('share-user-chips');
  if (!container) return;

  if (_shareCtx.users.length === 0) {
    container.innerHTML = `<div style="font-size:0.75rem; color:var(--text-muted);" id="no-users-label">No users added yet. Search and select accounts below.</div>`;
    return;
  }

  container.innerHTML = _shareCtx.users.map(u => `
    <div class="user-chip-badge">
      <span>${esc(u.username)}</span>
      <span class="chip-remove" onclick="removeUserFromShareList(${u.id})">&times;</span>
    </div>
  `).join('');
}

function onUserSearchInput(q) {
  clearTimeout(_userSearchTimer);
  q = q.trim();
  if (!q) {
    hideUserAutocomplete();
    return;
  }

  _userSearchTimer = setTimeout(async () => {
    const data = await apiGet(`/api/users/search/?q=${encodeURIComponent(q)}`);
    if (data.users && data.users.length > 0) {
      renderUserAutocomplete(data.users);
    } else {
      renderUserAutocomplete([]);
    }
  }, 250);
}

function renderUserAutocomplete(users) {
  const box = document.getElementById('share-user-results');
  if (!box) return;

  // Exclude users already added
  const existingIds = new Set(_shareCtx.users.map(u => u.id));
  const availableUsers = users.filter(u => !existingIds.has(u.id));

  if (availableUsers.length === 0) {
    box.innerHTML = `<div style="padding:8px 12px; font-size:0.8rem; color:var(--text-muted);">No matching accounts found.</div>`;
    box.style.display = 'block';
    return;
  }

  box.innerHTML = availableUsers.map(u => `
    <div class="user-autocomplete-item" onclick="addUserToShareList(${u.id}, '${escAttr(u.username)}')">
      <svg style="width:14px; height:14px; fill:currentColor;" viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
      <span>${esc(u.username)}</span>
    </div>
  `).join('');
  box.style.display = 'block';
}

function hideUserAutocomplete() {
  const box = document.getElementById('share-user-results');
  if (box) {
    box.style.display = 'none';
    box.innerHTML = '';
  }
}

function addUserToShareList(id, username) {
  if (!_shareCtx.users.some(u => u.id === id)) {
    _shareCtx.users.push({ id, username });
    renderUserChips();
  }
  const searchInp = document.getElementById('share-user-search');
  if (searchInp) searchInp.value = '';
  hideUserAutocomplete();
}

function removeUserFromShareList(userId) {
  _shareCtx.users = _shareCtx.users.filter(u => u.id !== userId);
  renderUserChips();
}

async function saveShareSettings() {
  const userIds = _shareCtx.users.map(u => u.id);
  const data = await apiPost('/api/shares/update/', {
    type: _shareCtx.type,
    id: _shareCtx.id,
    share_mode: _shareCtx.mode,
    user_ids: userIds
  });

  if (data.success) {
    _shareCtx.mode  = data.share_mode;
    _shareCtx.url   = data.share_url;
    _shareCtx.users = data.shared_users || [];
    hideModal('share-modal');
    if (_shareCtx.mode === 'private') {
      toast('Sharing disabled.');
    } else if (_shareCtx.mode === 'restricted') {
      toast(`Shared with ${data.shared_users.length} account(s)!`);
    } else {
      toast('Share link activated for all users!');
    }
  } else {
    toast(data.error || 'Failed to save share settings', 'error');
  }
}

// ─── VIEW TOGGLE ─────────────────────────────────────────────────────────────
function setView(mode) {
  State.viewMode = mode;
  localStorage.setItem('ns_view', mode);
  document.getElementById('btn-grid')?.classList.toggle('active', mode === 'grid');
  document.getElementById('btn-list')?.classList.toggle('active', mode === 'list');
  renderContents();
}

// ─── SEARCH (DEBOUNCED SERVER-SIDE) ─────────────────────────────────────────
const _debouncedSearch = debounce(async () => {
  if (State.currentSection === 'shared_users') {
    renderSharedUsers();
    return;
  }
  if (State.currentSection === 'shared_user_contents') {
    await loadSharedUserContents(State.sharedUserId, State.sharedUserName, { preserveSearch: true });
    return;
  }
  if (State.currentSection === 'shared_folder_contents') {
    await loadSharedFolderContents(State.currentFolderId, { preserveSearch: true });
    return;
  }
  await loadFolder(State.currentFolderId, { preserveSearch: true });
}, 300);

function onSearch(val) {
  State.searchQuery = val;
  if (State.currentSection === 'shared_users') {
    renderSharedUsers();
    return;
  }
  _debouncedSearch();
}

// ─── DRAG AND DROP (whole window) ────────────────────────────────────────────
let _dragCounter = 0;
document.addEventListener('dragenter', e => {
  if (e.dataTransfer.types.includes('Files')) {
    _dragCounter++;
    document.getElementById('drop-overlay')?.classList.add('active');
  }
});
document.addEventListener('dragleave', () => {
  _dragCounter--;
  if (_dragCounter <= 0) { _dragCounter = 0; document.getElementById('drop-overlay')?.classList.remove('active'); }
});
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => {
  e.preventDefault();
  _dragCounter = 0;
  document.getElementById('drop-overlay')?.classList.remove('active');
  if (e.dataTransfer.files.length) onFilesSelected(e.dataTransfer.files);
});

// ─── KEYBOARD SHORTCUTS & ESCAPE TO CLOSE ──────────────────────────────────
document.addEventListener('keydown', e => {
  const lb = document.getElementById('lightbox');
  if (lb && lb.classList.contains('active')) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      lightboxPrev();
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      lightboxNext();
      return;
    }
  }

  if (e.key === 'Escape') {
    closeLightbox();
    hideModal('rename-modal');
    hideModal('move-modal');
    hideModal('share-modal');
    hideContextMenu();
  }
});

document.addEventListener('click', e => {
  if (!e.target.closest('.context-menu') && !e.target.closest('.card-menu-btn') && !e.target.closest('.list-menu-btn')) {
    hideContextMenu();
  }
});

// ─── HTML ESCAPE ─────────────────────────────────────────────────────────────
function esc(s)     { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function escAttr(s) { return String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

// ─── VIDEO HOVER PREVIEW (SCRUBBING STRIP) ─────────────────────────────────
function initVideoPreviewListeners() {
  const area = document.getElementById('files-area');
  if (!area) return;

  area.addEventListener('mouseenter', e => {
    const card = e.target.closest('.file-card[data-is-video="true"]');
    if (card) startVideoHoverPreview(card);
  }, true);

  area.addEventListener('mouseleave', e => {
    const card = e.target.closest('.file-card[data-is-video="true"]');
    if (card) stopVideoHoverPreview(card);
  }, true);
}

function startVideoHoverPreview(card) {
  const previewUrl = card.dataset.previewUrl;
  if (!previewUrl) return;

  const previewImg = card.querySelector('.preview-img');
  const thumbImg = card.querySelector('.thumb-img');
  const iconWrap = card.querySelector('.file-icon-wrap');
  if (!previewImg) return;

  // Short debounce (100ms) to ensure smooth browsing without unnecessary resource usage
  clearTimeout(card._hoverTimer);
  card._hoverTimer = setTimeout(() => {
    card.classList.add('preview-loading');

    const fullUrl = previewUrl.startsWith('http') ? previewUrl : (location.origin + previewUrl);
    if (!previewImg.src || previewImg.src !== fullUrl) {
      previewImg.src = previewUrl;
    }

    const showPreview = () => {
      card.classList.remove('preview-loading');
      card.classList.add('preview-active');
      previewImg.style.display = 'block';
      if (thumbImg) thumbImg.style.opacity = '0';
      if (iconWrap) iconWrap.style.display = 'none';
    };

    if (previewImg.complete && previewImg.naturalWidth > 0) {
      showPreview();
    } else {
      previewImg.onload = showPreview;
      previewImg.onerror = () => {
        card.classList.remove('preview-loading', 'preview-active');
        previewImg.style.display = 'none';
      };
    }
  }, 100);
}

function stopVideoHoverPreview(card) {
  clearTimeout(card._hoverTimer);
  card.classList.remove('preview-loading', 'preview-active');

  const previewImg = card.querySelector('.preview-img');
  const thumbImg = card.querySelector('.thumb-img');
  const iconWrap = card.querySelector('.file-icon-wrap');

  if (previewImg) {
    previewImg.style.display = 'none';
  }
  if (thumbImg) {
    thumbImg.style.opacity = '1';
  }
  if (iconWrap) {
    iconWrap.style.display = 'flex';
  }
}

// ─── INIT ────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  // Set initial view mode buttons
  document.getElementById('btn-grid')?.classList.toggle('active', State.viewMode === 'grid');
  document.getElementById('btn-list')?.classList.toggle('active', State.viewMode === 'list');

  // Initialize Video Hover Previews & Lightbox Swipe Gestures
  initVideoPreviewListeners();
  initLightboxSwipeGestures();

  // Load root folder and sidebar tree
  await Promise.all([loadFolder(null), loadSidebarTree()]);
  updateQuota();

  // File input handler
  const fileInput = document.getElementById('file-input');
  if (fileInput) fileInput.addEventListener('change', () => onFilesSelected(fileInput.files));

  // Drop zone inside upload panel
  const dropZone = document.getElementById('panel-drop-zone');
  if (dropZone) {
    dropZone.addEventListener('click', triggerFileInput);
    ['dragenter','dragover'].forEach(ev => dropZone.addEventListener(ev, e => { e.preventDefault(); dropZone.classList.add('dragover'); }));
    ['dragleave','drop'].forEach(ev => dropZone.addEventListener(ev, e => { e.preventDefault(); dropZone.classList.remove('dragover'); }));
    dropZone.addEventListener('drop', e => { e.stopPropagation(); onFilesSelected(e.dataTransfer.files); });
  }

  // Modal cancel buttons
  document.querySelectorAll('[data-modal-close]').forEach(btn => {
    btn.addEventListener('click', () => hideModal(btn.dataset.modalClose));
  });

  // Lightbox click-outside to close
  document.getElementById('lightbox')?.addEventListener('click', e => {
    if (e.target.id === 'lightbox') closeLightbox();
  });
});
