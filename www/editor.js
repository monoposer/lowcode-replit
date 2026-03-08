/**
 * 静态页面托管编辑器：MinIO 预签名 URL，无业务后端。
 * API: /api/sign, /api/apps  文件: /files/{appName}/...
 */
(function () {
  const API_BASE = '/api';
  const FILES_BASE = '/files';

  const listView = document.getElementById('listView');
  const editorView = document.getElementById('editorView');
  const projectList = document.getElementById('projectList');
  const loadingProjects = document.getElementById('loadingProjects');
  const emptyState = document.getElementById('emptyState');
  const btnNewProject = document.getElementById('btnNewProject');
  const btnSave = document.getElementById('btnSave');
  const btnPreview = document.getElementById('btnPreview');
  const btnBack = document.getElementById('btnBack');
  const editorProjectName = document.getElementById('editorProjectName');
  const editHtml = document.getElementById('editHtml');
  const editCss = document.getElementById('editCss');
  const editJs = document.getElementById('editJs');
  const newProjectModal = document.getElementById('newProjectModal');
  const newProjectForm = document.getElementById('newProjectForm');
  const newProjectName = document.getElementById('newProjectName');
  const closeNewModal = document.getElementById('closeNewModal');
  const cancelNewBtn = document.getElementById('cancelNewBtn');
  const toastContainer = document.getElementById('toastContainer');

  function showMessage(type, text) {
    const el = document.getElementById(type === 'error' ? 'errorMessage' : 'successMessage');
    const other = document.getElementById(type === 'error' ? 'successMessage' : 'errorMessage');
    other.classList.remove('show');
    other.style.display = 'none';
    var textEl = el.querySelector('.message-text');
    if (textEl) textEl.textContent = text || '';
    el.style.display = text ? 'block' : 'none';
    if (text) el.classList.add('show');
    else el.classList.remove('show');
  }

  function showToast(type, text) {
    const toast = document.createElement('div');
    toast.className = 'toast ' + type;
    toast.textContent = text;
    toastContainer.appendChild(toast);
    setTimeout(function () {
      toast.remove();
    }, 3000);
  }

  function generateIndexHtml(htmlBody) {
    return '<!DOCTYPE html>\n<html>\n<head><meta charset="UTF-8"><link rel="stylesheet" href="style.css"></head>\n<body>' +
      htmlBody + '\n<script src="script.js"></script></body>\n</html>';
  }

  async function apiSign(method, objectName) {
    const res = await fetch(API_BASE + '/sign?method=' + encodeURIComponent(method) + '&objectName=' + encodeURIComponent(objectName));
    if (!res.ok) {
      const err = await res.json().catch(function () { return { error: res.statusText }; });
      throw new Error(err.error || res.statusText);
    }
    const data = await res.json();
    return data.url;
  }

  async function listApps() {
    const res = await fetch(API_BASE + '/apps');
    if (!res.ok) throw new Error('获取应用列表失败');
    const data = await res.json();
    return data.apps || [];
  }

  async function loadProjectFiles(name) {
    const htmlRes = fetch(FILES_BASE + '/' + encodeURIComponent(name) + '/index.html');
    const cssRes = fetch(FILES_BASE + '/' + encodeURIComponent(name) + '/style.css');
    const jsRes = fetch(FILES_BASE + '/' + encodeURIComponent(name) + '/script.js');
    const [h, c, j] = await Promise.all([htmlRes, cssRes, jsRes]);
    const getText = function (r) { return r.ok ? r.text() : Promise.resolve(''); };
    let html = await getText(h);
    const css = await getText(c);
    const js = await getText(j);
    if (html && html.indexOf('<body>') !== -1) {
      const start = html.indexOf('<body>') + 6;
      const end = html.indexOf('</body>');
      html = (end > start ? html.slice(start, end) : html).trim();
    }
    return { html: html, css: css, js: js };
  }

  function showList() {
    editorView.classList.remove('view-visible');
    editorView.classList.add('view-hidden');
    listView.classList.remove('view-hidden');
    listView.classList.add('view-visible');
    loadList();
  }

  function escapeHtml(s) {
    const div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  async function loadList() {
    loadingProjects.style.display = 'block';
    projectList.style.display = 'none';
    emptyState.style.display = 'none';
    showMessage('error', '');
    showMessage('success', '');
    try {
      const apps = await listApps();
      loadingProjects.style.display = 'none';
      if (apps.length === 0) {
        emptyState.style.display = 'block';
        return;
      }
      apps.sort();
      projectList.innerHTML = apps.map(function (name) {
        const safe = escapeHtml(name);
        const previewUrl = FILES_BASE + '/' + encodeURIComponent(name) + '/index.html';
        return '<li class="col">' +
          '<div class="card card-replit h-100">' +
          '<div class="card-body d-flex flex-column">' +
          '<h6 class="card-title-replit">' + safe + '</h6>' +
          '<div class="mt-auto d-flex gap-2">' +
          '<a href="' + previewUrl + '" target="_blank" rel="noopener" class="btn btn-replit-outline btn-sm flex-grow-1">预览</a>' +
          '<button type="button" class="btn btn-replit-fill btn-sm flex-grow-1 open-project" data-name="' + safe + '">编辑</button>' +
          '</div></div></div></li>';
      }).join('');
      projectList.style.display = '';
    } catch (e) {
      loadingProjects.textContent = '加载失败：' + e.message;
      loadingProjects.style.display = 'block';
    }
  }

  async function openProject(name) {
    console.log('openProject', name);
    showMessage('error', '');
    showMessage('success', '');
    listView.classList.remove('view-visible');
    listView.classList.add('view-hidden');
    editorView.classList.remove('view-hidden');
    editorView.classList.add('view-visible');
    editorProjectName.textContent = name;
    window._currentProject = name;
    setActiveTab('html');
    try {
      const files = await loadProjectFiles(name);
      editHtml.value = files.html;
      editCss.value = files.css;
      editJs.value = files.js;
      btnPreview.href = FILES_BASE + '/' + encodeURIComponent(name) + '/index.html';
      btnPreview.target = '_blank';
      console.log('openProject done', name);
    } catch (e) {
      console.error('openProject load failed', e);
      showMessage('error', '打开应用失败：' + e.message);
    }
  }

  function setActiveTab(tabId) {
    document.querySelectorAll('#editorView .editor-file-tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-tab') === tabId);
      t.setAttribute('aria-selected', t.getAttribute('data-tab') === tabId ? 'true' : 'false');
    });
    document.querySelectorAll('.editor-panel').forEach(function (p) {
      var id = p.id;
      var isActive = id === 'panel-' + tabId;
      p.classList.toggle('active', isActive);
      p.hidden = !isActive;
    });
  }

  async function createProject(name) {
    const objectName = name + '/index.html';
    const url = await apiSign('put', objectName);
    const body = generateIndexHtml('<p>Hello</p>');
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'If-None-Match': '*', 'Content-Type': 'text/html' },
      body: body
    });
    if (res.status === 200 || res.status === 201) {
      await fetch(await apiSign('put', name + '/style.css'), { method: 'PUT', headers: { 'Content-Type': 'text/css' }, body: '/* style */' });
      await fetch(await apiSign('put', name + '/script.js'), { method: 'PUT', headers: { 'Content-Type': 'application/javascript' }, body: '// script' });
      showToast('success', '应用已创建');
      if (window.bootstrap && window.bootstrap.Modal) {
        window.bootstrap.Modal.getInstance(newProjectModal).hide();
      }
      newProjectName.value = '';
      loadList();
      openProject(name);
      return;
    }
    if (res.status === 412 || res.status === 409) throw new Error('应用名已存在');
    throw new Error('创建失败: ' + res.status);
  }

  async function saveProject() {
    const name = window._currentProject;
    if (!name) return;
    showMessage('error', '');
    try {
      const files = [
        { path: name + '/index.html', content: generateIndexHtml(editHtml.value), type: 'text/html' },
        { path: name + '/style.css', content: editCss.value, type: 'text/css' },
        { path: name + '/script.js', content: editJs.value, type: 'application/javascript' }
      ];
      for (var i = 0; i < files.length; i++) {
        var f = files[i];
        var signUrl = await apiSign('put', f.path);
        var putRes = await fetch(signUrl, { method: 'PUT', headers: { 'Content-Type': f.type }, body: f.content });
        if (!putRes.ok) throw new Error('保存失败: ' + f.path);
      }
      showToast('success', '保存成功');
    } catch (e) {
      showMessage('error', e.message);
    }
  }

  var bsModal = window.bootstrap && window.bootstrap.Modal ? window.bootstrap.Modal.getOrCreateInstance(newProjectModal) : null;
  function showNewModal() {
    if (bsModal) bsModal.show();
    setTimeout(function () { newProjectName.focus(); }, 300);
  }
  function hideNewModal() {
    if (bsModal) bsModal.hide();
  }
  btnNewProject.addEventListener('click', showNewModal);
  closeNewModal.addEventListener('click', hideNewModal);
  cancelNewBtn.addEventListener('click', hideNewModal);
  newProjectForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    var name = newProjectName.value.trim();
    if (!name) return;
    showMessage('error', '');
    try {
      await createProject(name);
    } catch (err) {
      showMessage('error', err.message);
    }
  });

  document.querySelectorAll('#editorView .editor-file-tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      setActiveTab(tab.getAttribute('data-tab'));
    });
  });

  emptyState.querySelector('[data-action="new"]').addEventListener('click', showNewModal);

  projectList.addEventListener('click', function (e) {
    var btn = e.target.closest('.open-project');
    if (!btn) return;
    e.preventDefault();
    console.log('click', e);
    var name = btn.getAttribute('data-name');
    if (name) openProject(name);
  });

  btnSave.addEventListener('click', saveProject);
  btnBack.addEventListener('click', function (e) {
    e.preventDefault();
    showList();
  });

  if (window.location.search) {
    var params = new URLSearchParams(window.location.search);
    var openName = params.get('name');
    if (openName) {
      openProject(openName);
      return;
    }
  }
  showList();
})();
