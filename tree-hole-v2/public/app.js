const state = {
  posts: [],
  stats: { total: 0, likes: 0, provinces: 0 },
  filter: '',
  loading: true,
  highlightedPostId: null,
};

const elements = {
  form: document.querySelector('#message-form'),
  nickname: document.querySelector('#nickname'),
  content: document.querySelector('#content'),
  formError: document.querySelector('#form-error'),
  characterCount: document.querySelector('#character-count'),
  submitButton: document.querySelector('#submit-button'),
  submitText: document.querySelector('#submit-button .button-text'),
  rerollButton: document.querySelector('#reroll-button'),
  refreshButton: document.querySelector('#refresh-button'),
  themeButton: document.querySelector('#theme-button'),
  aboutButton: document.querySelector('#about-button'),
  aboutDialog: document.querySelector('#about-dialog'),
  closeAboutButton: document.querySelector('#close-about-button'),
  dialogConfirmButton: document.querySelector('#dialog-confirm-button'),
  filters: document.querySelector('#emotion-filters'),
  messageList: document.querySelector('#message-list'),
  emptyState: document.querySelector('#empty-state'),
  resultSummary: document.querySelector('#result-summary'),
  statTotal: document.querySelector('#stat-total'),
  statLikes: document.querySelector('#stat-likes'),
  statProvinces: document.querySelector('#stat-provinces'),
  toast: document.querySelector('#toast'),
};

const prefixes = ['晚风', '云边', '山茶', '微光', '远树', '拾光', '夜航', '青苔', '白露', '南星', '松间', '归鸟'];
let toastTimer;

applySavedTheme();
elements.nickname.value = createAnonymousName();
updateCharacterCount();
loadPosts();

elements.content.addEventListener('input', () => {
  updateCharacterCount();
  clearFormError();
});

elements.nickname.addEventListener('input', clearFormError);

elements.rerollButton.addEventListener('click', () => {
  elements.nickname.value = createAnonymousName();
  elements.nickname.focus();
  clearFormError();
});

elements.form.addEventListener('submit', handleSubmit);
elements.refreshButton.addEventListener('click', () => loadPosts({ announce: true }));
elements.themeButton.addEventListener('click', toggleTheme);
elements.aboutButton.addEventListener('click', openAboutDialog);
elements.closeAboutButton.addEventListener('click', closeAboutDialog);
elements.dialogConfirmButton.addEventListener('click', closeAboutDialog);

elements.aboutDialog.addEventListener('click', (event) => {
  if (event.target === elements.aboutDialog) {
    closeAboutDialog();
  }
});

elements.filters.addEventListener('click', (event) => {
  const button = event.target.closest('[data-filter]');
  if (!button) {
    return;
  }
  state.filter = button.dataset.filter || '';
  for (const filterButton of elements.filters.querySelectorAll('[data-filter]')) {
    filterButton.classList.toggle('is-active', filterButton === button);
  }
  renderMessages();
});

elements.messageList.addEventListener('click', (event) => {
  const button = event.target.closest('.like-button');
  if (button) {
    handleLike(button);
  }
});

async function handleSubmit(event) {
  event.preventDefault();
  if (elements.submitButton.disabled) {
    return;
  }

  const content = elements.content.value.trim();
  const nickname = elements.nickname.value.trim();
  const emotion = new FormData(elements.form).get('emotion') || '';
  clearFormError();

  if (!nickname) {
    showFieldError('请填写或恢复一个匿名代号。', elements.nickname);
    return;
  }

  if (!content) {
    showFieldError('请先写下想说的话，再发布留言。', elements.content);
    return;
  }

  setSubmitting(true);
  try {
    const response = await apiRequest('api/posts', {
      method: 'POST',
      body: JSON.stringify({ content, nickname, emotion }),
    });

    state.posts = [response.post, ...state.posts];
    state.stats = response.stats;
    state.highlightedPostId = response.post.id;
    state.filter = '';
    setActiveFilter('');
    updateStats();
    renderMessages();

    elements.form.reset();
    elements.nickname.value = createAnonymousName();
    updateCharacterCount();
    showToast('心事已经放进树洞。');
    document.querySelector('#board').scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => {
      state.highlightedPostId = null;
    }, 2200);
  } catch (error) {
    const firstFieldError = error.payload?.fields
      ? Object.values(error.payload.fields)[0]
      : '';
    showFieldError(firstFieldError || error.message || '发布失败，请稍后再试。', elements.content);
  } finally {
    setSubmitting(false);
  }
}

