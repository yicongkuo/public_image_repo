(() => {
  'use strict';

  const CONFIG_KEY = 'gh_img_cdn_config_v2';
  const HISTORY_KEY = 'gh_img_cdn_history_v1';
  const OAUTH_STATE_KEY = 'gh_img_cdn_oauth_state';

  const $ = (id) => document.getElementById(id);

  const els = {
    token: $('ghToken'),
    quickTokenInput: $('quickTokenInput'),
    oauthClientId: $('oauthClientId'),
    oauthProxyUrl: $('oauthProxyUrl'),
    owner: $('ghOwner'),
    repo: $('ghRepo'),
    branch: $('ghBranch'),
    branchDatalist: $('branchDatalist'),
    path: $('ghPath'),
    enableIssue: $('enableIssue'),
    issueNumber: $('ghIssueNumber'),
    issueDatalist: $('issueDatalist'),
    compressMode: $('compressMode'),
    autoUpload: $('autoUpload'),
    connStatus: $('connStatus'),
    userBar: $('userBar'),
    userAvatar: $('userAvatar'),
    userName: $('userName'),
    userHandle: $('userHandle'),
    authSection: $('authSection'),
    repoDropdownWrap: $('repoDropdownWrap'),
    repoSelect: $('repoSelect'),
    repoCountLabel: $('repoCountLabel'),
    dropzone: $('dropzone'),
    fileInput: $('fileInput'),
    queueList: $('queueList'),
    btnUploadAll: $('btnUploadAll'),
    historyList: $('historyList'),
    historyCount: $('historyCount'),
    convInput: $('convInput'),
    convResult: $('convResult'),
    convCdnLink: $('convCdnLink'),
    convMdText: $('convMdText'),
    convHtmlText: $('convHtmlText'),
    convPreview: $('convPreview'),
    convError: $('convError'),
    toast: $('toast'),
  };

  const queue = [];
  let history = [];
  let userRepos = [];
  let toastTimer = null;

  // ---------- Utilities ----------
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2500);
  }

  async function copyText(text, label = '已複製到剪貼簿') {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast(label);
    }
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function randomHex(len = 6) {
    const bytes = new Uint8Array(Math.ceil(len / 2));
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, len);
  }

  function extFromMime(mime) {
    const map = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/gif': 'gif',
      'image/webp': 'webp',
      'image/svg+xml': 'svg',
      'image/avif': 'avif',
      'image/bmp': 'bmp',
    };
    return map[mime] || 'png';
  }

  function sanitizeFilename(name, mime) {
    const now = new Date();
    const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
    if (!name || /^image\.(png|jpe?g|webp|gif)$/i.test(name)) {
      return `img-${stamp}-${randomHex(4)}.${extFromMime(mime)}`;
    }
    const dotIdx = name.lastIndexOf('.');
    const base = (dotIdx > 0 ? name.slice(0, dotIdx) : name)
      .trim()
      .replace(/[^\w\u4e00-\u9fff-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'image';
    const ext = dotIdx > 0 ? name.slice(dotIdx + 1).toLowerCase() : extFromMime(mime);
    return `${base}-${randomHex(4)}.${ext}`;
  }

  function resolvePathPrefix(template) {
    const now = new Date();
    return (template || '')
      .trim()
      .replace(/\{YYYY\}/g, String(now.getFullYear()))
      .replace(/\{MM\}/g, pad2(now.getMonth() + 1))
      .replace(/\{DD\}/g, pad2(now.getDate()))
      .replace(/^\/+|\/+$/g, '');
  }

  function encodeRepoPath(repoPath) {
    return repoPath.split('/').filter(Boolean).map(encodeURIComponent).join('/');
  }

  function buildUrls(owner, repo, branch, repoPath) {
    const encodedPath = encodeRepoPath(repoPath);
    const encBranch = encodeURIComponent(branch);
    return {
      cdn: `https://cdn.jsdelivr.net/gh/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}@${encBranch}/${encodedPath}`,
      raw: `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encBranch}/${encodedPath}`,
    };
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const idx = dataUrl.indexOf(',');
        resolve(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl);
      };
      reader.onerror = () => reject(new Error('讀取圖片檔案失敗'));
      reader.readAsDataURL(blob);
    });
  }

  async function maybeConvertImage(file, mode) {
    if (mode === 'original' || file.type === 'image/gif' || file.type === 'image/svg+xml') {
      return { blob: file, extOverride: null };
    }
    const [format, qualityStr] = mode.split('-');
    const mime = format === 'webp' ? 'image/webp' : 'image/jpeg';
    const quality = Number(qualityStr) / 100;

    const imgUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('圖片解碼失敗'));
        el.src = imgUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0);
      const converted = await new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
      if (!converted) return { blob: file, extOverride: null };
      return { blob: converted, extOverride: format === 'webp' ? 'webp' : 'jpg' };
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  }

  // ---------- Config Persistence ----------
  function getConfig() {
    return {
      token: els.token.value.trim(),
      oauthClientId: els.oauthClientId.value.trim(),
      oauthProxyUrl: els.oauthProxyUrl.value.trim(),
      owner: els.owner.value.trim(),
      repo: els.repo.value.trim(),
      branch: els.branch.value.trim() || 'main',
      path: els.path.value.trim(),
      enableIssue: els.enableIssue.checked,
      issueNumber: els.issueNumber.value.trim(),
      compressMode: els.compressMode.value,
      autoUpload: els.autoUpload.checked,
    };
  }

  function saveConfig(extra = {}) {
    const prev = loadRawConfig();
    const next = { ...prev, ...getConfig(), ...extra };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
  }

  function loadRawConfig() {
    try {
      return JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  function loadConfig() {
    const cfg = loadRawConfig();
    if (cfg.token) els.token.value = cfg.token;
    if (cfg.oauthClientId) els.oauthClientId.value = cfg.oauthClientId;
    if (cfg.oauthProxyUrl) els.oauthProxyUrl.value = cfg.oauthProxyUrl;
    if (cfg.owner) els.owner.value = cfg.owner;
    if (cfg.repo) els.repo.value = cfg.repo;
    if (cfg.branch) els.branch.value = cfg.branch;
    if (typeof cfg.path === 'string') els.path.value = cfg.path;
    els.enableIssue.checked = Boolean(cfg.enableIssue);
    els.issueNumber.disabled = !els.enableIssue.checked;
    if (cfg.issueNumber) els.issueNumber.value = cfg.issueNumber;
    if (cfg.compressMode) els.compressMode.value = cfg.compressMode;
    if (typeof cfg.autoUpload === 'boolean') els.autoUpload.checked = cfg.autoUpload;

    if (cfg.token && cfg.user) {
      renderUserBar(cfg.user);
    }
  }

  function setConnStatus(type, text) {
    els.connStatus.className = `status-msg show ${type}`;
    els.connStatus.textContent = text;
  }

  // ---------- GitHub API ----------
  async function githubFetch(url, token, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        'Accept': 'application/vnd.github+json',
        'Authorization': `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.message || `HTTP ${res.status}`;
      throw new Error(`GitHub API 錯誤 (${res.status}): ${msg}`);
    }
    return data;
  }

  // ---------- GitHub Login & Account Sync ----------
  function renderUserBar(user) {
    if (!user) {
      els.userBar.style.display = 'none';
      els.authSection.style.display = 'block';
      els.repoDropdownWrap.style.display = 'none';
      return;
    }

    els.userBar.style.display = 'flex';
    els.authSection.style.display = 'none';
    els.userName.textContent = user.name || user.login;
    els.userHandle.textContent = `@${user.login}`;

    els.userAvatar.innerHTML = '';
    const initials = (user.login || 'GH').slice(0, 2).toUpperCase();
    if (user.avatar_url) {
      const img = document.createElement('img');
      img.src = user.avatar_url;
      img.alt = user.login;
      img.onerror = () => {
        els.userAvatar.textContent = initials;
      };
      els.userAvatar.appendChild(img);
    } else {
      els.userAvatar.textContent = initials;
    }
  }

  async function signInWithToken(token) {
    const cleanToken = (token || '').trim();
    if (!cleanToken) {
      setConnStatus('err', '請先貼上 GitHub Token。');
      return;
    }
    setConnStatus('warn', '正在登入 GitHub 並載入帳號與 Public Repo 清單...');
    try {
      const user = await githubFetch('https://api.github.com/user', cleanToken);
      els.token.value = cleanToken;
      if (!els.owner.value.trim()) {
        els.owner.value = user.login;
      }
      const userSummary = {
        login: user.login,
        name: user.name || user.login,
        avatar_url: user.avatar_url || '',
      };
      saveConfig({ token: cleanToken, user: userSummary });
      renderUserBar(userSummary);
      await loadUserPublicRepos(cleanToken);
      setConnStatus('ok', `✅ 已登入 GitHub 帳號 @${user.login}！可直接從上方選單挑選 Public Repo。`);
      showToast(`歡迎，@${user.login}`);
    } catch (err) {
      setConnStatus('err', `❌ 登入失敗：${err.message}`);
    }
  }

  async function loadUserPublicRepos(token) {
    if (!token) return;
    try {
      const repos = await githubFetch(
        'https://api.github.com/user/repos?visibility=public&sort=updated&per_page=100',
        token
      );
      userRepos = Array.isArray(repos) ? repos.filter((r) => !r.private) : [];
      els.repoSelect.innerHTML = '<option value="">-- 請選擇一個 Public Repo --</option>';

      const currentFull = `${els.owner.value.trim()}/${els.repo.value.trim()}`.toLowerCase();
      for (const r of userRepos) {
        const opt = document.createElement('option');
        opt.value = `${r.owner.login}/${r.name}`;
        opt.textContent = `${r.full_name}（預設分支：${r.default_branch}）`;
        opt.dataset.branch = r.default_branch || 'main';
        if (r.full_name.toLowerCase() === currentFull) {
          opt.selected = true;
        }
        els.repoSelect.appendChild(opt);
      }

      els.repoCountLabel.textContent = `共 ${userRepos.length} 個 Public Repo`;
      els.repoDropdownWrap.style.display = userRepos.length > 0 ? 'flex' : 'none';

      if (els.owner.value.trim() && els.repo.value.trim()) {
        loadRepoBranchesAndIssues(token, els.owner.value.trim(), els.repo.value.trim());
      }
    } catch {
      // Fine-grained token scoped to a single repo may not list all repos; degrade gracefully
      els.repoDropdownWrap.style.display = 'none';
    }
  }

  async function loadRepoBranchesAndIssues(token, owner, repo) {
    if (!token || !owner || !repo) return;
    try {
      const branches = await githubFetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=50`,
        token
      );
      els.branchDatalist.innerHTML = '';
      if (Array.isArray(branches)) {
        branches.forEach((b) => {
          const opt = document.createElement('option');
          opt.value = b.name;
          els.branchDatalist.appendChild(opt);
        });
      }
    } catch {}

    try {
      const issues = await githubFetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues?state=open&per_page=30`,
        token
      );
      els.issueDatalist.innerHTML = '';
      if (Array.isArray(issues)) {
        issues
          .filter((i) => !i.pull_request)
          .forEach((i) => {
            const opt = document.createElement('option');
            opt.value = String(i.number);
            opt.label = `#${i.number} ${i.title}`;
            els.issueDatalist.appendChild(opt);
          });
      }
    } catch {}
  }

  function logout() {
    if (!confirm('確定要登出 GitHub 帳號並移除儲存的 Token 嗎？')) return;
    els.token.value = '';
    els.quickTokenInput.value = '';
    userRepos = [];
    saveConfig({ token: '', user: null });
    renderUserBar(null);
    els.connStatus.classList.remove('show');
    showToast('已登出 GitHub 帳號');
  }

  // ---------- OAuth Redirect Flow (Optional Proxy) ----------
  function startOAuthLogin() {
    const clientId = els.oauthClientId.value.trim();
    const proxyUrl = els.oauthProxyUrl.value.trim();
    if (!clientId || !proxyUrl) {
      setConnStatus('err', '請先填寫 GitHub OAuth App Client ID 與 Token 交換代理網址。');
      return;
    }
    if (window.location.protocol === 'file:') {
      setConnStatus('warn', '⚠️ 目前以本機檔案（file://）開啟，GitHub OAuth 無法跳轉回 file://。請改用「快速登入 GitHub」或透過 localhost / GitHub Pages 開啟。');
      return;
    }
    saveConfig();
    const state = randomHex(16);
    sessionStorage.setItem(OAUTH_STATE_KEY, state);
    const redirectUri = window.location.origin + window.location.pathname;
    const authUrl = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent('public_repo')}&state=${encodeURIComponent(state)}`;
    window.location.href = authUrl;
  }

  async function handleOAuthCallbackIfPresent() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    if (!code) return;

    // Clean query string from URL bar
    const cleanUrl = window.location.origin + window.location.pathname;
    window.history.replaceState({}, document.title, cleanUrl);

    const expectedState = sessionStorage.getItem(OAUTH_STATE_KEY);
    sessionStorage.removeItem(OAUTH_STATE_KEY);
    if (expectedState && state !== expectedState) {
      setConnStatus('err', '❌ OAuth 狀態驗證失敗（state 不符），請重新登入。');
      return;
    }

    const cfg = getConfig();
    if (!cfg.oauthProxyUrl) {
      setConnStatus('err', '❌ 找不到 OAuth Proxy 網址設定，無法交換 Token。');
      return;
    }

    setConnStatus('warn', '正在完成 GitHub OAuth 登入...');
    try {
      const res = await fetch(cfg.oauthProxyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ code, redirect_uri: cleanUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) {
        throw new Error(data.error_description || data.error || `HTTP ${res.status}`);
      }
      await signInWithToken(data.access_token);
    } catch (err) {
      setConnStatus('err', `❌ OAuth 交換 Token 失敗：${err.message}`);
    }
  }

  async function testConnection() {
    const cfg = getConfig();
    if (!cfg.token || !cfg.owner || !cfg.repo) {
      setConnStatus('err', '請先登入 GitHub（或輸入 Token），並填寫使用者名稱與 Repo 名稱。');
      return;
    }
    setConnStatus('warn', '正在連線檢查 GitHub Repo...');
    try {
      const repoInfo = await githubFetch(
        `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`,
        cfg.token
      );
      if (repoInfo.private) {
        setConnStatus('warn', `⚠️ 連線成功，但「${repoInfo.full_name}」是 Private Repo！jsDelivr CDN 僅支援 Public Repo，請改用 Public Repo。`);
      } else {
        const defBranch = repoInfo.default_branch || 'main';
        setConnStatus('ok', `✅ 連線成功！Public Repo：${repoInfo.full_name}（預設分支：${defBranch}）`);
        loadRepoBranchesAndIssues(cfg.token, cfg.owner, cfg.repo);
      }
    } catch (err) {
      setConnStatus('err', `❌ ${err.message}`);
    }
  }

  // ---------- Upload Flow ----------
  async function uploadItem(item) {
    const cfg = getConfig();
    if (!cfg.token || !cfg.owner || !cfg.repo) {
      item.status = 'error';
      item.error = '請先登入 GitHub（或填寫 Token）並指定 Public Repo';
      renderQueue();
      return;
    }
    if (cfg.enableIssue && !cfg.issueNumber) {
      item.status = 'error';
      item.error = '已勾選同步留言到 Issue，請填寫 Issue 編號';
      renderQueue();
      return;
    }

    item.status = 'uploading';
    item.error = '';
    renderQueue();

    try {
      const { blob, extOverride } = await maybeConvertImage(item.file, cfg.compressMode);
      let filename = item.filename.trim() || sanitizeFilename(item.file.name, item.file.type);
      if (extOverride) {
        filename = filename.replace(/\.[^.]+$/, '') + '.' + extOverride;
        item.filename = filename;
      }

      const prefix = resolvePathPrefix(cfg.path);
      const repoPath = prefix ? `${prefix}/${filename}` : filename;
      const base64Content = await blobToBase64(blob);

      const uploadRes = await githubFetch(
        `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encodeRepoPath(repoPath)}`,
        cfg.token,
        {
          method: 'PUT',
          body: JSON.stringify({
            message: `upload image: ${filename}`,
            content: base64Content,
            branch: cfg.branch,
          }),
        }
      );

      const urls = buildUrls(cfg.owner, cfg.repo, cfg.branch, repoPath);
      let issueCommentUrl = '';

      if (cfg.enableIssue && cfg.issueNumber) {
        const commentBody = `![${filename}](${urls.cdn})\n\n- **jsDelivr CDN**: ${urls.cdn}\n- **GitHub Raw**: ${urls.raw}`;
        const commentRes = await githubFetch(
          `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/issues/${encodeURIComponent(cfg.issueNumber)}/comments`,
          cfg.token,
          {
            method: 'POST',
            body: JSON.stringify({ body: commentBody }),
          }
        );
        issueCommentUrl = commentRes.html_url || '';
      }

      item.status = 'done';
      item.uploadedSize = blob.size;
      item.result = {
        cdn: urls.cdn,
        raw: urls.raw,
        issueCommentUrl,
        repoPath,
        sha: uploadRes.content?.sha || '',
        owner: cfg.owner,
        repo: cfg.repo,
        branch: cfg.branch,
        filename,
        uploadedAt: new Date().toLocaleString('zh-TW'),
      };

      addToHistory(item.result);
      showToast(`已上傳 ${filename}，可複製 CDN 連結`);
    } catch (err) {
      item.status = 'error';
      item.error = err.message;
    }
    renderQueue();
  }

  function addFiles(files) {
    const imageFiles = Array.from(files).filter((f) => f && f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      showToast('未偵測到圖片檔案');
      return;
    }

    const cfg = getConfig();
    const newItems = imageFiles.map((file) => {
      const item = {
        id: randomHex(8),
        file,
        filename: sanitizeFilename(file.name, file.type),
        previewUrl: URL.createObjectURL(file),
        status: 'ready',
        error: '',
        result: null,
      };
      queue.unshift(item);
      return item;
    });

    renderQueue();

    if (cfg.autoUpload) {
      newItems.forEach((item) => uploadItem(item));
    }
  }

  function renderQueue() {
    const pendingCount = queue.filter((i) => i.status === 'ready' || i.status === 'error').length;
    els.btnUploadAll.style.display = pendingCount > 0 ? 'inline-flex' : 'none';

    if (queue.length === 0) {
      els.queueList.innerHTML = '';
      return;
    }

    els.queueList.innerHTML = '';
    for (const item of queue) {
      const el = document.createElement('div');
      el.className = 'queue-item';

      const statusMap = {
        ready: ['status-ready', '待上傳'],
        uploading: ['status-uploading', '上傳中...'],
        done: ['status-done', '上傳完成'],
        error: ['status-error', '上傳失敗'],
      };
      const [stClass, stLabel] = statusMap[item.status];

      const img = document.createElement('img');
      img.className = 'thumb';
      img.src = item.previewUrl;
      img.alt = item.filename;

      const meta = document.createElement('div');
      meta.className = 'item-meta';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'item-name-input';
      nameInput.value = item.filename;
      nameInput.disabled = item.status === 'uploading' || item.status === 'done';
      nameInput.addEventListener('input', (e) => {
        item.filename = e.target.value;
      });

      const sub = document.createElement('div');
      sub.className = 'item-sub';
      const sizeText =
        item.uploadedSize && item.uploadedSize !== item.file.size
          ? `${formatBytes(item.file.size)} → ${formatBytes(item.uploadedSize)}`
          : formatBytes(item.file.size);
      sub.innerHTML = `<span class="status-pill ${stClass}">${stLabel}</span><span>${sizeText}</span><span>${item.file.type || 'image'}</span>`;

      meta.appendChild(nameInput);
      meta.appendChild(sub);

      if (item.error) {
        const errDiv = document.createElement('div');
        errDiv.style.color = 'var(--danger)';
        errDiv.style.fontSize = '0.82rem';
        errDiv.style.marginTop = '6px';
        errDiv.textContent = item.error;
        meta.appendChild(errDiv);
      }

      if (item.result) {
        meta.appendChild(buildResultDom(item.result));
      }

      const actions = document.createElement('div');
      actions.className = 'inline-row queue-actions';

      if (item.status === 'ready' || item.status === 'error') {
        const btnUp = document.createElement('button');
        btnUp.className = 'btn btn-primary btn-sm';
        btnUp.textContent = item.status === 'error' ? '重試' : '上傳';
        btnUp.addEventListener('click', () => uploadItem(item));
        actions.appendChild(btnUp);
      }

      const btnRem = document.createElement('button');
      btnRem.className = 'btn btn-secondary btn-sm';
      btnRem.textContent = '移除';
      btnRem.disabled = item.status === 'uploading';
      btnRem.addEventListener('click', () => {
        URL.revokeObjectURL(item.previewUrl);
        const idx = queue.indexOf(item);
        if (idx >= 0) queue.splice(idx, 1);
        renderQueue();
      });
      actions.appendChild(btnRem);

      el.appendChild(img);
      el.appendChild(meta);
      el.appendChild(actions);
      els.queueList.appendChild(el);
    }
  }

  function buildResultDom(res) {
    const box = document.createElement('div');
    box.className = 'result-box';

    const cdnRow = document.createElement('div');
    cdnRow.className = 'url-row';
    cdnRow.innerHTML = '<span class="url-tag tag-cdn">jsDelivr</span>';
    const cdnA = document.createElement('a');
    cdnA.className = 'url-text';
    cdnA.href = res.cdn;
    cdnA.target = '_blank';
    cdnA.rel = 'noopener';
    cdnA.textContent = res.cdn;
    const btnCdn = document.createElement('button');
    btnCdn.className = 'btn btn-success btn-sm';
    btnCdn.textContent = '複製 CDN';
    btnCdn.addEventListener('click', () => copyText(res.cdn, '已複製 jsDelivr CDN 網址'));
    cdnRow.append(cdnA, btnCdn);
    box.appendChild(cdnRow);

    const rawRow = document.createElement('div');
    rawRow.className = 'url-row';
    rawRow.innerHTML = '<span class="url-tag tag-raw">Raw</span>';
    const rawA = document.createElement('a');
    rawA.className = 'url-text';
    rawA.href = res.raw;
    rawA.target = '_blank';
    rawA.rel = 'noopener';
    rawA.textContent = res.raw;
    const btnRaw = document.createElement('button');
    btnRaw.className = 'btn btn-secondary btn-sm';
    btnRaw.textContent = '複製 Raw';
    btnRaw.addEventListener('click', () => copyText(res.raw, '已複製 GitHub Raw 網址'));
    rawRow.append(rawA, btnRaw);
    box.appendChild(rawRow);

    if (res.issueCommentUrl) {
      const issRow = document.createElement('div');
      issRow.className = 'url-row';
      issRow.innerHTML = '<span class="url-tag tag-issue">Issue</span>';
      const issA = document.createElement('a');
      issA.className = 'url-text';
      issA.href = res.issueCommentUrl;
      issA.target = '_blank';
      issA.rel = 'noopener';
      issA.textContent = res.issueCommentUrl;
      issRow.appendChild(issA);
      box.appendChild(issRow);
    }

    const copyGroup = document.createElement('div');
    copyGroup.className = 'copy-group';

    const btnMd = document.createElement('button');
    btnMd.className = 'btn btn-secondary btn-sm';
    btnMd.textContent = '複製 Markdown';
    btnMd.addEventListener('click', () => copyText(`![${res.filename}](${res.cdn})`, '已複製 Markdown 語法'));

    const btnHtml = document.createElement('button');
    btnHtml.className = 'btn btn-secondary btn-sm';
    btnHtml.textContent = '複製 HTML <img>';
    btnHtml.addEventListener('click', () => copyText(`<img src="${res.cdn}" alt="${res.filename}" />`, '已複製 HTML 標籤'));

    copyGroup.append(btnMd, btnHtml);
    box.appendChild(copyGroup);

    return box;
  }

  // ---------- History ----------
  function loadHistory() {
    try {
      history = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      if (!Array.isArray(history)) history = [];
    } catch {
      history = [];
    }
    renderHistory();
  }

  function addToHistory(entry) {
    history.unshift(entry);
    if (history.length > 50) history = history.slice(0, 50);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    renderHistory();
  }

  function renderHistory() {
    els.historyCount.textContent = String(history.length);
    els.historyList.innerHTML = '';

    if (history.length === 0) {
      els.historyList.innerHTML = '<div class="history-empty">尚無上傳紀錄</div>';
      return;
    }

    history.forEach((entry, idx) => {
      const el = document.createElement('div');
      el.className = 'queue-item';

      const img = document.createElement('img');
      img.className = 'thumb';
      img.src = entry.cdn;
      img.alt = entry.filename;
      img.loading = 'lazy';

      const meta = document.createElement('div');
      meta.className = 'item-meta';
      const title = document.createElement('div');
      title.style.fontWeight = '600';
      title.style.fontSize = '0.92rem';
      title.textContent = entry.filename;

      const sub = document.createElement('div');
      sub.className = 'item-sub';
      sub.textContent = `${entry.owner}/${entry.repo}@${entry.branch} · ${entry.uploadedAt}`;

      meta.append(title, sub, buildResultDom(entry));

      const actions = document.createElement('div');
      actions.className = 'inline-row queue-actions';
      const btnDel = document.createElement('button');
      btnDel.className = 'btn btn-danger btn-sm';
      btnDel.textContent = '刪除紀錄';
      btnDel.addEventListener('click', () => {
        history.splice(idx, 1);
        localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
        renderHistory();
      });
      actions.appendChild(btnDel);

      el.append(img, meta, actions);
      els.historyList.appendChild(el);
    });
  }

  // ---------- URL Converter (100% Offline) ----------
  function convertGithubUrl(rawInput) {
    const url = rawInput.trim();
    els.convError.classList.remove('show');
    if (!url) {
      els.convResult.style.display = 'none';
      return;
    }

    let m = url.match(/^https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/(?:refs\/heads\/)?([^/]+)\/(.+)$/i);
    if (!m) {
      m = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/([^/]+)\/(.+)$/i);
    }

    if (!m) {
      els.convResult.style.display = 'none';
      els.convError.textContent = '無法辨識此網址格式。請貼上 raw.githubusercontent.com 或 github.com/.../blob/... 連結。';
      els.convError.classList.add('show');
      return;
    }

    const [, user, repo, branch, rawPath] = m;
    const cleanPath = rawPath.split('?')[0];
    const cdnUrl = `https://cdn.jsdelivr.net/gh/${user}/${repo}@${branch}/${cleanPath}`;
    const fileName = decodeURIComponent(cleanPath.split('/').pop() || 'image');

    els.convCdnLink.href = cdnUrl;
    els.convCdnLink.textContent = cdnUrl;
    els.convMdText.textContent = `![${fileName}](${cdnUrl})`;
    els.convHtmlText.textContent = `<img src="${cdnUrl}" alt="${fileName}" />`;
    els.convPreview.src = cdnUrl;
    els.convPreview.style.display = 'block';
    els.convPreview.onerror = () => {
      els.convPreview.style.display = 'none';
    };
    els.convResult.style.display = 'flex';
  }

  // ---------- Event Listeners ----------
  // Main Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $('tab-' + btn.dataset.tab).classList.add('active');
    });
  });

  // Auth Mode Tabs
  document.querySelectorAll('.auth-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.auth-tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.auth-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $('auth-' + btn.dataset.auth).classList.add('active');
    });
  });

  // Password visibility toggles
  document.querySelectorAll('.toggle-vis').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = $(btn.dataset.toggleFor);
      if (!target) return;
      const isPwd = target.type === 'password';
      target.type = isPwd ? 'text' : 'password';
      btn.textContent = isPwd ? '隱藏' : '顯示';
    });
  });

  // Auth Actions
  $('btnQuickSignIn').addEventListener('click', () => signInWithToken(els.quickTokenInput.value));
  $('btnVerifyManualToken').addEventListener('click', () => signInWithToken(els.token.value));
  $('btnOAuthLogin').addEventListener('click', startOAuthLogin);
  $('btnLogout').addEventListener('click', logout);
  $('btnRefreshRepos').addEventListener('click', async () => {
    const cfg = getConfig();
    if (!cfg.token) return;
    await loadUserPublicRepos(cfg.token);
    showToast('已更新 Public Repo 清單');
  });

  els.repoSelect.addEventListener('change', () => {
    const val = els.repoSelect.value;
    if (!val) return;
    const [owner, repo] = val.split('/');
    const selectedOpt = els.repoSelect.selectedOptions[0];
    els.owner.value = owner || '';
    els.repo.value = repo || '';
    if (selectedOpt?.dataset.branch) {
      els.branch.value = selectedOpt.dataset.branch;
    }
    saveConfig();
    loadRepoBranchesAndIssues(els.token.value.trim(), owner, repo);
  });

  // Persist config on change
  [
    els.token,
    els.oauthClientId,
    els.oauthProxyUrl,
    els.owner,
    els.repo,
    els.branch,
    els.path,
    els.issueNumber,
    els.compressMode,
    els.autoUpload,
  ].forEach((el) => {
    el.addEventListener('input', () => saveConfig());
    el.addEventListener('change', () => saveConfig());
  });

  els.enableIssue.addEventListener('change', () => {
    els.issueNumber.disabled = !els.enableIssue.checked;
    saveConfig();
  });

  $('btnTestConn').addEventListener('click', testConnection);

  $('btnClearConfig').addEventListener('click', () => {
    if (!confirm('確定要清除儲存在瀏覽器的所有 GitHub 設定與憑證嗎？')) return;
    localStorage.removeItem(CONFIG_KEY);
    els.token.value = '';
    els.quickTokenInput.value = '';
    els.oauthClientId.value = '';
    els.oauthProxyUrl.value = '';
    els.owner.value = '';
    els.repo.value = '';
    els.branch.value = 'main';
    els.path.value = 'images/{YYYY}/{MM}';
    els.enableIssue.checked = false;
    els.issueNumber.value = '';
    els.issueNumber.disabled = true;
    els.connStatus.classList.remove('show');
    renderUserBar(null);
    showToast('已清除全部本機設定');
  });

  // File picking & Drag-Drop
  $('btnPickFile').addEventListener('click', (e) => {
    e.stopPropagation();
    els.fileInput.click();
  });

  els.dropzone.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    els.fileInput.click();
  });

  els.fileInput.addEventListener('change', () => {
    if (els.fileInput.files?.length) {
      addFiles(els.fileInput.files);
      els.fileInput.value = '';
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    els.dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      els.dropzone.classList.add('dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evt) => {
    els.dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      els.dropzone.classList.remove('dragover');
    });
  });

  els.dropzone.addEventListener('drop', (e) => {
    if (e.dataTransfer?.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  });

  // Global Paste (Ctrl+V / Cmd+V)
  window.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      document.querySelector('.tab-btn[data-tab="upload"]').click();
      addFiles(files);
    }
  });

  // Explicit Clipboard Read Button
  $('btnReadClipboard').addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!navigator.clipboard?.read) {
      showToast('此瀏覽器環境不支援按鈕讀取剪貼簿，請直接按 Ctrl+V 貼上圖片');
      return;
    }
    try {
      const clipItems = await navigator.clipboard.read();
      const files = [];
      for (const ci of clipItems) {
        const imgType = ci.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await ci.getType(imgType);
          files.push(new File([blob], `clipboard.${extFromMime(imgType)}`, { type: imgType }));
        }
      }
      if (files.length > 0) {
        addFiles(files);
      } else {
        showToast('剪貼簿中沒有圖片');
      }
    } catch {
      showToast('無法讀取剪貼簿（請改用 Ctrl+V 直接貼上）');
    }
  });

  els.btnUploadAll.addEventListener('click', () => {
    queue.filter((i) => i.status === 'ready' || i.status === 'error').forEach(uploadItem);
  });

  // Converter listeners
  els.convInput.addEventListener('input', (e) => convertGithubUrl(e.target.value));
  $('btnCopyConvCdn').addEventListener('click', () => copyText(els.convCdnLink.textContent, '已複製 jsDelivr CDN 網址'));
  $('btnCopyConvMd').addEventListener('click', () => copyText(els.convMdText.textContent, '已複製 Markdown 語法'));
  $('btnCopyConvHtml').addEventListener('click', () => copyText(els.convHtmlText.textContent, '已複製 HTML 標籤'));

  // Clear history
  $('btnClearHistory').addEventListener('click', () => {
    if (!confirm('確定要清空本機上傳紀錄嗎？（不會刪除 GitHub 上的圖片）')) return;
    history = [];
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
    showToast('已清空本機紀錄');
  });

  // ---------- Init ----------
  loadConfig();
  loadHistory();
  handleOAuthCallbackIfPresent();
})();
