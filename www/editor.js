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

  function showMessage(type, text) {
    const el = document.getElementById(type === 'error' ? 'errorMessage' : 'successMessage');
    const other = document.getElementById(type === 'error' ? 'successMessage' : 'errorMessage');
    other.style.display = 'none';
    el.textContent = text;
    el.style.display = text ? 'block' : 'none';
  }

  function generateIndexHtml(htmlBody) {
    return '<!DOCTYPE html>\n<html>\n<head><meta charset="UTF-8"><link rel="stylesheet" href="style.css"></head>\n<body>' +
      htmlBody + '\n<script src="script.js"></script></body>\n</html>';
  }

  async function apiSign(method, objectName) {
    const res = await fetch(API_BASE + '/sign?method=' + encodeURIComponent(method) + '&objectName=' + encodeURIComponent(objectName));
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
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
    const [htmlRes, cssRes, jsRes] = await Promise.all([
      fetch(FILES_BASE + '/' + encodeURIComponent(name) + '/index.html'),
      fetch(FILES_BASE + '/' + encodeURIComponent(name) + '/style.css'),
      fetch(FILES_BASE + '/' + encodeURIComponent(name) + '/script.js')
    ]);
    const getText = (r) => (r.ok ? r.text() : Promise.resolve(''));
    let html = await getText(htmlRes);
    const css = await getText(cssRes);
    const js = await getText(jsRes);
    if (html && html.includes('<body>')) {
      const start = html.indexOf('<body>') + 6;
      const end = html.indexOf('</body>');
      html = (end > start ? html.slice(start, end) : html).trim();
    }
    return { html, css, js };
  }

  function showList() {
    listView.style.display = 'block';
    editorView.style.display = 'none';
    loadList();
  }

  async function loadList() {
    loadingProjects.style.display = 'block';
    projectList.style.display = 'none';
    showMessage('error', '');
    showMessage('success', '');
    try {
      const apps = await listApps();
      loadingProjects.style.display = 'none';
      projectList.innerHTML = apps.length
        ? apps.sort().map(function (name) {
            return '<li><span>' + escapeHtml(name) + '</span><div class="btn-group">' +
              '<a href="' + FILES_BASE + '/' + encodeURIComponent(name) + '/index.html" target="_blank" rel="noopener" class="button button-secondary">预览</a>' +
              '<button type="button" class="button open-project" data-name="' + escapeHtml(name) + '">编辑</button></div></li>';
          }).join('')
        : '<li class="text-muted-foreground">暂无应用，请新建。</li>';
      projectList.style.display = 'block';
      projectList.querySelectorAll('.open-project').forEach(function (btn) {
        btn.addEventListener('click', function () { openProject(btn.dataset.name); });
      });
    } catch (e) {
      loadingProjects.textContent = '加载失败：' + e.message;
      loadingProjects.style.display = 'block';
    }
  }

  function escapeHtml(s) {
    const div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  async function openProject(name) {
    showMessage('error', '');
    showMessage('success', '');
    try {
      const { html, css, js } = await loadProjectFiles(name);
      editorProjectName.textContent = name;
      editHtml.value = html;
      editCss.value = css;
      editJs.value = js;
      btnPreview.href = FILES_BASE + '/' + encodeURIComponent(name) + '/index.html';
      btnPreview.target = '_blank';
      listView.style.display = 'none';
      editorView.style.display = 'block';
      window._currentProject = name;
    } catch (e) {
      showMessage('error', '打开项目失败：' + e.message);
    }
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
      const putCss = await apiSign('put', name + '/style.css');
      await fetch(putCss, { method: 'PUT', headers: { 'Content-Type': 'text/css' }, body: '/* style */' });
      const putJs = await apiSign('put', name + '/script.js');
      await fetch(putJs, { method: 'PUT', headers: { 'Content-Type': 'application/javascript' }, body: '// script' });
      showMessage('success', '项目已创建');
      newProjectModal.style.display = 'none';
      newProjectName.value = '';
      loadList();
      openProject(name);
      return;
    }
    if (res.status === 412 || res.status === 409) {
      throw new Error('项目名已存在');
    }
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
      for (const f of files) {
        const url = await apiSign('put', f.path);
        const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': f.type }, body: f.content });
        if (!res.ok) throw new Error('保存失败: ' + f.path);
      }
      showMessage('success', '保存成功');
    } catch (e) {
      showMessage('error', e.message);
    }
  }

  btnNewProject.addEventListener('click', function () {
    newProjectModal.style.display = 'flex';
    newProjectName.focus();
  });
  closeNewModal.addEventListener('click', function () { newProjectModal.style.display = 'none'; });
  cancelNewBtn.addEventListener('click', function () { newProjectModal.style.display = 'none'; });
  newProjectForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    const name = newProjectName.value.trim();
    if (!name) return;
    showMessage('error', '');
    try { await createProject(name); } catch (err) { showMessage('error', err.message); }
  });
  btnSave.addEventListener('click', saveProject);
  btnBack.addEventListener('click', showList);

  if (window.location.search) {
    const open = new URLSearchParams(window.location.search).get('name');
    if (open) { openProject(open); return; }
  }
  showList();
})();