async function handleLike(button) {
  if (button.disabled) {
    return;
  }

  const postId = Number(button.dataset.postId);
  button.disabled = true;

  try {
    const response = await apiRequest(`api/posts/${postId}/like`, { method: 'POST' });
    const post = state.posts.find((item) => item.id === postId);
    if (post) {
      post.likes = response.post.likes;
    }
    state.stats = response.stats;
    button.querySelector('.like-count').textContent = String(response.post.likes);
    button.setAttribute(
      'aria-label',
      `为${response.post.nickname}的留言点赞，当前 ${response.post.likes} 个赞`,
    );
    button.classList.remove('is-popping');
    void button.offsetWidth;
    button.classList.add('is-popping');
    updateStats();
  } catch (error) {
    showToast(error.message || '点赞失败，请稍后再试。', true);
  } finally {
    button.disabled = false;
  }
}

async function loadPosts({ announce = false } = {}) {
  if (state.loading && elements.messageList.getAttribute('aria-busy') === 'true') {
    elements.messageList.setAttribute('aria-busy', 'true');
  }
  elements.refreshButton.classList.add('is-loading');
  elements.refreshButton.disabled = true;

  try {
    const response = await apiRequest('api/posts');
    state.posts = response.posts;
    state.stats = response.stats;
    state.loading = false;
    updateStats();
    renderMessages();
    if (announce) {
      showToast('留言已刷新。');
    }
  } catch (error) {
    state.loading = false;
    renderLoadError(error.message || '暂时无法读取留言。');
    showToast(error.message || '读取留言失败，请稍后再试。', true);
  } finally {
    elements.messageList.setAttribute('aria-busy', 'false');
    elements.refreshButton.classList.remove('is-loading');
    elements.refreshButton.disabled = false;
  }
}

function renderMessages() {
  const visiblePosts = state.filter
    ? state.posts.filter((post) => post.emotion === state.filter)
    : state.posts;

  const fragment = document.createDocumentFragment();
  for (const post of visiblePosts) {
    fragment.append(createMessageCard(post));
  }
  elements.messageList.replaceChildren(fragment);
  elements.messageList.setAttribute('aria-busy', 'false');
  elements.emptyState.hidden = visiblePosts.length > 0;
  elements.resultSummary.textContent = state.filter
    ? `“${state.filter}”心事 ${visiblePosts.length} 条`
    : `共 ${visiblePosts.length} 条留言`;
}

function createMessageCard(post) {
  const card = document.createElement('article');
  card.className = 'message-card';
  card.dataset.postId = String(post.id);
  card.dataset.emotion = post.emotion || '';
  if (state.highlightedPostId === post.id) {
    card.classList.add('is-new');
  }

  const head = document.createElement('div');
  head.className = 'message-head';

  const author = document.createElement('div');
  author.className = 'message-author';

  const avatar = document.createElement('span');
  avatar.className = 'avatar';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = getAvatarLetter(post.nickname);

  const authorCopy = document.createElement('div');
  authorCopy.className = 'author-copy';

  const nickname = document.createElement('strong');
  nickname.textContent = post.nickname;

  const time = document.createElement('time');
  time.className = 'message-time';
  time.dateTime = post.createdAt;
  time.title = formatExactDate(post.createdAt);
  time.textContent = formatRelativeTime(post.createdAt);

  authorCopy.append(nickname, time);
  author.append(avatar, authorCopy);

  const meta = document.createElement('div');
  meta.className = 'message-meta';

  if (post.emotion) {
    const emotionBadge = document.createElement('span');
    emotionBadge.className = 'emotion-badge';
    emotionBadge.textContent = post.emotion;
    meta.append(emotionBadge);
  }

  const locationBadge = document.createElement('span');
  locationBadge.className = 'location-badge';
  locationBadge.innerHTML = locationIcon();
  const locationText = document.createElement('span');
  locationText.textContent = `IP 属地：${post.ipProvince}`;
  locationBadge.append(locationText);
  meta.append(locationBadge);

  head.append(author, meta);

  const content = document.createElement('p');
  content.className = 'message-content';
  content.textContent = post.content;

  const footer = document.createElement('div');
  footer.className = 'message-footer';

  const ipNote = document.createElement('span');
  ipNote.className = 'ip-note';
  ipNote.textContent = post.ipMasked;

  const likeButton = document.createElement('button');
  likeButton.className = 'like-button';
  likeButton.type = 'button';
  likeButton.dataset.postId = String(post.id);
  likeButton.setAttribute(
    'aria-label',
    `为${post.nickname}的留言点赞，当前 ${post.likes} 个赞`,
  );

  const likeIcon = document.createElement('span');
  likeIcon.className = 'like-icon';
  likeIcon.setAttribute('aria-hidden', 'true');
  likeIcon.textContent = '👍';

  const likeCount = document.createElement('span');
  likeCount.className = 'like-count';
  likeCount.textContent = String(post.likes);

  likeButton.append(likeIcon, likeCount);
  footer.append(ipNote, likeButton);
  card.append(head, content, footer);
  return card;
}

function renderLoadError(message) {
  const card = document.createElement('div');
  card.className = 'empty-state';
  card.innerHTML = `
    <span class="empty-mark" aria-hidden="true">${leafIcon()}</span>
    <h3>暂时没有读到留言</h3>
    <p></p>
  `;
  card.querySelector('p').textContent = message;
  elements.messageList.replaceChildren(card);
  elements.emptyState.hidden = true;
  elements.resultSummary.textContent = '读取失败';
}

function updateStats() {
  elements.statTotal.textContent = String(state.stats.total);
  elements.statLikes.textContent = String(state.stats.likes);
  elements.statProvinces.textContent = String(state.stats.provinces);
}

function setActiveFilter(filter) {
  for (const button of elements.filters.querySelectorAll('[data-filter]')) {
    button.classList.toggle('is-active', (button.dataset.filter || '') === filter);
  }
}

function setSubmitting(isSubmitting) {
  elements.submitButton.disabled = isSubmitting;
  elements.submitButton.classList.toggle('is-loading', isSubmitting);
  elements.submitButton.setAttribute('aria-busy', String(isSubmitting));
  elements.submitText.textContent = isSubmitting ? '正在放入树洞' : '发布留言';
}

function showFieldError(message, field) {
  elements.formError.textContent = message;
  elements.form.querySelectorAll('.is-invalid').forEach((node) => node.classList.remove('is-invalid'));
  const invalidTarget = field?.closest('.message-field, .nickname-field') || field;
  if (invalidTarget) {
    invalidTarget.classList.add('is-invalid');
    field?.focus();
  }
}

function clearFormError() {
  elements.formError.textContent = '';
  elements.form.querySelectorAll('.is-invalid').forEach((node) => node.classList.remove('is-invalid'));
}

function updateCharacterCount() {
  elements.characterCount.textContent = `${elements.content.value.length} / 500`;
}

function createAnonymousName() {
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
  const suffix = String(Math.floor(Math.random() * 90) + 10);
  return `${prefix}${suffix}`;
}

function getAvatarLetter(nickname) {
  return Array.from(String(nickname || '匿').trim())[0] || '匿';
}

function formatRelativeTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '刚刚';
  }
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) {
    return '刚刚';
  }
  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)} 分钟前`;
  }
  if (seconds < 86_400) {
    return `${Math.floor(seconds / 3600)} 小时前`;
  }
  if (seconds < 604_800) {
    return `${Math.floor(seconds / 86_400)} 天前`;
  }
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' }).format(date);
}

function formatExactDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function applySavedTheme() {
  const saved = localStorage.getItem('tree-hole-theme');
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(saved || (prefersDark ? 'dark' : 'light'));
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  localStorage.setItem('tree-hole-theme', next);
}

function applyTheme(theme) {
  const safeTheme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = safeTheme;
  elements.themeButton.setAttribute(
    'aria-label',
    safeTheme === 'dark' ? '切换浅色模式' : '切换深色模式',
  );
  elements.themeButton.title = safeTheme === 'dark' ? '切换浅色模式' : '切换深色模式';
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) {
    themeColor.content = safeTheme === 'dark' ? '#121816' : '#23342c';
  }
}

function openAboutDialog() {
  if (typeof elements.aboutDialog.showModal === 'function') {
    elements.aboutDialog.showModal();
  } else {
    elements.aboutDialog.setAttribute('open', '');
  }
}

function closeAboutDialog() {
  if (typeof elements.aboutDialog.close === 'function') {
    elements.aboutDialog.close();
  } else {
    elements.aboutDialog.removeAttribute('open');
  }
}

function showToast(message, isError = false) {
  window.clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.toggle('is-error', isError);
  elements.toast.classList.add('is-visible');
  toastTimer = window.setTimeout(() => {
    elements.toast.classList.remove('is-visible');
  }, 2800);
}

async function apiRequest(path, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };
  const response = await fetch(new URL(path, document.baseURI), {
    ...options,
    headers,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || `请求失败（${response.status}）`);
    error.payload = payload;
    throw error;
  }
  return payload;
}

function locationIcon() {
  return `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"></path>
      <circle cx="12" cy="10" r="2.5"></circle>
    </svg>
  `;
}

function leafIcon() {
  return `
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <path d="M24 42V23"></path>
      <path d="M24 30c-4-7-11-8-17-6 1 7 6 12 13 12"></path>
      <path d="M24 25c3-8 10-10 16-9-1 8-6 13-12 13"></path>
    </svg>
  `;
}
